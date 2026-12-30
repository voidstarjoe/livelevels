package gen5

import (
	"bytes"
	"encoding/json"
	"fmt"
	"hash/crc32"
	"strconv"
	"strings"

	"livelevels/retroarch/internal/contract"
	"livelevels/retroarch/internal/nds"
)

// CatalogData is the catalog's data version: raise it whenever what the catalog holds or
// how it is read changes, so an app that kept an older one fetches it again. (Not below
// the mGBA backend's: the app compares it with one number for every backend.)
const CatalogData = 3

const speciesCount = 649

// icons: a palette file, six files for the animation, then two images per icon (male or
// only, female). After the species: the egg, Manaphy's egg, the forms.
const (
	iconFirst = 7
	iconEgg   = speciesCount + 1
	iconForms = speciesCount + 3
)

// Data is everything read from the ROM, once.
type Data struct {
	RomID   string
	Catalog []byte // JSON

	species  map[int]contract.Species
	moves    map[int]contract.MoveInfo
	growth   [][]int // total EXP per level, [growth rate][level]
	personal [][]byte
	icons    [][]byte
	iconPal  []byte
	mark     *contract.Icon // over the icon of a Pokemon that holds an item
	classes  []string
	trainers []string
	trdata   [][]byte
}

// The types' numbers in the contract are the same for every game: Gen 3's, where 9 is the
// unused "???". Gen 5 has no such type: from Fire on, its numbers are one lower.
func typeID(t byte) int {
	if t >= 9 {
		return int(t) + 1
	}
	return int(t)
}

