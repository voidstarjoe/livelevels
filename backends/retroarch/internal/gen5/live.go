package gen5

import (
	"bytes"
	"encoding/json"
	"fmt"
	"hash/fnv"
	"reflect"
	"slices"
	"strconv"
	"strings"
	"time"

	"livelevels/retroarch/internal/contract"
	"livelevels/retroarch/internal/nds"
	"livelevels/retroarch/internal/retroarch"
)

// Profile: where one game keeps its data in memory.
type Profile struct {
	Code   string // cartridge code
	ID     string
	Family string
	Name   string
	// The save's image: the game keeps it whole in memory, laid out as in the save file.
	Save uint32
	// Battles: four tables {6 pointers, count} of the Pokemon's live data: yours, the
	// opponent's, your ally's, the second opponent's (the last two empty in most battles). (The game keeps a second copy, 0xE8 further, which gets the result of the
	// whole turn at once, seconds before the screen shows it: not used, it would spoil it.)
	Battle uint32
	// Pointers to the parties the battle started with, in the same order ({u32 6, u32 count, Pokemon}).
	BattleParties uint32
	// Pointer to the battle's setup: u32 opponent (0 = wild), u32 style (0 single, 1 double, 2 triple, 3 rotation);
	// at setupTrainer, pointers to the trainers {u32 ID, u32 class, ...}: opponent, ally, second opponent.
	BattleSetup uint32
}

var Profiles = []Profile{{
	Code: "IRAO", ID: "white-us", Family: "white", Name: "Pokemon White",
	Save: 0x0221BBCC, Battle: 0x02269858, BattleParties: 0x022698C8, BattleSetup: 0x0226978C,
}}

func ProfileFor(code string) *Profile {
	for i := range Profiles {
		if Profiles[i].Code == code {
			return &Profiles[i]
		}
	}
	return nil
}

// HeaderCode is where the console keeps the running cartridge's game code.
const HeaderCode = 0x02FFFE0C

// The save's image
const (
	saveBoxNames = 0x04 // 40 bytes each; before them, the current box (u32)
	saveBoxes    = 0x400
	saveParty    = 0x18E00 // u32 6, u32 count, Pokemon
	savePlayer   = 0x19400
	saveDaycare  = 0x20E00 // two places of daycareSlot bytes: u32 taken, Pokemon (as in the party), u32 steps
	daycareSlot  = 4 + PartyMonSize + 4
	boxCount     = 24
	boxSlots     = 30
	boxStride    = 0x1000
	boxNameSize  = 0x28
)

// A battle Pokemon's data ("btl_pokeparam.c"), from the pointer in the table.
const (
	battleTag    = 0x18 // the tag is this much before the data
	battleSource = 0x00 // pointer to its Pokemon in the battle's party (the game reorders both: not its slot)
	battleExp    = 0x08
	battleMon    = 0x0C // species
	battleMaxHP  = 0x0E
	battleHP     = 0x10
	battleLevel  = 0x18
	battleID     = 0x19 // its place when the battle started: from 0, 6 (ally), 12 (opponent), 18 (second opponent)
	battleConds  = 0x20 // status conditions, u32 each, 0 = without: see condOf
	battleStats  = 0xEE // Atk Def SpA SpD Spe, u16 each
	battleStages = 0xFC // Atk Def SpA SpD Spe Acc Eva, 6 = none
	battleMoves  = 0x104
	battleMove   = 14 // {u16 id, u8 pp, u8 max pp, ...}
	battleSize   = 0x104 + 4*battleMove
)

const setupTrainer = 0x4C

// The teams of a battle, in the game's order.
const (
	you = iota
	foe1
	ally
	foe2
	teams
)

const teamSize = 0x1C // a table

var teamID = [teams]int{0, 12, 6, 18} // the battleID of a team's first Pokemon

var battleName = []byte("btl_pokeparam.c")

type Memory = retroarch.Memory

type rng = retroarch.Range

