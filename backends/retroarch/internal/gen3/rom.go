package gen3

import (
	"encoding/json"
	"fmt"
	"hash/crc32"
	"slices"
	"strconv"
	"strings"

	"livelevels/retroarch/internal/contract"
)

// CatalogData is the catalog's data version, the mGBA backend's (dto.lua CATALOG_DATA): the two
// give the same catalog, so an app that kept one doesn't fetch the other.
const CatalogData = 3

const (
	romBase    = 0x08000000
	romSize    = 16 << 20
	romBlock   = 0x4000
	romAtOnce  = 8 // blocks in a request: more could overflow the receiving buffer
	maxSpecies = 440
	dexSpecies = 411 // the last species; after it, the egg's icon
	iconEgg    = 412
	abilities  = 78
)

var typeNames = []string{"Normal", "Fighting", "Flying", "Poison", "Ground", "Rock", "Bug", "Ghost",
	"Steel", "???", "Fire", "Water", "Grass", "Electric", "Psychic", "Ice", "Dragon", "Dark"}

// ROM is the whole cartridge, read from the running game: no file to look for or unpack.
type ROM struct {
	p       *Profile
	b       []byte
	id      string
	catalog []byte // JSON
}

// ReadROM takes a second or two. crc is RetroArch's CRC32 of the game's file, the ROM's
// identity: the copy in memory can differ by a few bytes (the core writes the clock's pins
// there). 0: unknown.
func ReadROM(mem Memory, p *Profile, crc uint32) (*ROM, error) {
	b := make([]byte, 0, romSize)
	for len(b) < romSize {
		var ranges []rng
		for i := 0; i < romAtOnce; i++ {
			ranges = append(ranges, rng{Addr: romBase + uint32(len(b)+i*romBlock), Len: romBlock})
		}
		got, err := mem.Read(ranges...)
		for try := 0; err != nil && try < 3; try++ {
			got, err = mem.Read(ranges...)
		}
		if err != nil {
			return nil, err
		}
		for _, x := range got {
			b = append(b, x...)
		}
	}
	if crc == 0 {
		crc = crc32.ChecksumIEEE(b)
	}
	return newROM(p, b, crc)
}

func newROM(p *Profile, b []byte, crc uint32) (*ROM, error) {
	r := &ROM{p: p, b: b, id: fmt.Sprintf("%08x", crc)}
	var err error
	r.catalog, err = json.Marshal(r.makeCatalog())
	return r, err
}

// at returns n bytes from an address (zeros outside the ROM).
func (r *ROM) at(addr uint32, n int) []byte {
	if o := int(addr) - romBase; o >= 0 && o+n <= len(r.b) {
		return r.b[o : o+n]
	}
	return make([]byte, n)
}
func (r *ROM) u8(addr uint32) int          { return int(r.at(addr, 1)[0]) }
func (r *ROM) u16(addr uint32) int         { return int(le.Uint16(r.at(addr, 2))) }
func (r *ROM) u32(addr uint32) uint32      { return le.Uint32(r.at(addr, 4)) }
func (r *ROM) text(a uint32, n int) string { return Text(r.at(a, n)) }

// ptr reads a pointer to the ROM; false when it isn't one.
func (r *ROM) ptr(addr uint32) (uint32, bool) {
	p := r.u32(addr)
	return p, p >= romBase && p < 0x0A000000
}

func valid(sp int) bool { return sp > 0 && sp < maxSpecies }

// base: a species' 28 bytes
func (r *ROM) base(sp int) []byte    { return r.at(r.p.Addr.BaseStats+uint32(sp)*28, 28) }
func (r *ROM) growthRate(sp int) int { return int(r.base(sp)[19]) }
func (r *ROM) expFor(growth, lv int) int {
	return int(r.u32(r.p.Addr.ExpTables + uint32(growth*101+lv)*4))
}

// level reached with a total EXP (0: unknown growth rate)
func (r *ROM) level(sp, exp int) int {
	g := r.growthRate(sp)
	if g > 5 {
		return 0
	}
	lv := 1
	for lv < 100 && r.expFor(g, lv+1) <= exp {
		lv++
	}
	return lv
}

// maxPP with 0-3 PP Ups: +20% of the base each
func (r *ROM) maxPP(move, ups int) int {
	if move <= 0 || move >= r.p.MoveCount {
		return 0
	}
	pp := r.u8(r.p.Addr.BattleMoves + uint32(move)*12 + 4)
	return pp + pp*ups/5
}

func (r *ROM) evolutions(sp int) []contract.Evolution {
	out := []contract.Evolution{}
	for k := 0; k < 5; k++ {
		e := r.at(r.p.Addr.Evolutions+uint32(sp*5+k)*8, 8)
		x := contract.Evolution{Method: int(le.Uint16(e)), Param: int(le.Uint16(e[2:])), Target: int(le.Uint16(e[4:]))}
		if x.Method != 0 && valid(x.Target) {
			out = append(out, x)
		}
	}
	return out
}