// Load reads the ROM's tables. Archives and text files are Pokemon Black/White's (US); the
// tables inside the program are looked for by their contents.
func Load(rom *nds.ROM) (d *Data, err error) {
	defer func() {
		if r := recover(); r != nil {
			d, err = nil, fmt.Errorf("reading the ROM's tables: %v", r)
		}
	}()
	narc := func(path string) [][]byte {
		f, err := rom.Narc(path)
		if err != nil {
			panic(err)
		}
		for i := range f { // (copies: a slice of the ROM would keep all of it in memory)
			f[i] = bytes.Clone(f[i])
		}
		return f
	}
	texts := narc("a/0/0/2")
	text := func(n int) []string {
		t, err := nds.Text(texts[n])
		if err != nil {
			panic(err)
		}
		return t
	}
	arm9, err := rom.ARM9()
	if err != nil {
		return nil, err
	}
	find := func(code []byte, what string, pattern []byte) int {
		i := bytes.Index(code, pattern)
		if i < 0 || bytes.Contains(code[i+1:], pattern) {
			panic(what + " not found")
		}
		return i
	}

	d = &Data{RomID: fmt.Sprintf("%08x", crc32.ChecksumIEEE(rom.Data)),
		species: map[int]contract.Species{}, moves: map[int]contract.MoveInfo{},
		personal: narc("a/0/1/6"), icons: narc("a/0/0/7"),
		trainers: text(190), classes: text(191), trdata: narc("a/0/9/2")}
	for _, g := range narc("a/0/1/7") {
		row := make([]int, 101)
		for l := range row {
			row[l] = int(le.Uint32(g[4*l:]))
		}
		d.growth = append(d.growth, row)
	}
	// icon palettes: a byte per icon (low half male, high half female); from "?" to Blastoise
	at := find(arm9, "icon palettes", []byte{0, 0x11, 0x11, 0x11, 0, 0, 0, 0, 0x22, 0x22, 0x11, 0x11, 0})
	menu := narc("a/0/8/3") // the menus' common graphics; 65: a capsule (item), three empty tiles, a letter (mail)
	d.mark = drawing(menu[65][0x30:], menu[66][0x28:], 8)
	d.iconPal = bytes.Clone(arm9[at : at+(len(d.icons)-iconFirst)/2])

	cat := contract.Catalog{V: contract.Version, DataVersion: CatalogData, RomID: d.RomID, Species: d.species,
		Moves: d.moves, Abilities: map[int]contract.Ability{}, Items: map[int]string{}, Locations: map[int]string{},
		ExpMax: []int{}, TypeChart: [][3]float64{}, Tutors: tutors}
	for _, g := range d.growth[:6] {
		cat.ExpMax = append(cat.ExpMax, g[100])
	}

	types := text(199)
	cat.Types = append(append(append(cat.Types, types[:9]...), "???"), types[9:17]...)

	// the machines: 92 TMs, 6 HMs, 3 more TMs in the program (Hone Claws, Dragon Claw,
	// Psyshock first); a species' flags have the 95 TMs first
	var tm []int
	at = find(arm9, "machines", []byte{0xD4, 1, 0x51, 1, 0xD9, 1})
	for i := 0; i < 101; i++ {
		tm = append(tm, int(le.Uint16(arm9[at+2*i:])))
	}
	cat.Machines = append(append(append(cat.Machines, tm[:92]...), tm[98:]...), tm[92:98]...)

	names := text(203)
	for id, m := range narc("a/0/2/1") {
		if id == 0 || id >= len(names) {
			continue
		}
		acc := int(m[4])
		if acc > 100 { // never misses
			acc = 0
		}
		d.moves[id] = contract.MoveInfo{Name: names[id], Type: typeID(m[0]), Power: int(m[3]), Accuracy: acc, PP: int(m[5]),
			Category: [...]string{"status", "physical", "special"}[m[2]]}
	}
	for id, n := range text(54) {
		if id > 0 && n != "" && !strings.HasPrefix(n, "???") {
			cat.Items[id] = n
		}
	}
	abilities, about := text(182), text(183)
	for id := 1; id < len(abilities); id++ {
		cat.Abilities[id] = contract.Ability{Name: abilities[id], Description: about[id]}
	}
	// where a Pokemon was met: places, then link trades, events and egg givers
	for _, l := range []struct{ file, first int }{{89, 0}, {92, 30000}, {90, 40001}, {91, 60001}} {
		for i, n := range text(l.file) {
			if n != "" && !strings.HasPrefix(n, "－") {
				cat.Locations[l.first+i] = n
			}
		}
	}
	delete(cat.Locations, 3) // (a phrase around the player's name, not a place)

	cat.TypeChart = typeChart(rom)
	d.loadSpecies(text(70), text(244), narc("a/0/1/8"), narc("a/0/1/9"), narc("a/1/2/3"))
	d.Catalog, err = json.Marshal(cat)
	return d, err
}

// The 17x17 table of the battle program: attacker's row, 0 / 2 / 4 / 8 = x0, x0.5, x1, x2.
func typeChart(rom *nds.ROM) [][3]float64 {
	start := []byte{4, 4, 4, 4, 4, 2, 4, 0, 2, 4, 4, 4, 4, 4, 4, 4, 4, 8, 4, 2, 2, 4, 8, 2, 0, 8}
	code, err := rom.Overlay(93)
	i := -1
	if err == nil {
		i = bytes.Index(code, start)
	}
	if i < 0 {
		panic("type chart not found")
	}
	var out [][3]float64
	for a := 0; a < 17; a++ {
		for b := 0; b < 17; b++ {
			if v := code[i+17*a+b]; v != 4 {
				out = append(out, [3]float64{float64(typeID(byte(a))), float64(typeID(byte(b))), float64(v) / 4})
			}
		}
	}
	return out
}

