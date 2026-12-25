package gen5

import (
	"testing"
)

// encode builds an encrypted Pokemon from its plain structure, independently of Decode:
// the block order is written out as the games' documentation lists it.
var blockOrder = [24]string{"ABCD", "ABDC", "ACBD", "ACDB", "ADBC", "ADCB", "BACD", "BADC", "BCAD", "BCDA", "BDAC", "BDCA",
	"CABD", "CADB", "CBAD", "CBDA", "CDAB", "CDBA", "DABC", "DACB", "DBAC", "DBCA", "DCAB", "DCBA"}

func stream(seed uint32) func() uint16 {
	return func() uint16 { seed = seed*1103515245 + 24691; return uint16(seed >> 16) }
}

func encode(plain []byte) []byte {
	out := append([]byte{}, plain...)
	pid := le.Uint32(plain)
	sum := uint16(0)
	for i := 8; i < BoxMonSize; i += 2 {
		sum += le.Uint16(plain[i:])
	}
	le.PutUint16(out[6:], sum)
	next := stream(uint32(sum))
	for i, c := range blockOrder[((pid&0x3E000)>>13)%24] {
		for j := 0; j < 32; j += 2 {
			le.PutUint16(out[8+32*i+j:], le.Uint16(plain[8+32*int(c-'A')+j:])^next())
		}
	}
	next = stream(pid)
	for i := BoxMonSize; i < len(out); i += 2 {
		le.PutUint16(out[i:], le.Uint16(out[i:])^next())
	}
	return out
}

func TestDecode(t *testing.T) {
	for order := uint32(0); order < 32; order++ {
		for _, size := range []int{BoxMonSize, PartyMonSize} {
			plain := make([]byte, size)
			for i := range plain {
				plain[i] = byte(i*7 + int(order))
			}
			le.PutUint32(plain, order<<13|0xABC00123)
			le.PutUint32(plain[0x38:], 1|2<<5|3<<10|4<<15|5<<20|31<<25)
			raw := encode(plain)
			m, ok := Decode(raw)
			if !ok {
				t.Fatalf("order %d: checksum failed", order)
			}
			for i := 8; i < size; i++ {
				if m[i] != plain[i] {
					t.Fatalf("order %d: byte %#x is %#x, not %#x", order, i, m[i], plain[i])
				}
			}
			if v := m.IVs(); v.HP != 1 || v.Atk != 2 || v.Def != 3 || v.Spe != 4 || v.SpA != 5 || v.SpD != 31 {
				t.Errorf("IVs %+v", v)
			}
			raw[0x40] ^= 1
			if _, ok := Decode(raw); ok {
				t.Errorf("order %d: a damaged Pokemon passes", order)
			}
		}
	}
	if m, ok := Decode(make([]byte, PartyMonSize)); !ok || m.Species() != 0 {
		t.Error("cleared memory is an empty slot")
	}
	if m, ok := Decode(encode(make([]byte, BoxMonSize))); !ok || m.Species() != 0 {
		t.Error("an empty PC slot")
	}
}

func TestStatus(t *testing.T) {
	for v, want := range map[uint32]string{0: "", 3: "slp", 8: "psn", 0x10: "brn", 0x20: "frz", 0x40: "par", 0x80: "tox"} {
		s, turns := statusOf(v)
		if s == nil && want != "" || s != nil && *s != want || (turns != 0) != (want == "slp") {
			t.Errorf("%#x: %v %d", v, s, turns)
		}
	}
}
