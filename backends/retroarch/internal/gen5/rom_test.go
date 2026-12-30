package gen5

import (
	"bytes"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"livelevels/retroarch/internal/contract"
	"livelevels/retroarch/internal/nds"
	"livelevels/retroarch/internal/retroarch"
)

// These tests need the user's own files, never in git:
//
//	LIVELEVELS_NDS  Pokemon White (US), .nds
//	LIVELEVELS_RAM  a folder with 4 MB main memory dumps (*.bin) of it
var loaded *Data

func romData(t *testing.T) *Data {
	path := os.Getenv("LIVELEVELS_NDS")
	if path == "" {
		t.Skip("LIVELEVELS_NDS not set")
	}
	if loaded == nil {
		b, err := os.ReadFile(path)
		if err != nil {
			t.Fatal(err)
		}
		rom, err := nds.Open(b)
		if err != nil {
			t.Fatal(err)
		}
		if loaded, err = Load(rom); err != nil {
			t.Fatal(err)
		}
	}
	return loaded
}

func TestCatalog(t *testing.T) {
	d := romData(t)
	var c contract.Catalog
	if err := json.Unmarshal(d.Catalog, &c); err != nil {
		t.Fatal(err)
	}
	eq := func(what string, got, want any) {
		t.Helper()
		g, _ := json.Marshal(got)
		w, _ := json.Marshal(want)
		if string(g) != string(w) {
			t.Errorf("%s: %s, not %s", what, g, w)
		}
	}
	eq("species", len(c.Species), 649+18)
	tepig := c.Species[498]
	eq("Tepig", tepig.Name, "Tepig")
	eq("Tepig's stats", tepig.BaseStats, contract.Stats{HP: 65, Atk: 63, Def: 45, Spe: 45, SpA: 45, SpD: 45})
	eq("Tepig's type", c.Types[tepig.Types[0]], "Fire")
	eq("Tepig's abilities", []string{c.Abilities[tepig.Abilities[0]].Name, c.Abilities[tepig.Abilities[2]].Name}, []string{"Blaze", "Thick Fat"})
	eq("Tepig evolves", tepig.Evolutions, []contract.Evolution{{Method: 4, Param: 17, Target: 499}})
	eq("Tepig's egg moves", c.Moves[tepig.EggMoves[0]].Name, "Covet")
	eq("Lillipup's yield", c.Species[506].EVYield, contract.Stats{Atk: 1})
	eq("Eevee's evolutions", len(c.Species[133].Evolutions), 7)
	eq("Nidoran", []string{c.Species[29].Name, c.Species[32].Name}, []string{"Nidoran♀", "Nidoran♂"})
	eq("Heat Rotom", []any{c.Species[657].Name, c.Species[657].Form, c.Species[657].BaseSpecies, c.Types[c.Species[657].Types[1]]},
		[]any{"Rotom", "Heat Rotom", 479, "Fire"})
	eq("Deerling's forms", c.Species[585].Forms, []string{"Spring Form", "Summer Form", "Autumn Form", "Winter Form"})
	eq("Meloetta's forms", c.Species[648].Forms, []string{"Aria Forme", "Pirouette Forme"})
	eq("forms without a name", []string{c.Species[201].Forms[3], c.Species[493].Forms[5], c.Species[479].Forms[0]}, []string{"", "", ""})
	eq("Ember", c.Moves[52], contract.MoveInfo{Name: "Ember", Type: 10, Category: "special", Power: 40, Accuracy: 100, PP: 25})
	eq("Tail Whip", c.Moves[39].Category, "status")
	eq("Fire Punch", c.Moves[7].Category, "physical")
	eq("Swift never misses", c.Moves[129].Accuracy, 0)
	eq("machines", []string{c.Moves[c.Machines[0]].Name, c.Moves[c.Machines[94]].Name, c.Moves[c.Machines[95]].Name, c.Moves[c.Machines[100]].Name},
		[]string{"Hone Claws", "Snarl", "Cut", "Dive"})
	can := func(sp int, move string) bool {
		for _, i := range c.Species[sp].Machines {
			if c.Moves[c.Machines[i]].Name == move {
				return true
			}
		}
		return false
	}
	eq("who learns what", []bool{can(18, "Fly"), can(7, "Surf"), can(498, "Wild Charge"), can(498, "Fly"), can(68, "Rock Smash")}, []bool{true, true, true, false, true})
	taught := func(sp int) (out []string) {
		for _, i := range c.Species[sp].Tutors {
			out = append(out, c.Moves[c.Tutors[i]].Name)
		}
		return out
	}
	eq("tutors", [][]string{taught(497), taught(6), taught(445), taught(506)},
		[][]string{{"Grass Pledge", "Frenzy Plant"}, {"Fire Pledge", "Blast Burn"}, {"Draco Meteor"}, nil})
	eq("places", []string{c.Locations[4], c.Locations[16], c.Locations[30001], c.Locations[60002]}, []string{"Nuvema Town", "Route 3", "Link Trade", "Day-Care Couple"})
	eq("items", []string{c.Items[4], c.Items[17], c.Items[576]}, []string{"Poké Ball", "Potion", "Dream Ball"})
	eq("EXP", c.ExpMax, []int{1000000, 600000, 1640000, 1059860, 800000, 1250000})
	chart := map[string]float64{}
	for _, e := range c.TypeChart {
		chart[c.Types[int(e[0])]+">"+c.Types[int(e[1])]] = e[2]
	}
	for k, v := range map[string]float64{"Water>Fire": 2, "Fire>Water": .5, "Ghost>Normal": 0, "Ghost>Steel": .5, "Dark>Steel": .5, "Electric>Ground": 0, "Dragon>Dragon": 2, "Fire>Normal": 0} {
		if got := chart[k]; got != v {
			t.Errorf("%s: %v, not %v", k, got, v)
		}
	}
	eq("trainer", d.Trainer(1), contract.Trainer{ID: 1, ClassID: 2, ClassName: "Youngster", Name: "Jimmy"})
}