func (d *Data) loadSpecies(names, formNames []string, learnsets, evolutions, eggMoves [][]byte) {
	extra := speciesCount + 2 // the names of the forms after the first, species after species
	for sp := 1; sp <= speciesCount; sp++ {
		s := d.oneSpecies(sp, names[sp], learnsets[sp], evolutions[sp])
		s.NationalDex = &sp
		if em := eggMoves[sp]; len(em) >= 2 {
			for i := 1; i <= int(le.Uint16(em)); i++ {
				s.EggMoves = append(s.EggMoves, int(le.Uint16(em[2*i:])))
			}
		}
		p := d.personal[sp]
		forms, own := int(p[0x20]), int(le.Uint16(p[0x1C:]))
		if forms > 1 {
			s.Forms = append(s.Forms, formNames[sp])
			s.Forms = append(s.Forms, formNames[extra:extra+forms-1]...)
			extra += forms - 1
			for f, n := range s.Forms { // (Unown's have no name of their own, Arceus' only the species')
				if n == "One form" || n == names[sp] {
					s.Forms[f] = ""
				}
			}
		}
		// forms with data of their own are entries of the catalog too
		for f := 1; f < forms && own != 0; f++ {
			id := own + f - 1
			x := d.oneSpecies(id, names[sp], learnsets[id], evolutions[id])
			x.NationalDex, x.BaseSpecies, x.Form, x.EggMoves = &sp, sp, s.Forms[f], s.EggMoves
			d.species[id] = x
		}
		d.species[sp] = s
	}
}

func (d *Data) oneSpecies(id int, name string, learnset, evolutions []byte) contract.Species {
	p := d.personal[id]
	ev := le.Uint16(p[0x0A:])
	y := func(i int) int { return int(ev >> (2 * i) & 3) }
	s := contract.Species{Name: name,
		BaseStats:  contract.Stats{HP: int(p[0]), Atk: int(p[1]), Def: int(p[2]), Spe: int(p[3]), SpA: int(p[4]), SpD: int(p[5])},
		Types:      []int{typeID(p[6])},
		EVYield:    contract.Stats{HP: y(0), Atk: y(1), Def: y(2), Spe: y(3), SpA: y(4), SpD: y(5)},
		GrowthRate: int(p[0x15]), GenderRatio: int(p[0x12]), EggCycles: int(p[0x13]),
		EggGroups:  []int{int(p[0x16]), int(p[0x17])},
		Abilities:  []int{int(p[0x18]), int(p[0x19]), int(p[0x1A])},
		Evolutions: []contract.Evolution{}, Learnset: [][2]int{}, EggMoves: []int{}, Machines: []int{}, Tutors: []int{}}
	if p[7] != p[6] {
		s.Types = append(s.Types, typeID(p[7]))
	}
	for i := 0; i+6 <= len(evolutions); i += 6 {
		if m := int(le.Uint16(evolutions[i:])); m != 0 {
			s.Evolutions = append(s.Evolutions, contract.Evolution{Method: m, Param: int(le.Uint16(evolutions[i+2:])), Target: int(le.Uint16(evolutions[i+4:]))})
		}
	}
	for i := 0; i+4 <= len(learnset); i += 4 {
		if mv := le.Uint16(learnset[i:]); mv != 0xFFFF {
			s.Learnset = append(s.Learnset, [2]int{int(le.Uint16(learnset[i+2:])), int(mv)})
		}
	}
	for i := 0; i < 101; i++ {
		if p[0x28+i/8]>>(i%8)&1 != 0 {
			s.Machines = append(s.Machines, i)
		}
	}
	for i := range tutors {
		if p[0x38]>>i&1 != 0 {
			s.Tutors = append(s.Tutors, i)
		}
	}
	return s
}

// tutors: the moves people teach, in the order of a species' flags: the three Pledges (Grass, Fire,
// Water), Frenzy Plant, Blast Burn, Hydro Cannon, Draco Meteor
var tutors = []int{520, 519, 518, 338, 307, 308, 434}

// FormIDs: the catalog's entry of a Pokemon (its form's, when it has data of its own) and
// its icon, a name for /icon/<name>: "585", "585-2" (form 2), "521-f" (a female that looks different).
func (d *Data) FormIDs(species, form int, female bool) (int, string) {
	icon := strconv.Itoa(species)
	if species < 1 || species > speciesCount {
		return species, icon
	}
	p := d.personal[species]
	if female && len(d.icons[iconFirst+2*species+1]) > 0 {
		icon += "-f"
	}
	if form == 0 || form >= int(p[0x20]) {
		return species, icon
	}
	icon = fmt.Sprintf("%d-%d", species, form)
	if own := int(le.Uint16(p[0x1C:])); own != 0 {
		return own + form - 1, icon
	}
	return species, icon
}