// Live follows the running game.
type Live struct {
	P *Profile
	D *Data

	party    []any // the last good reading
	daycare  []any // likewise
	partyBad int
	foes     map[foeKey]contract.Mon // this battle's other Pokemon, as last read well
	fought   *fought                 // the last battle, until the party has its results
	save     *contract.Save
	boxes    [boxCount]box
	nextBox  int
	current  int
}

type foeKey struct {
	pid  uint32
	team int
}

// fought: your party at a battle's last reading, as the save had it and as the battle did.
type fought struct {
	saved, live []any
	until       time.Time // how long to wait for the save (zero: the battle is still on)
}

type box struct {
	raw  []byte
	hash string
	body []byte // JSON
	seen []byte // a reading with a damaged Pokemon, taken only if it comes again
}

func NewLive(p *Profile, d *Data) *Live { return &Live{P: p, D: d} }

func inRAM(p uint32) bool { return p >= 0x02000100 && p < 0x023FF000 }

// Update reads the party, the player and the battle. A nil battle: not in one.
func (l *Live) Update(mem Memory) (*contract.Live, error) {
	b, err := mem.Read(
		rng{Addr: l.P.Save + saveParty, Len: 8 + 6*PartyMonSize},
		rng{Addr: l.P.Save + savePlayer, Len: 0x24},
		rng{Addr: l.P.Battle, Len: teams * teamSize},
		rng{Addr: l.P.BattleParties, Len: 4 * teams},
		rng{Addr: l.P.BattleSetup, Len: 4},
		rng{Addr: l.P.Save + saveDaycare, Len: 2 * daycareSlot})
	if err != nil {
		return nil, err
	}
	l.readPlayer(b[1])
	l.readParty(b[0])
	l.readDaycare(b[5])
	out := &contract.Live{Party: slices.Clone(l.party), Opponent: contract.Opponent{LastBattle: true, Party: []any{}},
		Save: l.save, Daycare: l.daycare}
	if out.Party == nil {
		out.Party = []any{}
	}
	if err := l.battle(mem, out, b[2], b[3], b[4]); err != nil {
		return nil, err
	}
	if out.Battle == nil {
		l.foes = nil
		l.settle(out.Party, time.Now())
	} else {
		l.fought = &fought{saved: l.party, live: slices.Clone(out.Party)}
	}
	if l.save != nil && l.boxes[boxCount-1].body != nil {
		out.Boxes = &contract.Boxes{Current: l.current}
		for i := range l.boxes {
			out.Boxes.Hashes = append(out.Boxes.Hashes, l.boxes[i].hash)
		}
	}
	return out, nil
}

func (l *Live) readPlayer(b []byte) {
	id := le.Uint32(b[0x14:])
	name := nds.UTF16(b[4:0x14])
	if id == 0 || name == "" { // no game started yet
		l.save = nil
		return
	}
	s := &contract.Save{ID: fmt.Sprintf("%08x", id), PlayerName: name, PlayerFemale: b[0x21] == 1, TrainerID: int(id & 0xFFFF)}
	if l.save == nil || l.save.ID != s.ID { // another game: its boxes are read again
		l.boxes, l.nextBox, l.party, l.daycare = [boxCount]box{}, 0, nil, nil
	}
	l.save = s
}

func (l *Live) mon(raw []byte, slot int) (any, bool) {
	m, ok := Decode(raw)
	if !ok || m.Species() > speciesCount {
		return contract.Invalid{Slot: slot, Invalid: true}, false
	}
	if m.Species() == 0 {
		return nil, true
	}
	return m.DTO(slot, l.D), true
}

func (l *Live) mons(raw []byte, count, size int) (out []any, good bool) {
	good = true
	for i := 0; i < count; i++ {
		m, ok := l.mon(raw[i*size:(i+1)*size], i+1)
		good = good && ok
		if m != nil {
			out = append(out, m)
		}
	}
	return
}