func TestIcons(t *testing.T) {
	d := romData(t)
	drawn := func(name string) string {
		i := d.Icon(name)
		if i == nil {
			t.Errorf("no icon %q", name)
			return ""
		}
		if len(i.Palette) != 16 || len(i.Pixels) != 1024 || strings.Count(i.Pixels, "0") > 1000 {
			t.Errorf("icon %q is not a drawing", name)
		}
		return i.Pixels
	}
	if i := d.Icon("item"); i == nil || i.Width != 8 || i.Height != 8 || i.Pixels[:24] != "001111000152251001522510" {
		t.Errorf("held item's mark: %+v", i)
	}
	seen := map[string]string{}
	for _, n := range []string{"0", "1", "498", "521", "521-f", "egg", "585", "585-1", "585-2", "585-3", "201", "201-27", "657", "667", "648", "487", "656"} {
		px := drawn(n)
		if o, dup := seen[px]; dup {
			t.Errorf("icons %s and %s are the same", n, o)
		}
		seen[px] = n
	}
	if drawn("479-1") != drawn("657") {
		t.Error("Heat Rotom's two names")
	}
	drawn("493-16")
	for id := range d.species {
		if d.Icon(itoa(id)) == nil {
			t.Errorf("species %d has no icon", id)
		}
	}
	for _, n := range []string{"", "x", "-1", "9999", "498-1", "585-4", "657-1", "1-f"} {
		if d.Icon(n) != nil {
			t.Errorf("icon %q exists", n)
		}
	}
}

func itoa(i int) string { b, _ := json.Marshal(i); return string(b) }

// a memory dump as the running game
type dump []byte

func (m dump) Read(rs ...retroarch.Range) (out [][]byte, err error) {
	for _, r := range rs {
		out = append(out, m[r.Addr-0x02000000:][:r.Len])
	}
	return
}

