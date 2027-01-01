package gen3

import (
	"encoding/json"
	"fmt"
	"hash/crc32"
	"math/rand"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"slices"
	"testing"

	"livelevels/retroarch/internal/contract"
	"livelevels/retroarch/internal/retroarch"
)

// The mGBA backend's engine (Lua) and this one must send the same data for the same memory.
// The memories are made here, on an invented ROM; with the user's own files too:
//   LIVELEVELS_GBA=<ROMs, separated as in PATH>   the same, on real ROMs
//   LIVELEVELS_GBA_RAM=<folder>                   and real memories (<profile>-*.ram: EWRAM + IWRAM)

const lua = "../../../mgba"

// ram is a memory image; it answers as RetroArch does, moving the blocks when asked.
type ram []byte

func (r ram) at(a uint32) []byte {
	if a >= 0x03000000 {
		return r[a-0x03000000+0x40000:]
	}
	return r[a-0x02000000:]
}
func (r ram) Read(ranges ...retroarch.Range) (out [][]byte, err error) {
	for _, x := range ranges {
		b := make([]byte, x.Len)
		copy(b, r.at(x.Addr))
		out = append(out, b)
	}
	return out, nil
}
func (r ram) u16(a uint32, v int)    { le.PutUint16(r.at(a), uint16(v)) }
func (r ram) u32(a uint32, v uint32) { le.PutUint32(r.at(a), v) }

// makeMon writes a random Pokemon with a right checksum.
func makeMon(rd *rand.Rand, b []byte, species int) {
	rd.Read(b)
	for i := 8; i < 27; i++ { // (text: any glyph)
		if rd.Intn(8) == 0 {
			b[i] = 0xFF
		}
	}
	var d [48]byte
	rd.Read(d[:])
	at := map[byte]int{}
	for i, c := range []byte(orders[le.Uint32(b)%24]) {
		at[c] = 12 * i
	}
	le.PutUint16(d[at['G']:], uint16(species))
	le.PutUint32(d[at['G']+4:], uint32(rd.Intn(1700000)))
	for i := 0; i < 4; i++ {
		le.PutUint16(d[at['A']+2*i:], uint16(rd.Intn(355)))
	}
	sum := uint16(0)
	for i := 0; i < 48; i += 2 {
		sum += le.Uint16(d[i:])
	}
	le.PutUint16(b[28:], sum)
	key := le.Uint32(b) ^ le.Uint32(b[4:])
	for i := 0; i < 48; i += 4 {
		le.PutUint32(b[32+i:], le.Uint32(d[i:])^key)
	}
	if len(b) >= partyMonSize {
		b[84] = byte(1 + rd.Intn(100))
	}
}

func species(rd *rand.Rand) int { return 1 + rd.Intn(dexSpecies) }

