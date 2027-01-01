package gen3

import (
	"encoding/json"
	"errors"
	"fmt"
	"slices"

	"livelevels/retroarch/internal/contract"
)

const (
	ramBase, ramEnd = 0x02000000, 0x02040000

	boxCount, boxSlots = 14, 30
	boxBytes           = boxSlots * boxMonSize
	boxNames           = 4 + boxCount*boxBytes // before the boxes, the current one
	boxNameSize        = 9
	storageSize        = boxNames + boxCount*boxNameSize
	storageBlock       = 0x4000

	battleMonSize = 0x58

	safariBattle = 1 << 7 // gBattleTypeFlags
)

// Live follows the running game.
type Live struct {
	*ROM

	// The save's blocks (SaveBlock1, SaveBlock2, the PC): the game moves them around, e.g. when
	// a battle starts. Read together with what they hold: if they moved, it is read again.
	blocks [3]uint32
	// gBattleStruct, in a battle of the Safari Zone only (0: not needed, or not there)
	battleStruct uint32

	storage []byte // the PC, as last read
	hashes  []string
	save    *contract.Save

	// the battle's party: see battleParty
	order     []uint32
	good      []*mon
	broken    int
	maxBroken int
}

func NewLive(r *ROM) *Live { return &Live{ROM: r, maxBroken: 20} }

func (l *Live) Info() contract.Game {
	p := l.p
	return contract.Game{Code: p.GameCode, RomID: l.id, Profile: p.ID, Family: p.Family, Name: p.Name,
		Generation: p.Generation, Language: p.Language, Rules: &p.Rules, Settings: &contract.Settings{}}
}

func (l *Live) Catalog() []byte { return l.catalog }

var errMoving = errors.New("the save's blocks keep moving")

// memory is one moment of the game: blocks of RAM by address.
type memory map[uint32][]byte

func (m memory) u8(a uint32) int  { return int(m[a][0]) }
func (m memory) u16(a uint32) int { return int(le.Uint16(m[a])) }

// read takes everything a snapshot needs at once. The save's blocks (nil: not there yet) are
// valid only when their pointers, read in the same moment, are the ones used.
func (l *Live) read(mem Memory, boxes bool) (m memory, sb1, sb2 func(off uint32) []byte, err error) {
	a := &l.p.Addr
	pointers := [3]uint32{a.SaveBlock1Ptr, a.SaveBlock2Ptr, a.PokemonStoragePtr}
	fixed := []rng{{Addr: a.PlayerPartyCount, Len: 1}, {Addr: a.PlayerParty, Len: 6 * partyMonSize}, {Addr: a.EnemyParty, Len: 6 * partyMonSize},
		{Addr: a.GMainInBattle, Len: 1}, {Addr: a.BattleTypeFlags, Len: 4}, {Addr: a.BattlersCount, Len: 1}, {Addr: a.BattlerPartyIdx, Len: 8},
		{Addr: a.BattleMons, Len: 4 * battleMonSize}, {Addr: a.TrainerOpponentA, Len: 2}}
	if a.QuestLogState != 0 {
		fixed = append(fixed, rng{Addr: a.QuestLogState, Len: 1})
	}
	if a.BattleStructPtr != 0 {
		fixed = append(fixed, rng{Addr: a.BattleStructPtr, Len: 4}, rng{Addr: a.SafariBalls, Len: 1})
	}
	for _, p := range pointers {
		fixed = append(fixed, rng{Addr: p, Len: 4})
	}
	var in1 []rng // in SaveBlock1, by offset
	for _, pl := range l.p.Daycare.Places {
		n := uint32(pl.Count) * l.p.Daycare.MonSize
		if pl.EggPID != 0 {
			n = pl.EggSteps + 1
		}
		in1 = append(in1, rng{Addr: pl.Offset, Len: int(n)})
	}
	if l.p.RivalNameOffset != 0 {
		in1 = append(in1, rng{Addr: l.p.RivalNameOffset, Len: 8})
	}
	for try := 0; try < 5; try++ {
		ranges := slices.Clone(fixed)
		in := func(block uint32, r rng) bool {
			ok := block >= ramBase && block+r.Addr+uint32(r.Len) <= ramEnd
			if ok {
				ranges = append(ranges, rng{Addr: block + r.Addr, Len: r.Len})
			}
			return ok
		}
		ok1 := true
		for _, r := range in1 {
			ok1 = in(l.blocks[0], r) && ok1
		}
		ok2 := in(l.blocks[1], rng{Len: 14})
		if l.battleStruct != 0 {
			in(l.battleStruct, rng{Addr: l.p.SafariBytes, Len: 4})
		}
		storageAt := len(ranges)
		for at := 0; boxes && at < storageSize; at += storageBlock {
			in(l.blocks[2], rng{Addr: uint32(at), Len: min(storageBlock, storageSize-at)})
		}
		b, err := mem.Read(ranges...)
		if err != nil {
			return nil, nil, nil, err
		}
		m = memory{}
		for i, r := range ranges[:storageAt] {
			m[r.Addr] = b[i]
		}
		moved := false
		for i, p := range pointers {
			if v := le.Uint32(m[p]); v != l.blocks[i] {
				l.blocks[i], moved = v, true
			}
		}
		// (the battle's own block: only the Safari Zone's battles need it)
		if a.BattleStructPtr != 0 {
			at := uint32(0)
			if m.u8(a.GMainInBattle)&2 != 0 && le.Uint32(m[a.BattleTypeFlags])&safariBattle != 0 {
				if at = le.Uint32(m[a.BattleStructPtr]); at < ramBase || at >= ramEnd-0x200 {
					at = 0
				}
			}
			if at != l.battleStruct {
				l.battleStruct, moved = at, moved || at != 0
			}
		}
		if moved {
			continue
		}
		if boxes {
			l.storage = slices.Concat(b[storageAt:]...)
			if len(l.storage) != storageSize || l.storage[0] >= boxCount {
				l.storage = nil
			}
		}
		block := func(at uint32, ok bool) func(uint32) []byte {
			if !ok {
				return nil
			}
			return func(off uint32) []byte { return m[at+off] }
		}
		return m, block(l.blocks[0], ok1), block(l.blocks[1], ok2), nil
	}
	return nil, nil, nil, errMoving
}