// The game decrypts its Pokemon in place while it works on them: a reading can catch one
// halfway. The last good one is kept meanwhile (10 readings; then it is a real problem).
func (l *Live) readParty(b []byte) {
	count := int(le.Uint32(b[4:]))
	if l.save == nil {
		l.party = nil
		return
	}
	good := count <= 6
	var party []any
	if good {
		party, good = l.mons(b[8:], count, PartyMonSize)
	}
	if !good && l.partyBad < 10 && l.party != nil {
		l.partyBad++
		return
	}
	if good {
		l.partyBad = 0
	}
	l.party = party
}

// readDaycare: the game keeps a Pokemon as it was left and counts its steps; it adds them to its
// EXP (1 each) only when it is taken back. It is sent as it will be then.
func (l *Live) readDaycare(b []byte) {
	if l.save == nil {
		l.daycare = nil
		return
	}
	mons := []any{}
	for i := 0; i < 2; i++ {
		s := b[i*daycareSlot:][:daycareSlot]
		if le.Uint32(s) == 0 {
			continue
		}
		x, ok := l.mon(s[4:][:BoxMonSize], i+1)
		if !ok && l.daycare != nil {
			return // caught halfway: as it was
		}
		m, is := x.(contract.Mon)
		if !is {
			if x != nil {
				mons = append(mons, x)
			}
			continue
		}
		steps := int(le.Uint32(s[4+PartyMonSize:]))
		d := contract.DaycareMon{Mon: m, Steps: steps, LevelLeft: m.Level}
		if top := l.D.expMax(m.SpeciesID); m.Exp.Total < top {
			d.Level, d.Exp = l.D.Exp(m.SpeciesID, min(m.Exp.Total+steps, top))
		}
		mons = append(mons, d)
	}
	l.daycare = []any{}
	if len(mons) > 0 {
		l.daycare = append(l.daycare, contract.Daycare{Place: "route3", Mons: mons})
	}
}