// makeRAM invents a moment of a game: a party, an opponent, a battle or not, the PC, a Day Care.
func makeRAM(rd *rand.Rand, p *Profile, battle, trainer, double bool) ram {
	r, a := make(ram, 0x48000), &p.Addr
	sb1, sb2, pc := uint32(0x02025000+4*rd.Intn(32)), uint32(0x02024800+4*rd.Intn(16)), uint32(0x02029800+4*rd.Intn(32))
	r.u32(a.SaveBlock1Ptr, sb1)
	r.u32(a.SaveBlock2Ptr, sb2)
	r.u32(a.PokemonStoragePtr, pc)
	rd.Read(r.at(sb2)[:14])
	r.at(sb2)[8] = byte(rd.Intn(2))
	count := 2 + rd.Intn(5)
	r.at(a.PlayerPartyCount)[0] = byte(count)
	for i := 0; i < count; i++ {
		makeMon(rd, r.at(a.PlayerParty + uint32(i)*100)[:100], species(rd))
	}
	foes := 2 + rd.Intn(5)
	for i := 0; i < foes; i++ {
		makeMon(rd, r.at(a.EnemyParty + uint32(i)*100)[:100], species(rd))
	}
	if rd.Intn(3) == 0 { // damaged
		r.at(a.EnemyParty + uint32(foes-1)*100)[40] ^= 4
	}
	flags := uint32(0)
	if trainer {
		flags |= 8
		r.u16(a.TrainerOpponentA, []int{1 + rd.Intn(700), 326, 414, 438}[rd.Intn(4)])
	}
	n := 2
	if double {
		flags, n = flags|1, 4
	}
	r.u32(a.BattleTypeFlags, flags)
	r.at(a.BattlersCount)[0] = byte(n)
	if battle {
		r.at(a.GMainInBattle)[0] = 2
	}
	for i := 0; i < n; i++ {
		from, place := a.PlayerParty, uint32(i/2)
		if i&1 == 1 {
			from = a.EnemyParty
		}
		r.u16(a.BattlerPartyIdx+uint32(2*i), int(place))
		m := decode(r.at(from + place*100)[:100])
		b := r.at(a.BattleMons + uint32(i)*battleMonSize)[:battleMonSize]
		rd.Read(b)
		for k := 0; k < 4; k++ {
			le.PutUint16(b[0x0C+2*k:], uint16(rd.Intn(355)))
		}
		for k := 0; k < 8; k++ {
			b[0x18+k] = byte(rd.Intn(13))
		}
		if !m.invalid && rd.Intn(6) != 0 { // (else: the last battle's leftovers)
			le.PutUint16(b, uint16(m.species()))
			le.PutUint32(b[0x48:], m.pid())
		}
		le.PutUint32(b[0x4C:], []uint32{0, 0, 3, 8, 0x10, 0x20, 0x40, 0x88}[rd.Intn(8)])
	}
	r.at(pc)[0] = byte(rd.Intn(boxCount))
	for i := 0; i < boxCount*boxSlots; i++ {
		if rd.Intn(4) == 0 {
			makeMon(rd, r.at(pc + 4 + uint32(i)*80)[:80], species(rd))
		}
	}
	rd.Read(r.at(pc + boxNames)[:boxCount*boxNameSize])
	for _, pl := range p.Daycare.Places {
		for i := 0; i < pl.Count; i++ {
			if rd.Intn(3) != 0 {
				at := r.at(sb1 + pl.Offset + uint32(i)*p.Daycare.MonSize)
				makeMon(rd, at[:80], species(rd))
				le.PutUint32(at[p.Daycare.Steps:], uint32(rd.Intn(200000)))
			}
		}
		if pl.EggPID != 0 {
			r.at(sb1 + pl.Offset + pl.EggSteps)[0] = byte(rd.Intn(256))
			if rd.Intn(2) == 0 {
				r.u32(sb1+pl.Offset+pl.EggPID, rd.Uint32())
			}
		}
	}
	if p.RivalNameOffset != 0 {
		copy(r.at(sb1+p.RivalNameOffset), []byte{0xC1, 0xD5, 0xE6, 0xED, 0xFF})
	}
	return r
}

// moments: random ones, then a battle whose party menu is opened and closed, a catch, the
// recap, a wrong party count, no game started.
func moments(p *Profile) (out []ram) {
	rd := rand.New(rand.NewSource(3))
	for i := 0; i < 24; i++ {
		out = append(out, makeRAM(rd, p, i%4 != 0, i%3 == 0, i%8 > 4), makeRAM(rd, p, false, false, false))
	}
	r := makeRAM(rd, p, true, true, false)
	add := func(f func(ram)) { r = slices.Clone(r); f(r); out = append(out, r) }
	party := r.at(p.Addr.PlayerParty)
	swap := func(r ram) {
		b := r.at(p.Addr.PlayerParty)
		x := slices.Clone(b[:100])
		copy(b[:100], b[100:200])
		copy(b[100:200], x)
	}
	for i := 0; i < 5; i++ {
		makeMon(rd, party[i*100:][:100], species(rd))
	}
	add(func(r ram) { r.at(p.Addr.PlayerPartyCount)[0] = 5 })
	add(swap)
	add(func(r ram) { copy(r.at(p.Addr.PlayerParty)[:100], r.at(p.Addr.PlayerParty + 100)[:100]) }) // caught halfway
	add(func(ram) {})                                                                               // (still: the last reading ignored)
	add(func(ram) {})                                                                               // (a real problem: shown)
	add(func(r ram) { copy(r.at(p.Addr.PlayerParty), out[len(out)-5].at(p.Addr.PlayerParty)[:500]) })
	add(func(r ram) {
		makeMon(rd, r.at(p.Addr.PlayerParty + 500)[:100], species(rd))
		r.at(p.Addr.PlayerPartyCount)[0] = 6
		swap(r)
	})
	add(func(r ram) { r.at(p.Addr.GMainInBattle)[0] = 0 })
	if q := p.Addr.QuestLogState; q != 0 {
		add(func(r ram) { r.at(q)[0] = 2 })
		add(func(r ram) { r.at(q)[0] = 0 })
	}
	add(func(r ram) { r.at(p.Addr.PlayerPartyCount)[0] = 9 })
	for _, flags := range []uint32{0x84, 0x204} {
		out = append(out, alone(rd, p, flags)...)
	}
	return append(out, make(ram, 0x48000))
}

