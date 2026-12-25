package gen5

import (
	"bytes"
	"encoding/json"
	"fmt"
	"hash/fnv"
	"slices"
	"strconv"
	"strings"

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
	// Battles: two tables {6 pointers, count}, yours then the opponent's, of the Pokemon's
	// live data. (The game keeps a second copy, 0xE8 further, which gets the result of the
	// whole turn at once, seconds before the screen shows it: not used, it would spoil it.)
	Battle uint32
	// Pointers to the two parties the battle started with ({u32 6, u32 count, Pokemon}).
	BattleParties uint32
	// Pointer to the battle's setup: u32 opponent (0 = wild), u32 style (0 single, 1 double, 2 triple, 3 rotation);
	// at setupTrainer, a pointer to the opposing trainer {u32 ID, u32 class, ...}.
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
	battleID     = 0x19 // its place when the battle started: yours from 0, the opponent's from foeID
	battleStats  = 0xEE // Atk Def SpA SpD Spe, u16 each
	battleStages = 0xFC // Atk Def SpA SpD Spe Acc Eva, 6 = none
	battleMoves  = 0x104
	battleMove   = 14 // {u16 id, u8 pp, u8 max pp, ...}
	battleSize   = 0x104 + 4*battleMove
)

const setupTrainer = 0x4C

const foeID = 12

var battleName = []byte("btl_pokeparam.c")

// Memory reads the game; all the ranges of a call come from the same moment.
type Memory interface {
	Read(...retroarch.Range) ([][]byte, error)
}

type rng = retroarch.Range

