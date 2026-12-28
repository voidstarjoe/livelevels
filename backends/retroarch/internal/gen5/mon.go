// Package gen5 decodes the fifth generation's data: the Pokemon structures in memory,
// the ROM's tables, the live state of the game.
package gen5

import (
	"encoding/binary"
	"fmt"

	"livelevels/retroarch/internal/contract"
	"livelevels/retroarch/internal/nds"
)

var le = binary.LittleEndian

const (
	BoxMonSize   = 0x88
	PartyMonSize = 0xDC
)

// Mon is a decrypted Pokemon: the box part, then (party only) level, HP and stats.
type Mon []byte

// where the four 32-byte blocks A B C D are: orders[k][i] = the block stored in place i.
// They go through the 24 permutations in alphabetical order.
var orders = func() (out [24][4]int) {
	n := 0
	for a := 0; a < 4; a++ {
		for b := 0; b < 4; b++ {
			for c := 0; c < 4; c++ {
				if a != b && a != c && b != c {
					out[n] = [4]int{a, b, c, 6 - a - b - c}
					n++
				}
			}
		}
	}
	return
}()

// crypt applies the games' random number stream (the same operation both ways).
func crypt(data []byte, seed uint32) {
	for i := 0; i+1 < len(data); i += 2 {
		seed = seed*0x41C64E6D + 0x6073
		le.PutUint16(data[i:], le.Uint16(data[i:])^uint16(seed>>16))
	}
}

func checksum(body []byte) (sum uint16) {
	for i := 0; i < len(body); i += 2 {
		sum += le.Uint16(body[i:])
	}
	return
}

// Decode decrypts a box (0x88 bytes) or party (0xDC bytes) Pokemon. ok is false when the
// checksum fails; an empty slot is a Mon with Species() == 0.
func Decode(raw []byte) (m Mon, ok bool) {
	m = append(Mon{}, raw...)
	pid, sum := le.Uint32(m), le.Uint16(m[6:])
	if pid == 0 && sum == 0 && le.Uint32(m[8:]) == 0 {
		return make(Mon, len(raw)), true // cleared memory
	}
	body := append([]byte{}, m[8:BoxMonSize]...)
	crypt(body, uint32(sum))
	if checksum(body) != sum {
		return nil, false
	}
	for i, block := range orders[(pid>>13&31)%24] {
		copy(m[8+32*block:], body[32*i:32*i+32])
	}
	if len(m) > BoxMonSize {
		crypt(m[BoxMonSize:], pid)
	}
	return m, true
}

func (m Mon) u8(at int) int       { return int(m[at]) }
func (m Mon) u16(at int) int      { return int(le.Uint16(m[at:])) }
func (m Mon) u32(at int) uint32   { return le.Uint32(m[at:]) }
func (m Mon) PID() uint32         { return m.u32(0) }
func (m Mon) Species() int        { return m.u16(0x08) }
func (m Mon) Exp() int            { return int(m.u32(0x10)) }
func (m Mon) Form() int           { return m.u8(0x40) >> 3 }
func (m Mon) inParty() bool       { return len(m) >= PartyMonSize }
func (m Mon) hiddenAbility() bool { return m.u8(0x42)&1 != 0 }

func (m Mon) EVs() contract.Stats {
	return contract.Stats{HP: m.u8(0x18), Atk: m.u8(0x19), Def: m.u8(0x1A), Spe: m.u8(0x1B), SpA: m.u8(0x1C), SpD: m.u8(0x1D)}
}

func (m Mon) IVs() contract.Stats {
	w := m.u32(0x38)
	iv := func(i int) int { return int(w >> (5 * i) & 31) }
	return contract.Stats{HP: iv(0), Atk: iv(1), Def: iv(2), Spe: iv(3), SpA: iv(4), SpD: iv(5)}
}