func (l *Live) battle(mem Memory, out *contract.Live, tables, parties, setup []byte) error {
	type team struct {
		list  uint32   // its party
		at    int      // its first Pokemon's data in the answer
		data  [][]byte // its Pokemon's data, those on the field first
		raw   []byte   // its party
		party []any    // as sent
		first int      // the slot before its first Pokemon's
	}
	var ts [teams]team
	ranges := []rng{}
	for i := range ts {
		t, tab := &ts[i], tables[i*teamSize:]
		n := le.Uint32(tab[0x18:])
		t.list, t.at = le.Uint32(parties[4*i:]), len(ranges)
		if n == 0 && i > foe1 {
			continue
		}
		if n > 6 || !inRAM(t.list) {
			return nil
		}
		for k := uint32(0); k < n; k++ {
			p := le.Uint32(tab[4*k:])
			if !inRAM(p) {
				return nil
			}
			ranges = append(ranges, rng{Addr: p - battleTag, Len: battleTag + battleSize})
			t.data = append(t.data, nil)
		}
	}
	set := le.Uint32(setup)
	if len(ts[you].data) == 0 || !inRAM(set) {
		return nil
	}
	n := len(ranges)
	ranges = append(ranges, rng{Addr: set, Len: setupTrainer + 12})
	for i := range ts {
		if ts[i].data != nil || i == foe1 {
			ranges = append(ranges, rng{Addr: ts[i].list, Len: 8 + 6*PartyMonSize})
		}
	}
	b, err := mem.Read(ranges...)
	if err != nil {
		return err
	}
	for _, d := range b[:n] {
		if !bytes.HasPrefix(d, battleName) { // what is left of an older battle
			return nil
		}
	}
	set1, rest := b[n], b[n+1:]
	kind, style := le.Uint32(set1), le.Uint32(set1[4:])
	for i := range ts {
		t := &ts[i]
		if t.data == nil && i != foe1 {
			continue
		}
		t.raw, rest = rest[0][8:], rest[1:]
		for k := range t.data {
			t.data[k] = b[t.at+k][battleTag:]
		}
	}
	// a Pokemon's bytes in its team's party, and its place in the team (from 1; 0: not readable)
	find := func(i int, d []byte) ([]byte, int) {
		off, slot := le.Uint32(d[battleSource:])-ts[i].list-8, int(d[battleID])-teamID[i]+1
		if off%PartyMonSize != 0 || off/PartyMonSize >= 6 || slot < 1 || slot > 6 {
			return nil, 0
		}
		return ts[i].raw[off:][:PartyMonSize], slot
	}
	ts[you].party = out.Party
	ts[foe2].first = len(ts[foe1].data) // one list for the two opponents
	for i := range ts {
		t := &ts[i]
		for _, d := range t.data {
			raw, slot := find(i, d)
			if raw == nil {
				continue
			}
			if i == you {
				evs(t.party, raw)
			} else if m := l.foe(raw, t.first+slot, i); m != nil {
				t.party = append(t.party, m)
			}
		}
		if i != you {
			slices.SortFunc(t.party, func(a, b any) int { return slotOf(a) - slotOf(b) })
		}
	}

	bt := &contract.Battle{Kind: "wild", Double: style == 1, Active: []contract.Active{}}
	var who [teams]*contract.Trainer
	if kind != 0 {
		bt.Kind = "trainer"
		for k, i := range []int{foe1, ally, foe2} {
			if i != foe1 && ts[i].data == nil {
				continue
			}
			if who[i], err = l.trainer(mem, le.Uint32(set1[setupTrainer+4*k:])); err != nil {
				return err
			}
		}
	}
	perSide := 1 // how many are on the field per side: the first ones of the tables
	switch style {
	case 1:
		perSide = 2
	case 2:
		perSide = 3
	}
	var active [teams][]contract.Active
	for i := range ts {
		t, partner := &ts[i], &ts[(i+2)%teams]
		field, place := perSide, 0
		if partner.data != nil && t.data != nil { // two teams share the side
			field, place = 1, i/2
		}
		for k, d := range t.data {
			slot := int(d[battleID]) - teamID[i] + 1
			if slot < 1 || slot > 6 {
				continue
			}
			slot += t.first
			a := activeDTO(d)
			l.overlay(t.party, slot, a, d)
			if k < field && a.HP.Max > 0 {
				a.Side, a.Slot, a.Position = [2]string{"player", "opponent"}[i%2], slot, 2*(k+place)+i%2
				active[i] = append(active[i], a)
			}
		}
	}
	bt.Active = append(append(append(bt.Active, active[you]...), active[foe1]...), active[foe2]...)
	bt.Pending = active[you] == nil || active[foe1] == nil && active[foe2] == nil
	bt.Trainer = who[foe1]
	if ts[foe2].data != nil {
		bt.Second = &contract.Second{Trainer: who[foe2], FirstSlot: ts[foe2].first + 1}
	}
	if t := &ts[ally]; t.data != nil {
		bt.Ally = &contract.Ally{Trainer: who[ally], Party: t.party, Active: active[ally]}
		if bt.Ally.Party == nil {
			bt.Ally.Party = []any{}
		}
		if bt.Ally.Active == nil {
			bt.Ally.Active = []contract.Active{}
		}
	}
	out.Opponent.Party = append(append([]any{}, ts[foe1].party...), ts[foe2].party...)
	out.Opponent.LastBattle = false
	out.Battle = bt
	return nil
}

// trainer reads who a trainer is; nil if the class is not the one the ROM gives that trainer.
func (l *Live) trainer(mem Memory, at uint32) (*contract.Trainer, error) {
	if !inRAM(at) {
		return nil, nil
	}
	b, err := mem.Read(rng{Addr: at, Len: 8})
	if err != nil {
		return nil, err
	}
	t := l.D.Trainer(int(le.Uint32(b[0])))
	if t != nil && t.ClassID != int(le.Uint32(b[0][4:])) {
		return nil, nil
	}
	return t, nil
}