// learnset: {level, move}, in the game's order (level << 9 | move)
func (r *ROM) learnset(sp int) [][2]int {
	out := [][2]int{}
	p, ok := r.ptr(r.p.Addr.LevelUpLearnsets + uint32(sp)*4)
	for i := uint32(0); ok && i < 64; i++ {
		v := r.u16(p + 2*i)
		if v == 0xFFFF {
			break
		}
		out = append(out, [2]int{v >> 9, v & 0x1FF})
	}
	return out
}

// eggMoves: one list, 20000 + species before each species' moves
func (r *ROM) eggMoves() map[int][]int {
	out, sp := map[int][]int{}, 0
	for i := uint32(0); i < 4000; i++ {
		v := r.u16(r.p.Addr.EggMoves + 2*i)
		if v == 0xFFFF {
			break
		}
		if v > 20000 {
			sp = v - 20000
			out[sp] = nil
		} else if sp != 0 {
			out[sp] = append(out[sp], v)
		}
	}
	return out
}

// machines a species can learn (0 = TM01): FRLG+ has a list per species, the original games a mask
func (r *ROM) machines(sp int) []int {
	out, n := []int{}, r.p.MachineCount
	if r.p.TMHMFormat == "list" {
		p, ok := r.ptr(r.p.Addr.TMHMLearnsets + uint32(sp)*4)
		for i := 0; ok && i <= n; i++ {
			v := r.u8(p + uint32(i))
			if v >= n { // (0xFF: the end)
				break
			}
			out = append(out, v)
		}
		return out
	}
	mask := le.Uint64(r.at(r.p.Addr.TMHMLearnsets+uint32(sp)*8, 8))
	for i := 0; i < n; i++ {
		if mask>>i&1 == 1 {
			out = append(out, i)
		}
	}
	return out
}

// tutors: the moves people teach that a species can learn (indexes into the catalog's tutors)
func (r *ROM) tutors(sp int) []int {
	out, n := []int{}, r.p.TutorCount
	mask := r.at(r.p.Addr.TutorLearnsets+uint32(sp*r.p.TutorBytes), r.p.TutorBytes)
	for i := 0; i < n; i++ {
		if mask[i/8]>>(i%8)&1 == 1 {
			out = append(out, i)
		}
	}
	for i, e := range r.p.TutorExtra {
		if e.Species == sp {
			out = append(out, n+i)
		}
	}
	return out
}

// items: the unused ones are called "????????", with ID 0; the first entry that is neither
// ends the table
func (r *ROM) items() map[int]string {
	out := map[int]string{}
	for id := 1; id < 1024; id++ {
		e := r.p.Addr.Items + uint32(id)*44
		field, name := r.u16(e+14), r.text(e, 14)
		if field == id {
			out[id] = name
		} else if field != 0 || name != "????????" {
			break
		}
	}
	return out
}

func (r *ROM) typeChart() [][3]float64 {
	out := [][3]float64{}
	for i := uint32(0); i < 200; i++ {
		e := r.at(r.p.Addr.TypeEffectiveness+3*i, 3)
		if e[0] == 0xFF {
			break
		}
		if e[0] != 0xFE { // (a marker: Foresight ignores the ones after it)
			out = append(out, [3]float64{float64(e[0]), float64(e[1]), float64(e[2]) / 10})
		}
	}
	return out
}