// status condition (u32): bits 0-2 sleep turns, 3 poison, 4 burn, 5 freeze, 6 paralysis, 7 bad poison
func statusOf(v uint32) (*string, int) {
	name := ""
	switch {
	case v&7 != 0:
		name = "slp"
	case v&0x80 != 0:
		name = "tox"
	case v&0x08 != 0:
		name = "psn"
	case v&0x10 != 0:
		name = "brn"
	case v&0x20 != 0:
		name = "frz"
	case v&0x40 != 0:
		name = "par"
	default:
		return nil, 0
	}
	return &name, int(v & 7)
}

// ballItem: the item ID of a ball number (after the first 16 the items are elsewhere).
func ballItem(ball int) int {
	switch {
	case ball >= 17 && ball <= 24:
		return ball - 17 + 492 // Fast Ball ... Sport Ball
	case ball == 25:
		return 576 // Dream Ball
	}
	return ball
}

// DTO builds the contract's Mon. d gives what the structure doesn't hold (EXP thresholds, PP, forms).
func (m Mon) DTO(slot int, d *Data) contract.Mon {
	form := m.Form()
	species, icon := d.FormIDs(m.Species(), form, m.u8(0x40)>>1&1 != 0)
	level, exp := d.Exp(species, m.Exp())
	if m.inParty() {
		level = m.u8(0x8C)
	}
	out := contract.Mon{
		Slot: slot, PID: m.PID(), OTID: m.u32(0x0C), Nickname: nds.UTF16(m[0x48:0x5E]),
		SpeciesID: species, Form: &form, Icon: icon, Level: level, Exp: exp,
		NatureID: m.u8(0x41), AbilityID: m.u8(0x15), AbilitySlot: int(m.PID() >> 16 & 1),
		IVs:        m.IVs(),
		EVs:        m.EVs(),
		Pokerus:    contract.Pokerus{Strain: m.u8(0x82) >> 4, DaysLeft: m.u8(0x82) & 15},
		IsEgg:      m.u32(0x38)>>30&1 != 0,
		Friendship: m.u8(0x14), HeldItemID: m.u16(0x0A), Moves: []contract.Move{},
		Origin: contract.Origin{OTName: nds.UTF16(m[0x68:0x78]), OTFemale: m.u8(0x84)>>7 != 0,
			MetLocation: m.u16(0x80), MetLevel: m.u8(0x84) & 0x7F, Game: m.u8(0x5F), Ball: ballItem(m.u8(0x83))},
	}
	if m.hiddenAbility() {
		out.AbilitySlot = 2
	} else if sp, ok := d.species[species]; ok && len(sp.Abilities) > 1 { // (trainers' Pokemon: not by the PID)
		if other := 1 - out.AbilitySlot; sp.Abilities[out.AbilitySlot] != out.AbilityID && sp.Abilities[other] == out.AbilityID {
			out.AbilitySlot = other
		}
	}
	if m.u16(0x7E) != 0 { // it was received as an egg
		out.Origin.MetLevel = 0
	}
	if y, mo, day := m.u8(0x7B), m.u8(0x7C), m.u8(0x7D); mo >= 1 && mo <= 12 && day >= 1 && day <= 31 {
		s := fmt.Sprintf("%d-%02d-%02d", 2000+y, mo, day)
		out.Origin.MetDate = &s
	}
	for i := 0; i < 4; i++ {
		if id := m.u16(0x28 + 2*i); id != 0 {
			out.Moves = append(out.Moves, contract.Move{ID: id, PP: m.u8(0x30 + i), PPMax: d.MaxPP(id, m.u8(0x34+i))})
		}
	}
	if m.inParty() {
		p := &contract.PartyData{HP: contract.HP{Current: m.u16(0x8E), Max: m.u16(0x90)},
			Stats: contract.Stats{HP: m.u16(0x90), Atk: m.u16(0x92), Def: m.u16(0x94), Spe: m.u16(0x96), SpA: m.u16(0x98), SpD: m.u16(0x9A)}}
		p.Status, p.SleepTurns = statusOf(m.u32(0x88))
		out.PartyData = p
	}
	return out
}