// expMax is a species' total EXP at Lv.100.
func (d *Data) expMax(species int) int {
	if s, ok := d.species[species]; ok && s.GrowthRate < len(d.growth) {
		return d.growth[s.GrowthRate][100]
	}
	return 0
}

// Exp: the level of a total, and the totals where that level starts and ends.
func (d *Data) Exp(species, total int) (int, contract.Exp) {
	e := contract.Exp{Total: total}
	s, ok := d.species[species]
	if !ok || s.GrowthRate >= len(d.growth) {
		return 0, e
	}
	g, level := d.growth[s.GrowthRate], 1
	for level < 100 && g[level+1] <= total {
		level++
	}
	e.LevelStart = &g[level]
	if level < 100 {
		e.NextLevel = &g[level+1]
	}
	return level, e
}

// MaxPP with 0-3 PP Ups: +20% of the base each.
func (d *Data) MaxPP(move, ups int) int {
	pp := d.moves[move].PP
	return pp + pp*ups/5
}

func (d *Data) Trainer(id int) *contract.Trainer {
	if id < 1 || id >= len(d.trdata) || id >= len(d.trainers) {
		return nil
	}
	c := int(d.trdata[id][1])
	return &contract.Trainer{ID: id, ClassID: c, ClassName: d.classes[c], Name: d.trainers[id]}
}

// drawing decodes a square drawing: 8x8 tiles of 4-bit pixels, row by row, and its 16 colors.
func drawing(tiles, colors []byte, size int) *contract.Icon {
	out := &contract.Icon{Width: size, Height: size}
	for c := 0; c < 16; c++ {
		v := le.Uint16(colors[2*c:])
		ch := func(s int) int { return int(v>>s&31) * 255 / 31 }
		out.Palette = append(out.Palette, fmt.Sprintf("#%02x%02x%02x", ch(0), ch(5), ch(10)))
	}
	px := make([]byte, size*size)
	for i := range px {
		x, y := i%size, i/size
		b := tiles[(y/8*(size/8)+x/8)*32+y%8*4+x%8/2]
		px[i] = "0123456789abcdef"[b>>(4*(x&1))&15]
	}
	out.Pixels = string(px)
	return out
}

// Icon draws a menu icon (its first frame): a catalog ID, "egg", a name from FormIDs, or "item"
// (the mark of a held item).
func (d *Data) Icon(name string) *contract.Icon {
	n, female := 0, false
	base, variant, _ := strings.Cut(name, "-")
	id, err := strconv.Atoi(base)
	form := func(sp, f int) int { return iconForms + int(le.Uint16(d.personal[sp][0x1E:])) + f - 1 }
	switch {
	case name == "item":
		return d.mark
	case name == "egg":
		n = iconEgg
	case err != nil || id < 0:
		return nil
	case id <= speciesCount:
		n = id
		if variant == "f" {
			female = true
		} else if variant != "" {
			f, err := strconv.Atoi(variant)
			if err != nil || id == 0 || f < 1 || f >= int(d.personal[id][0x20]) {
				return nil
			}
			if id != 493 { // (Arceus has one icon for all its forms)
				n = form(id, f)
			}
		}
	default: // the entry of a form
		s, ok := d.species[id]
		if !ok || variant != "" {
			return nil
		}
		n = form(s.BaseSpecies, id-int(le.Uint16(d.personal[s.BaseSpecies][0x1C:]))+1)
	}
	file := iconFirst + 2*n
	pal := d.iconPal[n] & 15
	if female {
		file, pal = file+1, d.iconPal[n]>>4
	}
	if file >= len(d.icons) || len(d.icons[file]) < 0x230 || pal > 2 {
		return nil
	}
	return drawing(d.icons[file][0x30:], d.icons[0][0x28+32*int(pal):], 32)
}