// Refresh reads the game (the PC too, when asked) and returns the state to publish: "ok" with
// the live data, "replay" or "error".
func (l *Live) Refresh(mem Memory, boxes bool) (state, message string, live *contract.Live, err error) {
	m, sb1, sb2, err := l.read(mem, boxes)
	if err != nil {
		return "", "", nil, err
	}
	a := &l.p.Addr
	// FRLG's Quest Log replays the last session's scenes when a save is loaded: meanwhile the
	// game keeps an invented party and PC in memory
	if a.QuestLogState != 0 {
		if q := m.u8(a.QuestLogState); q == 2 || q == 3 {
			return "replay", "", nil, nil
		}
	}
	count := m.u8(a.PlayerPartyCount)
	if count > 6 {
		return "error", fmt.Sprintf("invalid party count %d", count), nil, nil
	}
	l.save = readSave(sb2)
	fighting := m.u8(a.GMainInBattle)&2 != 0
	party := l.battleParty(mons(m[a.PlayerParty][:count*partyMonSize]), fighting)
	foes := mons(m[a.EnemyParty])
	live = &contract.Live{Party: l.list(party), Opponent: contract.Opponent{LastBattle: !fighting, Party: l.list(foes)}, Save: l.save}
	if fighting {
		live.Battle = l.battle(m, sb1, party, foes)
	}
	if boxes {
		l.hashBoxes()
	}
	if l.storage != nil {
		live.Boxes = &contract.Boxes{Current: int(l.storage[0]), Hashes: slices.Clone(l.hashes)}
	}
	l.daycare(live, sb1)
	return "ok", "", live, nil
}

// mons decodes a party, without its empty slots
func mons(b []byte) (out []*mon) {
	for ; len(b) >= partyMonSize; b = b[partyMonSize:] {
		if m := decode(b[:partyMonSize]); m != nil {
			out = append(out, m)
		}
	}
	return out
}

func (l *Live) list(ms []*mon) []any {
	out := []any{}
	for i, m := range ms {
		out = append(out, l.entry(m, i+1))
	}
	return out
}