// Live follows the running game.
type Live struct {
	P *Profile
	D *Data

	party    []any // the last good reading
	partyBad int
	foes     map[uint32]contract.Mon // this battle's opponents, as last read well (by PID)
	save     *contract.Save
	boxes    [boxCount]box
	nextBox  int
	current  int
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
		rng{Addr: l.P.Battle, Len: 0x38},
		rng{Addr: l.P.BattleParties, Len: 8},
		rng{Addr: l.P.BattleSetup, Len: 4})
	if err != nil {
		return nil, err
	}
	l.readPlayer(b[1])
	l.readParty(b[0])
	out := &contract.Live{Party: slices.Clone(l.party), Opponent: contract.Opponent{LastBattle: true, Party: []any{}},
		Save: l.save}
	if out.Party == nil {
		out.Party = []any{}
	}
	if err := l.battle(mem, out, b[2], b[3], b[4]); err != nil {
		return nil, err
	}
	if out.Battle == nil {
		l.foes = nil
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
		l.boxes, l.nextBox, l.party = [boxCount]box{}, 0, nil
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

func (l *Live) battle(mem Memory, out *contract.Live, tables, parties, setup []byte) error {
	type side struct {
		name string
		list uint32
		ptrs []uint32
		mons []any
	}
	sides := []*side{{name: "player"}, {name: "opponent"}}
	ranges := []rng{}
	for i, s := range sides {
		t := tables[i*0x1C:]
		n := le.Uint32(t[0x18:])
		s.list = le.Uint32(parties[4*i:])
		if n > 6 || !inRAM(s.list) {
			return nil
		}
		for k := uint32(0); k < n; k++ {
			p := le.Uint32(t[4*k:])
			if !inRAM(p) {
				return nil
			}
			s.ptrs = append(s.ptrs, p)
			ranges = append(ranges, rng{Addr: p - battleTag, Len: battleTag + battleSize})
		}
	}
	if len(sides[0].ptrs) == 0 {
		return nil
	}
	set := le.Uint32(setup)
	if !inRAM(set) {
		return nil
	}
	n := len(ranges)
	ranges = append(ranges, rng{Addr: sides[1].list, Len: 8 + 6*PartyMonSize}, rng{Addr: set, Len: setupTrainer + 4},
		rng{Addr: sides[0].list, Len: 8 + 6*PartyMonSize})
	b, err := mem.Read(ranges...)
	if err != nil {
		return err
	}
	for _, d := range b[:n] {
		if !bytes.HasPrefix(d, battleName) { // what is left of an older battle
			return nil
		}
	}
	foes, kind, style := b[n], le.Uint32(b[n+1]), le.Uint32(b[n+1][4:])
	for _, d := range b[len(sides[0].ptrs):n] {
		d = d[battleTag:]
		off := le.Uint32(d[battleSource:]) - sides[1].list - 8
		slot := int(d[battleID]) - foeID + 1
		if off%PartyMonSize != 0 || off/PartyMonSize >= 6 || slot < 1 || slot > 6 {
			continue
		}
		if m := l.foe(foes[8+off:][:PartyMonSize], slot); m != nil {
			out.Opponent.Party = append(out.Opponent.Party, m)
		}
	}
	for _, d := range b[:len(sides[0].ptrs)] {
		d = d[battleTag:]
		if off := le.Uint32(d[battleSource:]) - sides[0].list - 8; off%PartyMonSize == 0 && off/PartyMonSize < 6 {
			evs(out.Party, b[n+2][8+off:][:PartyMonSize])
		}
	}
	slices.SortFunc(out.Opponent.Party, func(a, b any) int { return slotOf(a) - slotOf(b) })
	out.Opponent.LastBattle = false

	field := 1 // how many are on the field per side: the first ones of the table
	switch style {
	case 1:
		field = 2
	case 2:
		field = 3
	}
	bt := &contract.Battle{Kind: "wild", Double: style == 1, Active: []contract.Active{}}
	if kind != 0 {
		bt.Kind = "trainer"
		if bt.Trainer, err = l.trainer(mem, le.Uint32(b[n+1][setupTrainer:])); err != nil {
			return err
		}
	}
	out.Battle = bt
	at := 0
	for i, s := range sides {
		found := false
		for k := range s.ptrs {
			d := b[at][battleTag:]
			at++
			slot, party := int(d[battleID])+1, out.Party
			if i == 1 {
				slot, party = slot-foeID, out.Opponent.Party
			}
			if slot < 1 || slot > 6 {
				continue
			}
			a := activeDTO(d)
			l.overlay(party, slot, a, d)
			if k < field && a.HP.Max > 0 {
				a.Side, a.Slot, a.Position = s.name, slot, 2*k+i
				bt.Active = append(bt.Active, a)
				found = true
			}
		}
		bt.Pending = bt.Pending || !found
	}
	return nil
}

// trainer reads who the opponent is; nil if the class is not the one the ROM gives that trainer.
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
			Acc: sg(5), Eva: sg(6)}, Moves: []contract.Move{}}
	for i := 0; i < 4; i++ {
		m := d[battleMoves+i*battleMove:]
		if id := int(le.Uint16(m)); id != 0 {
			a.Moves = append(a.Moves, contract.Move{ID: id, PP: int(m[2]), PPMax: int(m[3])})
		}
	}
	return a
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

// foe reads an opponent's Pokemon. Caught while the game works on it (decrypted in place, but
// for the PID): as it was read before.
func (l *Live) foe(raw []byte, slot int) any {
	x, ok := l.mon(raw, slot)
	pid := le.Uint32(raw)
	if m, is := x.(contract.Mon); is && ok {
		if l.foes == nil {
			l.foes = map[uint32]contract.Mon{}
		}
		l.foes[pid] = m
	} else if m, had := l.foes[pid]; had {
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

// During a battle the party's own structures keep the HP, PP, EXP and level it started with:
// the live ones (d, the battle's data) replace them, for the Pokemon on the bench too.
func (l *Live) overlay(party []any, slot int, a contract.Active, d []byte) {
	for i, x := range party {
		m, ok := x.(contract.Mon)
		if !ok || m.Slot != slot || m.PartyData == nil {
			continue
		}
		p := *m.PartyData
		p.HP = a.HP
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