// alone: a wild battle with these gBattleTypeFlags as it goes in the Safari Zone: the last
// battle's data still there for both sides, the opponent's in place, the player's zeroed.
func alone(rd *rand.Rand, p *Profile, flags uint32) []ram {
	a := &p.Addr
	r := makeRAM(rd, p, true, false, false)
	r.u32(a.BattleTypeFlags, flags)
	on := func(battler, party uint32) {
		makeMon(rd, r.at(party)[:100], species(rd))
		m := decode(r.at(party)[:100])
		r.u16(a.BattleMons+battler*battleMonSize, m.species())
		r.u32(a.BattleMons+battler*battleMonSize+0x48, m.pid())
	}
	on(0, a.PlayerParty)
	on(1, a.EnemyParty)
	if p.Addr.BattleStructPtr != 0 {
		r.u32(a.BattleStructPtr, 0x02000010)
		copy(r.at(0x02000010 + p.SafariBytes)[:4], []byte{6, 0, 5, 18})
		r.at(a.SafariBalls)[0] = 29
	}
	stale, zeroed := slices.Clone(r), slices.Clone(r)
	stale.at(a.BattleMons + battleMonSize + 0x48)[0] ^= 1
	clear(zeroed.at(a.BattleMons)[:battleMonSize])
	lost := slices.Clone(r) // (the game's block not there)
	if a.BattleStructPtr != 0 {
		lost.u32(a.BattleStructPtr, 0)
	}
	return []ram{stale, r, zeroed, lost}
}

// The Safari Zone, and FRLG's catching lesson: nobody of the player's on the field. Only the
// opponent is waited for; the player's data left from the last battle are not theirs.
func TestNobodyOnTheField(t *testing.T) {
	for _, p := range Profiles {
		for flags, nobody := range map[uint32]bool{0x84: true, 0x204: p.ID == "frlgplus", 4: false} {
			rom, err := newROM(p, fakeROM(p), 1)
			if err != nil {
				t.Fatal(err)
			}
			l := NewLive(rom)
			got := ""
			for _, r := range alone(rand.New(rand.NewSource(5)), p, flags) {
				_, _, live, err := l.Refresh(r, false)
				if err != nil {
					t.Fatal(err)
				}
				got += fmt.Sprint(live.Battle.Pending)
				for _, x := range live.Battle.Active {
					got += " " + x.Side
				}
				if s := live.Battle.Safari; s != nil {
					got += " safari"
					if s.Balls != nil {
						got += fmt.Sprint(" ", *s.Balls, *s.Angry, *s.Eating, *s.Flee, *s.Catch)
					}
				}
				got += "; "
			}
			want := "true player; false player opponent; true opponent; false player opponent; "
			if nobody {
				safari, lost := "", ""
				if flags == 0x84 {
					safari, lost = " safari", " safari"
					if p.ID == "frlgplus" {
						safari += " 29 6 0 5 18"
					}
				}
				want = "true; false opponent" + safari + "; false opponent" + safari + "; false opponent" + lost + "; "
			}
			if got != want {
				t.Errorf("%s, flags %#x: %s", p.ID, flags, got)
			}
		}
	}
}