func activeDTO(d []byte) contract.Active {
	w := func(at int) int { return int(le.Uint16(d[at:])) }
	st := func(i int) int { return w(battleStats + 2*i) }
	sg := func(i int) int { return int(d[battleStages+i]) - 6 }
	a := contract.Active{HP: contract.HP{Current: w(battleHP), Max: w(battleMaxHP)},
		Stats: contract.BattleStats{Atk: st(0), Def: st(1), SpA: st(2), SpD: st(3), Spe: st(4)},
		Stages: contract.Stages{BattleStats: contract.BattleStats{Atk: sg(0), Def: sg(1), SpA: sg(2), SpD: sg(3), Spe: sg(4)},
			Acc: sg(5), Eva: sg(6)}, Moves: []contract.Move{}, Status: condOf(d)}
	for i := 0; i < 4; i++ {
		m := d[battleMoves+i*battleMove:]
		if id := int(le.Uint16(m)); id != 0 {
			a.Moves = append(a.Moves, contract.Move{ID: id, PP: int(m[2]), PPMax: int(m[3])})
		}
	}
	return a
}

// condOf: the status condition in a battle Pokemon's data (the parties get it only when the battle
// ends). Each condition's bits 0-2 are its kind: 1 = until cured, others = for some turns or with
// a count. Paralysis is checked in game; the others follow the game's own order of conditions, and
// any poison that is not a plain one is taken as bad poison.
func condOf(d []byte) *string {
	for i, name := range []string{"par", "slp", "frz", "brn", "psn"} {
		v := le.Uint32(d[battleConds+4*i:])
		if v&7 == 0 {
			continue
		}
		if name == "psn" && v != 1 {
			name = "tox"
		}
		return &name
	}
	return nil
}

func slotOf(x any) int {
	switch m := x.(type) {
	case contract.Mon:
		return m.Slot
	case contract.Invalid:
		return m.Slot
	}
	return 0
}

// foe reads a Pokemon that is not yours. Caught while the game works on it (decrypted in place, but
// for the PID): as it was read before.
func (l *Live) foe(raw []byte, slot, team int) any {
	x, ok := l.mon(raw, slot)
	key := foeKey{le.Uint32(raw), team}
	if m, is := x.(contract.Mon); is && ok {
		if l.foes == nil {
			l.foes = map[foeKey]contract.Mon{}
		}
		l.foes[key] = m
	} else if m, had := l.foes[key]; had {
		m.Slot = slot
		return m
	}
	return x
}

// evs: the EVs gained in a battle go to its copy of the party (raw: a Pokemon of it); the
// party itself gets them when the battle ends.
func evs(party []any, raw []byte) {
	c, ok := Decode(raw)
	if !ok {
		return
	}
	for i, x := range party {
		if m, is := x.(contract.Mon); is && m.PID == c.PID() && m.OTID == c.u32(0x0C) {
			m.EVs = c.EVs()
			party[i] = m
		}
	}
}

// During a battle the party's own structures keep the HP, status, PP, EXP and level it started with:
// the live ones (d, the battle's data) replace them, for the Pokemon on the bench too.
func (l *Live) overlay(party []any, slot int, a contract.Active, d []byte) {
	for i, x := range party {
		m, ok := x.(contract.Mon)
		if !ok || m.Slot != slot || m.PartyData == nil {
			continue
		}
		p := *m.PartyData
		p.HP = a.HP
		if p.Status = a.Status; p.Status == nil || *p.Status != "slp" {
			p.SleepTurns = 0
		}
		m.PartyData = &p
		if base, _, _ := strings.Cut(m.Icon, "-"); base == strconv.Itoa(int(le.Uint16(d[battleMon:]))) { // (not transformed)
			m.Moves = a.Moves
		}
		if total := int(le.Uint32(d[battleExp:])); total > m.Exp.Total {
			_, m.Exp = l.D.Exp(m.SpeciesID, total)
		}
		if lv := int(d[battleLevel]); lv > m.Level && lv <= 100 {
			m.Level = lv
			p.Stats = contract.Stats{HP: a.HP.Max, Atk: a.Stats.Atk, Def: a.Stats.Def, Spe: a.Stats.Spe, SpA: a.Stats.SpA, SpD: a.Stats.SpD}
		}
		party[i] = m
	}
}