// What every dump must satisfy: every checksum passes, and the stats the game stored are
// what the formula gives from base stats, IVs, EVs, level and nature.
func TestDumps(t *testing.T) {
	d := romData(t)
	files, _ := filepath.Glob(filepath.Join(os.Getenv("LIVELEVELS_RAM"), "*.bin"))
	if os.Getenv("LIVELEVELS_RAM") == "" || len(files) == 0 {
		t.Skip("LIVELEVELS_RAM not set")
	}
	for _, f := range files {
		b, err := os.ReadFile(f)
		if err != nil {
			t.Fatal(err)
		}
		l := NewLive(ProfileFor("IRAO"), d)
		if _, err = l.Update(dump(b)); err != nil {
			t.Fatal(err)
		}
		for i := 0; i < boxCount/2; i++ {
			if _, err := l.UpdateBoxes(dump(b), 2); err != nil {
				t.Fatal(err)
			}
		}
		live, err := l.Update(dump(b))
		if err != nil || live.Save == nil || len(live.Party) == 0 || live.Boxes == nil || len(live.Boxes.Hashes) != 24 {
			t.Fatalf("%s: %+v %v", f, live, err)
		}
		inPC := 0
		for i := 0; i < boxCount; i++ {
			var box contract.Box
			if err := json.Unmarshal(l.Box(i), &box); err != nil {
				t.Fatal(err)
			}
			if !strings.HasPrefix(box.Name, "BOX ") {
				t.Errorf("%s: box name %q", f, box.Name)
			}
			inPC += len(box.Mons)
			if strings.Contains(string(l.Box(i)), "invalid") {
				t.Errorf("%s: box %d", f, i)
			}
		}
		t.Logf("%s: party %d, PC %d, battle %v", filepath.Base(f), len(live.Party), inPC, live.Battle != nil)
		for _, x := range append(live.Party, live.Opponent.Party...) {
			m, ok := x.(contract.Mon)
			if !ok {
				t.Errorf("%s: %+v", f, x)
				continue
			}
			s := d.species[m.SpeciesID].BaseStats
			up, down := m.NatureID/5, m.NatureID%5
			calc := func(i, base, iv, ev int) int {
				v := (2*base+iv+ev/4)*m.Level/100 + 5
				if up != down && i == up {
					v = v * 110 / 100
				} else if up != down && i == down {
					v = v * 90 / 100
				}
				return v
			}
			want := contract.Stats{HP: (2*s.HP+m.IVs.HP+m.EVs.HP/4)*m.Level/100 + m.Level + 10,
				Atk: calc(0, s.Atk, m.IVs.Atk, m.EVs.Atk), Def: calc(1, s.Def, m.IVs.Def, m.EVs.Def), Spe: calc(2, s.Spe, m.IVs.Spe, m.EVs.Spe),
				SpA: calc(3, s.SpA, m.IVs.SpA, m.EVs.SpA), SpD: calc(4, s.SpD, m.IVs.SpD, m.EVs.SpD)}
			if m.Stats != want {
				t.Errorf("%s: %s: stats %+v, computed %+v", f, m.Nickname, m.Stats, want)
			}
			if lv, _ := d.Exp(m.SpeciesID, m.Exp.Total); lv != m.Level {
				t.Errorf("%s: %s: level %d, by its EXP %d", f, m.Nickname, m.Level, lv)
			}
			if a := d.species[m.SpeciesID].Abilities[m.AbilitySlot]; a != m.AbilityID && a != 0 {
				t.Errorf("%s: %s: ability %d in slot %d, not %d", f, m.Nickname, a, m.AbilitySlot, m.AbilityID)
			}
		}
		if live.Battle != nil {
			b, _ := json.MarshalIndent(live.Battle, "", " ")
			t.Logf("%s", b)
		}
	}
}