// fakeROM: random bytes, with what the game's tables need to make sense.
func fakeROM(p *Profile) []byte {
	rd := rand.New(rand.NewSource(4))
	b := make([]byte, romSize)
	rd.Read(b)
	at := func(a uint32) []byte { return b[a-romBase:] }
	text := func(a uint32, s string) {
		for i := range s {
			c := byte(0xAC) // ?
			if s[i] >= 'A' {
				c = s[i] - 'A' + 0xBB
			}
			at(a)[i] = c
		}
		at(a)[len(s)] = 0xFF
	}
	copy(at(CodeAddr), p.GameCode[4:])
	a := &p.Addr
	for sp := uint32(0); sp < maxSpecies; sp++ {
		at(a.BaseStats + sp*28)[19] %= 6
		for _, table := range []uint32{a.LevelUpLearnsets, a.MonIcons} {
			le.PutUint32(at(table+sp*4), romBase+2*uint32(rd.Intn(romSize/2-2000)))
		}
		at(a.MonIconPalIdx + sp)[0] %= 3
		if p.TMHMFormat == "list" {
			le.PutUint32(at(a.TMHMLearnsets+sp*4), a.MachineMoves+200+sp)
		}
		if sp%2 == 0 {
			for k := uint32(0); k < 5; k++ { // (random targets: mostly not species)
				le.PutUint16(at(a.Evolutions+(sp*5+k)*8+4), uint16(rd.Intn(600)))
			}
		}
		if sp > 0 && sp <= dexSpecies {
			le.PutUint16(at(a.NationalDex+(sp-1)*2), uint16(rd.Intn(450)))
		}
	}
	for i := range uint32(500) {
		at(a.MachineMoves + 200)[i] = byte(rd.Intn(60))
	}
	for i := uint32(0); i < 3; i++ {
		le.PutUint32(at(a.MonIconPals+i*8), a.HeldItemPal+i)
	}
	for i := uint32(0); i < 120; i++ {
		le.PutUint16(at(a.Items+i*44+14), uint16(i))
	}
	text(a.Items+50*44, "????????")
	le.PutUint16(at(a.Items+50*44+14), 0)
	for i := uint32(0); i < 300; i++ {
		v := 20000 + int(i/7)
		if i%7 != 0 {
			v = rd.Intn(355)
		}
		le.PutUint16(at(a.EggMoves+2*i), uint16(v))
	}
	le.PutUint16(at(a.EggMoves+600), 0xFFFF)
	at(a.TypeEffectiveness + 3*20)[0] = 0xFE
	at(a.TypeEffectiveness + 3*90)[0] = 0xFF
	for g := uint32(0); g < 6; g++ {
		for lv := uint32(0); lv <= 100; lv++ {
			le.PutUint32(at(a.ExpTables+(g*101+lv)*4), lv*lv*lv*(5+g)/6)
		}
	}
	for id := uint32(0); id < abilities; id++ {
		le.PutUint32(at(a.AbilityDescs+4*id), romBase+uint32(rd.Intn(romSize-100)))
	}
	for id := uint32(0); id < uint32(p.LocationCount); id += 2 {
		le.PutUint32(at(a.MapNames+id*p.MapNameStride+p.MapNameOffset), romBase+uint32(rd.Intn(romSize-100)))
	}
	for i, class := range p.RivalClasses {
		at(a.Trainers + 40*uint32([]int{326, 414, 438}[i]))[1] = byte(class)
	}
	for _, f := range p.Fingerprint {
		text(f.Addr, f.Text)
	}
	return b
}

// firstDiff tells where two JSON values differ.
func firstDiff(path string, a, b any) string {
	if reflect.DeepEqual(a, b) {
		return ""
	}
	switch x := a.(type) {
	case map[string]any:
		if y, ok := b.(map[string]any); ok {
			for k := range y {
				if _, ok := x[k]; !ok {
					return fmt.Sprintf("%s.%s: missing in Go", path, k)
				}
			}
			for k, v := range x {
				if w, ok := y[k]; !ok {
					return fmt.Sprintf("%s.%s: missing in Lua", path, k)
				} else if d := firstDiff(path+"."+k, v, w); d != "" {
					return d
				}
			}
		}
	case []any:
		if y, ok := b.([]any); ok && len(x) == len(y) {
			for i := range x {
				if d := firstDiff(fmt.Sprintf("%s[%d]", path, i), x[i], y[i]); d != "" {
					return d
				}
			}
		}
	}
	short := func(v any) string { s, _ := json.Marshal(v); return string(s[:min(len(s), 300)]) }
	return fmt.Sprintf("%s: Go %s, Lua %s", path, short(a), short(b))
}

func generic(t *testing.T, v any) (out any) {
	b, ok := v.([]byte)
	if !ok {
		var err error
		if b, err = json.Marshal(v); err != nil {
			t.Fatal(err)
		}
	}
	if err := json.Unmarshal(b, &out); err != nil {
		t.Fatal(err)
	}
	return out
}