const (
	settleMax  = 5 * time.Second        // the longest wait for a battle's results
	settleRest = 500 * time.Millisecond // once a Pokemon has them, for the others
)

// settle: the save's party gets a battle's results (HP, EXP, level...) only when the battle ends, and
// the battle's data can be gone before that: until then each Pokemon stays as the battle left it,
// or it would go back for a moment to what it was before the battle.
func (l *Live) settle(party []any, now time.Time) {
	f := l.fought
	if f == nil {
		return
	}
	if f.until.IsZero() {
		f.until = now.Add(settleMax)
	}
	if l.save == nil || now.After(f.until) {
		l.fought = nil
		return
	}
	for i, x := range party {
		m, ok := x.(contract.Mon)
		if !ok {
			continue
		}
		was, had := monIn(f.saved, m)
		live, fine := monIn(f.live, m)
		if !had || !fine {
			continue
		}
		if was.Slot = m.Slot; !reflect.DeepEqual(was, m) { // written
			if t := now.Add(settleRest); t.Before(f.until) {
				f.until = t
			}
			continue
		}
		live.Slot = m.Slot
		party[i] = live
	}
}

// monIn finds the same Pokemon in another reading of the party.
func monIn(party []any, m contract.Mon) (contract.Mon, bool) {
	for _, x := range party {
		if o, ok := x.(contract.Mon); ok && o.PID == m.PID && o.OTID == m.OTID {
			return o, true
		}
	}
	return contract.Mon{}, false
}

// UpdateBoxes reads `n` boxes (they take turns) with their names; true if something changed.
func (l *Live) UpdateBoxes(mem Memory, n int) (bool, error) {
	if l.save == nil {
		return false, nil
	}
	ranges := []rng{{Addr: l.P.Save, Len: saveBoxNames + boxCount*boxNameSize}}
	for i := 0; i < n; i++ {
		ranges = append(ranges, rng{Addr: l.P.Save + saveBoxes + uint32((l.nextBox+i)%boxCount)*boxStride, Len: boxSlots * BoxMonSize})
	}
	b, err := mem.Read(ranges...)
	if err != nil {
		return false, err
	}
	changed := false
	if c := int(le.Uint32(b[0])); c < boxCount && c != l.current {
		l.current, changed = c, true
	}
	for i := 0; i < n; i++ {
		k := (l.nextBox + i) % boxCount
		name := b[0][saveBoxNames+k*boxNameSize:][:boxNameSize]
		raw := append(slices.Clone(name), b[i+1]...)
		if bytes.Equal(raw, l.boxes[k].raw) {
			continue
		}
		mons, good := l.mons(b[i+1], boxSlots, BoxMonSize)
		if !good && l.boxes[k].body != nil && !bytes.Equal(raw, l.boxes[k].seen) {
			l.boxes[k].seen = raw // (once more, to be sure: see readParty)
			continue
		}
		if mons == nil {
			mons = []any{}
		}
		h := fnv.New64a()
		h.Write(raw)
		x := box{raw: raw, hash: fmt.Sprintf("%016x", h.Sum64())}
		x.body, err = json.Marshal(contract.Box{V: contract.Version, RomID: l.D.RomID, Save: l.save.ID, Index: k,
			Name: nds.UTF16(name), Hash: x.hash, Mons: mons})
		if err != nil {
			return false, err
		}
		l.boxes[k], changed = x, true
	}
	l.nextBox = (l.nextBox + n) % boxCount
	return changed, nil
}

// Box returns the JSON of a box, nil when there is none (yet).
func (l *Live) Box(n int) []byte {
	if n < 0 || n >= boxCount || l.save == nil {
		return nil
	}
	return l.boxes[n].body
}