// During a battle the party keeps the order it had when the battle started: the battle's party
// menu reorders it while it is open (the active Pokemon first) and puts it back when it closes.
// A Pokemon that joins during the battle (a catch) goes last. A reading caught halfway through
// the reordering (a wrong checksum, or the same Pokemon twice) is ignored for a while.
func (l *Live) battleParty(now []*mon, fighting bool) []*mon {
	if !fighting {
		l.order, l.good, l.broken = nil, nil, 0
		return now
	}
	byPID := map[uint32]*mon{}
	for _, m := range now {
		if m.invalid || byPID[m.pid()] != nil {
			if l.broken++; l.broken <= l.maxBroken && l.good != nil {
				return l.good
			}
			return now
		}
		byPID[m.pid()] = m
	}
	l.broken = 0
	if l.order == nil {
		l.order = []uint32{}
	}
	for _, m := range now {
		if !slices.Contains(l.order, m.pid()) {
			l.order = append(l.order, m.pid())
		}
	}
	l.good = nil
	for _, pid := range l.order {
		if m := byPID[pid]; m != nil {
			l.good = append(l.good, m)
		}
	}
	return l.good
}

// readSave: the player's name @0 (7 characters), gender @8, trainer ID @10 (nil: no game started)
func readSave(sb2 func(uint32) []byte) *contract.Save {
	if sb2 == nil {
		return nil
	}
	b := sb2(0)
	id := le.Uint32(b[10:])
	if id == 0 {
		return nil
	}
	return &contract.Save{ID: fmt.Sprintf("%08x", id), PlayerName: Text(b[:8]), PlayerFemale: b[8] == 1, TrainerID: int(id & 0xFFFF)}
}

// battle: the Pokemon on the field are found by personality, not by their place in the party
// (see battleParty). The personality also tells the last battle's leftovers apart: when a battle
// starts the places are set a moment before the field's data; meanwhile it is pending.
// Where the player has nobody on the field (the Safari Zone…) only the opponent's side is waited for.
func (l *Live) battle(m memory, sb1 func(uint32) []byte, party, foes []*mon) *contract.Battle {
	a := &l.p.Addr
	flags := le.Uint32(m[a.BattleTypeFlags])
	bt := &contract.Battle{Kind: "wild", Double: flags&1 != 0, Active: []contract.Active{}}
	if flags&8 != 0 {
		bt.Kind = "trainer"
		var rival []byte
		if sb1 != nil && l.p.RivalNameOffset != 0 {
			rival = sb1(l.p.RivalNameOffset)
		}
		bt.Trainer = l.trainer(m.u16(a.TrainerOpponentA), rival)
	}
	n := m.u8(a.BattlersCount)
	if n != 4 {
		n = 2
	}
	place := func(i int) uint16 { return le.Uint16(m[a.BattlerPartyIdx][2*i:]) }
	nobody := flags&l.p.NobodyFlags != 0
	found := [2]bool{nobody}
	for i := 0; i < n; i++ {
		if nobody && i&1 == 0 {
			continue
		}
		if i+2 < n && place(i) == place(i+2) { // (two of a side can't share a place)
			continue
		}
		side, team := "player", party
		if i&1 == 1 {
			side, team = "opponent", foes
		}
		b := m[a.BattleMons][i*battleMonSize:][:battleMonSize]
		w := func(at int) int { return int(le.Uint16(b[at:])) }
		slot := slices.IndexFunc(team, func(x *mon) bool { return !x.invalid && x.pid() == le.Uint32(b[0x48:]) && x.species() == w(0) })
		if slot < 0 {
			continue
		}
		stage := func(at int) int { return int(b[0x18+at]) - 6 }
		x := contract.Active{Side: side, Position: i, Slot: slot + 1, HP: contract.HP{Current: w(0x28), Max: w(0x2C)},
			Stats: contract.BattleStats{Atk: w(2), Def: w(4), Spe: w(6), SpA: w(8), SpD: w(10)},
			Stages: contract.Stages{BattleStats: contract.BattleStats{Atk: stage(1), Def: stage(2), Spe: stage(3), SpA: stage(4), SpD: stage(5)},
				Acc: stage(6), Eva: stage(7)},
			Moves: l.movesDTO(b[0x0C:], b[0x24:], b[0x3B])}
		turns := 0
		x.Status, turns = status(le.Uint32(b[0x4C:]))
		x.SleepTurns = &turns
		bt.Active = append(bt.Active, x)
		found[i&1] = true
	}
	bt.Pending = !found[0] || !found[1]
	if flags&safariBattle != 0 && !bt.Pending {
		bt.Safari = l.safari(m)
	}
	return bt
}