func compare(t *testing.T, romPath string, rom []byte, p *Profile, rams []ram) {
	exe, err := exec.LookPath("lua")
	if err != nil {
		t.Skip("no lua (use `mise run test`)")
	}
	dir, crc := t.TempDir(), crc32.ChecksumIEEE(rom)
	if romPath == "" {
		romPath = filepath.Join(dir, "rom.gba")
		os.WriteFile(romPath, rom, 0o600)
	}
	out := filepath.Join(dir, "out.json")
	args := []string{"tools/reference.lua", romPath, fmt.Sprintf("%08x", crc), out}
	for i, r := range rams {
		f := filepath.Join(dir, fmt.Sprintf("%03d.ram", i))
		if err := os.WriteFile(f, r, 0o600); err != nil {
			t.Fatal(err)
		}
		args = append(args, f)
	}
	cmd := exec.Command(exe, args...)
	cmd.Dir = lua
	if msg, err := cmd.CombinedOutput(); err != nil {
		t.Fatalf("%v: %s", err, msg)
	}
	b, err := os.ReadFile(out)
	if err != nil {
		t.Fatal(err)
	}
	var want struct {
		Catalog any
		Icons   map[string]any
		Moments []struct {
			Snapshot map[string]any
			Boxes    []any
		}
	}
	if err := json.Unmarshal(b, &want); err != nil {
		t.Fatal(err)
	}
	r, err := newROM(p, rom, crc)
	if err != nil {
		t.Fatal(err)
	}
	l := NewLive(r)
	l.maxBroken = 2 // (the Lua backend reads less often)
	if d := firstDiff("catalog", generic(t, l.Catalog()), want.Catalog); d != "" {
		t.Error(d)
	}
	for name, icon := range want.Icons {
		if d := firstDiff("icon "+name, generic(t, l.Icon(name)), icon); d != "" {
			t.Error(d)
		}
	}
	seen := map[string]int{}
	for i, w := range want.Moments {
		state, message, live, err := l.Refresh(rams[i], true)
		if err != nil {
			t.Fatal(err)
		}
		snap := contract.Snapshot{Type: "snapshot", V: contract.Version, Status: contract.Status{State: state}, Game: l.Info(), Live: live}
		if message != "" {
			snap.Status.Message = &message
		}
		if state == "replay" {
			snap.Game = contract.Game{Code: p.GameCode}
		}
		got := generic(t, snap).(map[string]any)
		for _, k := range []string{"backend", "seq", "time"} {
			delete(got, k)
			delete(w.Snapshot, k)
		}
		if d := firstDiff(fmt.Sprintf("moment %d", i), got, w.Snapshot); d != "" {
			t.Error(d)
		}
		seen[state]++
		if live != nil {
			seen["party"] += len(live.Party)
			seen["daycare"] += len(live.Daycare)
			if live.Battle != nil {
				seen["battle "+live.Battle.Kind]++
				seen["active"] += len(live.Battle.Active)
			}
		}
		for n, x := range w.Boxes {
			if l.save == nil { // (this one gives no boxes without a save)
				break
			}
			if d := firstDiff(fmt.Sprintf("moment %d box %d", i, n), generic(t, l.Box(n)), x); d != "" {
				t.Error(d)
			}
			seen["boxes"]++
		}
	}
	t.Log(p.ID, len(want.Moments), "moments:", seen)
}

func TestParity(t *testing.T) {
	for _, p := range Profiles {
		t.Run(p.ID, func(t *testing.T) {
			t.Parallel()
			compare(t, "", fakeROM(p), p, moments(p))
		})
	}
}

func TestParityRealROM(t *testing.T) {
	paths := filepath.SplitList(os.Getenv("LIVELEVELS_GBA"))
	if len(paths) == 0 {
		t.Skip("LIVELEVELS_GBA not set")
	}
	for _, path := range paths {
		t.Run(filepath.Base(path), func(t *testing.T) {
			t.Parallel()
			rom, err := os.ReadFile(path)
			if err != nil {
				t.Fatal(err)
			}
			p, code, _ := Detect(cartridge(rom))
			if p == nil {
				t.Fatal("not a supported game: ", code)
			}
			rams := moments(p)
			files, _ := filepath.Glob(filepath.Join(os.Getenv("LIVELEVELS_GBA_RAM"), p.ID+"-*.ram"))
			for _, f := range files {
				b, err := os.ReadFile(f)
				if err != nil || len(b) != 0x48000 {
					t.Fatal(f, len(b), err)
				}
				rams = append(rams, b)
			}
			t.Log(len(files), "real memories")
			compare(t, path, rom, p, rams)
		})
	}
}

// cartridge answers reads of the ROM only.
type cartridge []byte

func (c cartridge) Read(ranges ...retroarch.Range) (out [][]byte, err error) {
	for _, r := range ranges {
		if r.Addr < romBase || int(r.Addr)-romBase+r.Len > len(c) {
			return nil, retroarch.ErrRefused
		}
		out = append(out, c[r.Addr-romBase:][:r.Len])
	}
	return out, nil
}