// In a battle the game reorders the parties it copied (the Pokemon and the pointers to them), and
// decrypts them in place: every Pokemon keeps its slot, its HP and its data. (trainer2.bin: three
// Pokemon against a trainer's two.)
func TestReorderedBattle(t *testing.T) {
	d := romData(t)
	b, err := os.ReadFile(filepath.Join(os.Getenv("LIVELEVELS_RAM"), "trainer2.bin"))
	if err != nil {
		t.Skip("no trainer2.bin in LIVELEVELS_RAM")
	}
	pr := ProfileFor("IRAO")
	at := func(a uint32) []byte { return b[a-0x02000000:] }
	l := NewLive(pr, d)
	before, err := l.Update(dump(b))
	if err != nil || before.Battle == nil || before.Battle.Trainer == nil || before.Battle.Trainer.Name != "Cheren" {
		t.Fatalf("%+v %v", before, err)
	}
	for side, last := range []int{2, 1} { // the first and the last swap places
		list := le.Uint32(at(pr.BattleParties + uint32(4*side))[:4]) + 8
		x, y := at(list)[:PartyMonSize], at(list + uint32(last*PartyMonSize))[:PartyMonSize]
		tmp := bytes.Clone(x)
		copy(x, y)
		copy(y, tmp)
		table := at(pr.Battle + uint32(side*0x1C))
		p, q := at(le.Uint32(table)), at(le.Uint32(table[4*last:]))
		v, w := le.Uint32(p), le.Uint32(q)
		le.PutUint32(p, w)
		le.PutUint32(q, v)
	}
	same := func(what string) {
		t.Helper()
		after, err := l.Update(dump(b))
		if err != nil {
			t.Fatal(err)
		}
		x, _ := json.Marshal(before)
		y, _ := json.Marshal(after)
		if !bytes.Equal(x, y) {
			t.Errorf("%s:\n%s\n%s", what, x, y)
		}
	}
	same("reordered")
	at(le.Uint32(at(pr.BattleParties + 4)[:4]) + 8)[0x20] ^= 1
	same("an opponent's Pokemon caught halfway")

	// EVs gained during the battle: they are in its copy of the party only
	raw := at(le.Uint32(at(pr.BattleParties)[:4]) + 8)[:PartyMonSize] // (the third, reordered)
	mon, ok := Decode(raw)
	if !ok {
		t.Fatal("copy of the party")
	}
	mon[0x1B] += 2 // Spe
	copy(raw, encode(mon))
	ev, err := l.Update(dump(b))
	if err != nil {
		t.Fatal(err)
	}
	was, now := before.Party[2].(contract.Mon), ev.Party[2].(contract.Mon)
	was.EVs.Spe += 2
	if now.EVs != was.EVs || ev.Party[0].(contract.Mon).EVs != before.Party[0].(contract.Mon).EVs {
		t.Errorf("EVs: %+v, not %+v", now.EVs, was.EVs)
	}

	// a level up during the battle: Lillipup, the third
	m := at(le.Uint32(at(pr.Battle)[8:]))
	_, exp := d.Exp(506, int(le.Uint32(m[battleExp:])))
	le.PutUint32(m[battleExp:], uint32(*exp.NextLevel))
	m[battleLevel]++
	le.PutUint16(m[battleStats:], 19)
	up, err := l.Update(dump(b))
	if err != nil {
		t.Fatal(err)
	}
	if x := up.Party[2].(contract.Mon); x.Level != 10 || x.Exp.Total != *exp.NextLevel || *x.Exp.LevelStart != *exp.NextLevel || x.Stats.Atk != 19 {
		t.Errorf("level up: %+v %+v", x, x.PartyData)
	}
}

// A paralysis in a battle: only the battle's own data has it. (status-par.bin: Pansage paralyzed by
// Panpour's Lick.)
func TestBattleStatus(t *testing.T) {
	d := romData(t)
	b, err := os.ReadFile(filepath.Join(os.Getenv("LIVELEVELS_RAM"), "status-par.bin"))
	if err != nil {
		t.Skip("no status-par.bin in LIVELEVELS_RAM")
	}
	pr := ProfileFor("IRAO")
	read := func() (field, party, foe *string) {
		t.Helper()
		live, err := NewLive(pr, d).Update(dump(b))
		if err != nil || live.Battle == nil || len(live.Battle.Active) != 2 {
			t.Fatalf("%+v %v", live, err)
		}
		return live.Battle.Active[0].Status, live.Party[0].(contract.Mon).Status, live.Battle.Active[1].Status
	}
	field, party, foe := read()
	if field == nil || *field != "par" || party == nil || *party != "par" || foe != nil {
		t.Errorf("paralyzed: field %v, party %v, opponent %v", field, party, foe)
	}
	ptr := le.Uint32(b[pr.Battle-0x02000000:])
	le.PutUint32(b[ptr-0x02000000+battleConds:], 0)
	if field, party, _ = read(); field != nil || party != nil {
		t.Errorf("cured: field %v, party %v", field, party)
	}
}

