package gen3

import "livelevels/retroarch/internal/contract"

const (
	partyMonSize = 100
	boxMonSize   = 80 // in the PC and the Day Care: without level, HP, status, stats
)

// where each substructure (growth, attacks, EVs, misc) is, by pid % 24
var orders = [24]string{"GAEM", "GAME", "GEAM", "GEMA", "GMAE", "GMEA", "AGEM", "AGME",
	"AEGM", "AEMG", "AMGE", "AMEG", "EGAM", "EGMA", "EAGM", "EAMG",
	"EMGA", "EMAG", "MGAE", "MGEA", "MAGE", "MAEG", "MEGA", "MEAG"}

// mon is a decrypted Pokemon.
type mon struct {
	raw        []byte // as in memory: boxMonSize or partyMonSize
	g, a, e, m []byte // its substructures, 12 bytes each
	invalid    bool   // the checksum is wrong
}

// decode returns nil for an empty slot.
func decode(raw []byte) *mon {
	pid, ot := le.Uint32(raw), le.Uint32(raw[4:])
	if pid == 0 && ot == 0 {
		return nil
	}
	d, sum := make([]byte, 48), uint16(0)
	for i := 0; i < 48; i += 4 {
		le.PutUint32(d[i:], le.Uint32(raw[32+i:])^pid^ot)
		sum += le.Uint16(d[i:]) + le.Uint16(d[i+2:])
	}
	if sum != le.Uint16(raw[28:]) {
		return &mon{invalid: true}
	}
	x := &mon{raw: raw}
	for i, c := range orders[pid%24] {
		part := d[12*i : 12*i+12]
		switch c {
		case 'G':
			x.g = part
		case 'A':
			x.a = part
		case 'E':
			x.e = part
		case 'M':
			x.m = part
		}
	}
	if x.species() == 0 {
		return nil
	}
	return x
}

func (m *mon) pid() uint32  { return le.Uint32(m.raw) }
func (m *mon) species() int { return int(le.Uint16(m.g)) }
func (m *mon) exp() int     { return int(le.Uint32(m.g[4:])) }

// status1: bits 0-2 sleep turns, 3 poison, 4 burn, 5 freeze, 6 paralysis, 7 bad poison
func status(v uint32) (*string, int) {
	if n := int(v & 7); n > 0 {
		s := "slp"
		return &s, n
	}
	for _, x := range []struct {
		bit  uint32
		name string
	}{{0x80, "tox"}, {0x08, "psn"}, {0x10, "brn"}, {0x20, "frz"}, {0x40, "par"}} {
		if v&x.bit != 0 {
			return &x.name, 0
		}
	}
	return nil, 0
}

func (r *ROM) movesDTO(ids, pp []byte, ups byte) []contract.Move {
	out := []contract.Move{}
	for i := 0; i < 4; i++ {
		if id := int(le.Uint16(ids[2*i:])); id != 0 {
			out = append(out, contract.Move{ID: id, PP: int(pp[i]), PPMax: r.maxPP(id, int(ups>>(2*i)&3))})
		}
	}
	return out
}

// dto builds the contract's Mon, with exp as its total (not always the stored one: Day Care).
func (r *ROM) dto(m *mon, slot, exp int) contract.Mon {
	sp, iv := m.species(), le.Uint32(m.m[4:])
	stat := func(i int) int { return int(iv >> (5 * i) & 31) }
	origin, pkrs := le.Uint16(m.m[2:]), int(m.m[0])
	level := r.level(sp, exp)
	if len(m.raw) == partyMonSize {
		level = int(m.raw[84])
	}
	out := contract.Mon{
		Slot: slot, PID: m.pid(), OTID: le.Uint32(m.raw[4:]), Nickname: Text(m.raw[8:18]), SpeciesID: sp,
		Level: level, Exp: contract.Exp{Total: exp}, NatureID: int(m.pid() % 25), AbilitySlot: int(iv >> 31),
		IVs:        contract.Stats{HP: stat(0), Atk: stat(1), Def: stat(2), Spe: stat(3), SpA: stat(4), SpD: stat(5)},
		EVs:        stats(m.e),
		Pokerus:    contract.Pokerus{Strain: pkrs >> 4, DaysLeft: pkrs & 15},
		IsEgg:      iv>>30&1 == 1,
		Friendship: int(m.g[9]), // an egg: the egg cycles left before it hatches
		HeldItemID: int(le.Uint16(m.g[2:])),
		Moves:      r.movesDTO(m.a, m.a[8:], m.g[8]),
		Origin: contract.Origin{OTName: Text(m.raw[20:27]), OTFemale: origin>>15 == 1, MetLocation: int(m.m[1]),
			MetLevel: int(origin & 0x7F), Game: int(origin >> 7 & 15), Ball: int(origin >> 11 & 15)},
	}
	if g := r.growthRate(sp); g <= 5 && level >= 1 && level <= 100 {
		from := r.expFor(g, level)
		out.Exp.LevelStart = &from
		if level < 100 {
			to := r.expFor(g, level+1)
			out.Exp.NextLevel = &to
		}
	}
	if len(m.raw) == partyMonSize {
		w := func(at int) int { return int(le.Uint16(m.raw[at:])) }
		p := &contract.PartyData{HP: contract.HP{Current: w(86), Max: w(88)},
			Stats: contract.Stats{HP: w(88), Atk: w(90), Def: w(92), Spe: w(94), SpA: w(96), SpD: w(98)}}
		p.Status, p.SleepTurns = status(le.Uint32(m.raw[80:]))
		out.PartyData = p
	}
	return out
}

// entry is what a party or box list holds: a Mon, or an Invalid.
func (r *ROM) entry(m *mon, slot int) any {
	if m.invalid {
		return contract.Invalid{Slot: slot, Invalid: true}
	}
	return r.dto(m, slot, m.exp())
}

// stats of six bytes, in the game's order
func stats(b []byte) contract.Stats {
	return contract.Stats{HP: int(b[0]), Atk: int(b[1]), Def: int(b[2]), Spe: int(b[3]), SpA: int(b[4]), SpD: int(b[5])}
}