func (r *ROM) makeCatalog() contract.Catalog {
	a := &r.p.Addr
	c := contract.Catalog{V: contract.Version, DataVersion: CatalogData, RomID: r.id, Species: map[int]contract.Species{},
		Abilities: map[int]contract.Ability{}, Types: typeNames, Machines: []int{}, Tutors: []int{}, Items: r.items(),
		Moves: map[int]contract.MoveInfo{}, TypeChart: r.typeChart(), Locations: map[int]string{}}
	eggs := r.eggMoves()
	var add func(int)
	add = func(sp int) {
		if _, ok := c.Species[sp]; ok || !valid(sp) {
			return
		}
		b := r.base(sp)
		s := contract.Species{Name: r.text(a.SpeciesNames+uint32(sp)*11, 11), BaseStats: stats(b), Types: []int{int(b[6])},
			GrowthRate: int(b[19]), GenderRatio: int(b[16]), Abilities: []int{int(b[22]), int(b[23])},
			Evolutions: r.evolutions(sp), EggCycles: int(b[17]), EggGroups: []int{int(b[20]), int(b[21])},
			Learnset: r.learnset(sp), EggMoves: append([]int{}, eggs[sp]...), Machines: r.machines(sp), Tutors: r.tutors(sp)}
		if b[7] != b[6] {
			s.Types = append(s.Types, int(b[7]))
		}
		var y [6]byte // 2 bits per stat
		for i := range y {
			y[i] = byte(le.Uint16(b[10:]) >> (2 * i) & 3)
		}
		s.EVYield = stats(y[:])
		if sp <= dexSpecies {
			if n := r.u16(a.NationalDex + uint32(sp-1)*2); n >= 1 && n <= 386 {
				s.NationalDex = &n
			}
		}
		c.Species[sp] = s
		for _, id := range s.Abilities {
			if id > 0 && id < abilities {
				x := contract.Ability{Name: r.text(a.AbilityNames+uint32(id)*13, 13)}
				if p, ok := r.ptr(a.AbilityDescs + uint32(id)*4); ok {
					x.Description = r.text(p, 60)
				}
				c.Abilities[id] = x
			}
		}
		for _, e := range s.Evolutions {
			add(e.Target)
		}
	}
	for sp := 1; sp <= dexSpecies; sp++ {
		add(sp)
	}
	for i := 0; i < r.p.MachineCount; i++ {
		c.Machines = append(c.Machines, r.u16(a.MachineMoves+uint32(i)*2))
	}
	for i := 0; i < r.p.TutorCount; i++ {
		c.Tutors = append(c.Tutors, r.u16(a.TutorMoves+uint32(i)*2))
	}
	for _, e := range r.p.TutorExtra {
		c.Tutors = append(c.Tutors, e.Move)
	}
	for id := 1; id < r.p.MoveCount; id++ {
		e := r.at(a.BattleMoves+uint32(id)*12, 12)
		c.Moves[id] = contract.MoveInfo{Name: r.text(a.MoveNames+uint32(id)*13, 13), Power: int(e[1]), Type: int(e[2]),
			Accuracy: int(e[3]), PP: int(e[4])}
	}
	for id := 0; id < r.p.LocationCount; id++ {
		if p, ok := r.ptr(a.MapNames + uint32(id)*r.p.MapNameStride + r.p.MapNameOffset); ok {
			c.Locations[id] = r.text(p, 24)
		}
	}
	for g := 0; g <= 5; g++ {
		c.ExpMax = append(c.ExpMax, r.expFor(g, 100))
	}
	return c
}

// trainer of the ROM's table; the player names the rival, whose name is in the save
func (r *ROM) trainer(id int, rival []byte) *contract.Trainer {
	e := r.at(r.p.Addr.Trainers+uint32(id)*40, 40)
	t := &contract.Trainer{ID: id, ClassID: int(e[1]), ClassName: r.text(r.p.Addr.TrainerClassNames+uint32(e[1])*13, 13),
		Name: Text(e[4:16])}
	if rival != nil && slices.Contains(r.p.RivalClasses, t.ClassID) {
		t.Name = Text(rival)
	}
	return t
}

// Icon draws a menu icon (its first frame): a species, "egg", or "item" (the mark of a held item).
func (r *ROM) Icon(name string) *contract.Icon {
	a := &r.p.Addr
	if name == "item" {
		return r.drawing(a.HeldItemIcon, a.HeldItemPal, 8)
	}
	sp, err := strconv.Atoi(name)
	if name == "egg" {
		sp, err = iconEgg, nil
	}
	if err != nil || sp < 0 || sp >= maxSpecies {
		return nil
	}
	gfx, ok := r.ptr(a.MonIcons + uint32(sp)*4)
	pal, ok2 := r.ptr(a.MonIconPals + uint32(r.u8(a.MonIconPalIdx+uint32(sp)))*8)
	if !ok || !ok2 {
		return nil
	}
	return r.drawing(gfx, pal, 32)
}

// drawing decodes a square drawing: 8x8 tiles of 4-bit pixels, row by row, and its 16 colors.
func (r *ROM) drawing(gfx, pal uint32, size int) *contract.Icon {
	out := &contract.Icon{Width: size, Height: size}
	for i := uint32(0); i < 16; i++ {
		v := r.u16(pal + 2*i)
		ch := func(s int) int { x := v >> s & 31; return x<<3 | x>>2 }
		out.Palette = append(out.Palette, fmt.Sprintf("#%02x%02x%02x", ch(0), ch(5), ch(10)))
	}
	b := r.at(gfx, size*size/2)
	var px strings.Builder
	for y := 0; y < size; y++ {
		for x := 0; x < size; x++ {
			tile := y/8*(size/8) + x/8
			px.WriteByte("0123456789abcdef"[b[tile*32+y%8*4+x%8/2]>>(4*(x&1))&15])
		}
	}
	out.Pixels = px.String()
	return out
}