// safari: the throws' counters and the two factors of a Safari Zone battle (rock, bait, escape,
// catch: one byte each), the Balls left and the species' own catch factor.
func (l *Live) safari(m memory) *contract.Safari {
	a, s := &l.p.Addr, &contract.Safari{}
	b := m[l.battleStruct+l.p.SafariBytes]
	if l.battleStruct == 0 || b == nil {
		return s
	}
	n := func(v int) *int { return &v }
	s.CatchBase = n(int(l.base(int(le.Uint16(m[a.BattleMons][battleMonSize:])))[8]) * 100 / 1275)
	s.Balls, s.Angry, s.Eating, s.Flee, s.Catch = n(m.u8(a.SafariBalls)), n(int(b[0])), n(int(b[1])), n(int(b[2])), n(int(b[3]))
	return s
}

// daycare: the game keeps a Pokemon as it was left and adds its steps to its EXP (up to
// Lv.100's) only when it is taken back; it is sent as it will be then.
func (l *Live) daycare(live *contract.Live, sb1 func(uint32) []byte) {
	if sb1 == nil {
		return
	}
	live.Daycare = []any{}
	dc := &l.p.Daycare
	for _, pl := range dc.Places {
		b := sb1(pl.Offset)
		d := contract.Daycare{Place: pl.ID}
		if pl.EggPID != 0 {
			d.WaitingEgg = &contract.WaitingEgg{}
			if pid := le.Uint32(b[pl.EggPID:]); pid != 0 {
				*d.WaitingEgg = contract.WaitingEgg{Ready: true, PID: &pid}
			}
			if live.EggSteps == nil {
				steps := int(b[pl.EggSteps])
				live.EggSteps = &steps
			}
		}
		for i := 0; i < pl.Count; i++ {
			at := b[uint32(i)*dc.MonSize:]
			m := decode(at[:boxMonSize])
			if m == nil {
				continue
			}
			if m.invalid {
				d.Mons = append(d.Mons, l.entry(m, i+1))
				continue
			}
			steps, exp := int(le.Uint32(at[dc.Steps:])), m.exp()
			left := l.level(m.species(), exp)
			if g := l.growthRate(m.species()); g <= 5 {
				exp = max(exp, min(exp+steps, l.expFor(g, 100)))
			}
			d.Mons = append(d.Mons, contract.DaycareMon{Mon: l.dto(m, i+1, exp), Steps: steps, LevelLeft: left})
		}
		if d.Mons != nil {
			live.Daycare = append(live.Daycare, d)
		}
	}
}

func boxName(storage []byte, n int) []byte { return storage[boxNames+n*boxNameSize:][:boxNameSize] }

// hashBoxes: a box changed when its Pokemon or its name did
func (l *Live) hashBoxes() {
	if l.storage == nil {
		return
	}
	l.hashes = make([]string, boxCount)
	for n := range l.hashes {
		raw := slices.Concat(l.storage[4+n*boxBytes:][:boxBytes], boxName(l.storage, n))
		l.hashes[n] = hash(raw)
	}
}

// hash: 32-bit FNV-1a taking four bytes at a time, as the mGBA backend's: the app keeps the
// boxes it has when the other backend reads the same save.
func hash(b []byte) string {
	h := uint32(0x811C9DC5)
	for ; len(b) >= 4; b = b[4:] {
		h = (h ^ le.Uint32(b)) * 0x01000193
	}
	for _, c := range b {
		h = (h ^ uint32(c)) * 0x01000193
	}
	return fmt.Sprintf("%08x", h)
}

// Box returns the JSON of a box, nil when there is none (yet).
func (l *Live) Box(n int) []byte {
	if n < 0 || n >= boxCount || l.storage == nil || l.save == nil {
		return nil
	}
	out := contract.Box{V: contract.Version, RomID: l.id, Save: l.save.ID, Index: n, Name: Text(boxName(l.storage, n)),
		Hash: l.hashes[n], Mons: []any{}}
	for i := 0; i < boxSlots; i++ {
		if m := decode(l.storage[4+n*boxBytes+i*boxMonSize:][:boxMonSize]); m != nil {
			out.Mons = append(out.Mons, l.entry(m, i+1))
		}
	}
	b, _ := json.Marshal(out)
	return b
}