// Beside an ally against two trainers: four teams, one Pokemon each on the field. (multi1.bin: with
// Cheren against two of Team Plasma, a Patrat each.)
func TestAlly(t *testing.T) {
	d := romData(t)
	b, err := os.ReadFile(filepath.Join(os.Getenv("LIVELEVELS_RAM"), "multi1.bin"))
	if err != nil {
		t.Skip("no multi1.bin in LIVELEVELS_RAM")
	}
	live, err := NewLive(ProfileFor("IRAO"), d).Update(dump(b))
	if err != nil || live.Battle == nil || live.Battle.Ally == nil || live.Battle.Second == nil {
		t.Fatalf("%+v %v", live, err)
	}
	list := func(party []any, active []contract.Active) string {
		s := ""
		for _, x := range party {
			m := x.(contract.Mon)
			s += fmt.Sprintf("%d:%d Lv%d %d/%d, ", m.Slot, m.SpeciesID, m.Level, m.HP.Current, m.HP.Max)
		}
		for _, a := range active {
			s += fmt.Sprintf("%s %d at %d, ", a.Side, a.Slot, a.Position)
		}
		return s
	}
	bt := live.Battle
	for _, x := range []struct{ got, want string }{
		{list(live.Opponent.Party, bt.Active), "1:504 Lv12 32/32, 2:504 Lv12 32/32, player 1 at 0, opponent 1 at 1, opponent 2 at 3, "},
		{list(bt.Ally.Party, bt.Ally.Active), "1:501 Lv14 40/40, 2:509 Lv12 32/32, player 1 at 2, "},
		{fmt.Sprint(bt.Kind, bt.Double, bt.Pending, *bt.Trainer, *bt.Second.Trainer, bt.Second.FirstSlot, *bt.Ally.Trainer),
			"trainertrue false {62 39 Team Plasma Grunt} {63 39 Team Plasma Grunt} 2 {57 37 PKMN Trainer Cheren}"},
	} {
		if x.got != x.want {
			t.Errorf("%s\nnot %s", x.got, x.want)
		}
	}
}

// The Day Care on Route 3. (daycare1.bin: a Purrloin just left there, the second place free.)
func TestDaycare(t *testing.T) {
	d := romData(t)
	b, err := os.ReadFile(filepath.Join(os.Getenv("LIVELEVELS_RAM"), "daycare1.bin"))
	if err != nil {
		t.Skip("no daycare1.bin in LIVELEVELS_RAM")
	}
	pr := ProfileFor("IRAO")
	l := NewLive(pr, d)
	read := func() []any {
		t.Helper()
		live, err := l.Update(dump(b))
		if err != nil {
			t.Fatal(err)
		}
		return live.Daycare
	}
	dc := read()
	if len(dc) != 1 || len(dc[0].(contract.Daycare).Mons) != 1 {
		t.Fatalf("%+v", dc)
	}
	m := dc[0].(contract.Daycare).Mons[0].(contract.DaycareMon)
	if m.SpeciesID != 509 || m.Slot != 1 || m.Steps != 0 || m.Level != m.LevelLeft || m.PartyData != nil {
		t.Errorf("%+v", m)
	}
	at := b[pr.Save-0x02000000+saveDaycare:]
	le.PutUint32(at[4+PartyMonSize:], uint32(*m.Exp.NextLevel-m.Exp.Total)) // enough for a level
	up := read()[0].(contract.Daycare).Mons[0].(contract.DaycareMon)
	if up.Level != m.LevelLeft+1 || up.LevelLeft != m.LevelLeft || up.Exp.Total != *m.Exp.NextLevel {
		t.Errorf("a level gained: %+v", up)
	}
	at[20] ^= 1
	if len(read()) != 1 {
		t.Error("caught halfway: not kept")
	}
	at[20] ^= 1
	le.PutUint32(at, 0)
	if dc := read(); dc == nil || len(dc) != 0 {
		t.Errorf("taken back: %+v", dc)
	}
}
