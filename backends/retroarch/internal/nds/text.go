package nds

import (
	"strings"
	"unicode/utf16"
)

// The games draw some symbols in place of these characters.
var glyphs = strings.NewReplacer("\u246D", "♂", "\u246E", "♀", "\u2486", "PK", "\u2487", "MN")

// Clean replaces the games' own glyphs with the characters they look like.
func Clean(s string) string { return glyphs.Replace(s) }

// UTF16 decodes a fixed-size name ending with 0xFFFF.
func UTF16(b []byte) string {
	var u []uint16
	for i := 0; i+1 < len(b); i += 2 {
		c := le.Uint16(b[i:])
		if c == 0xFFFF {
			break
		}
		u = append(u, c)
	}
	return Clean(string(utf16.Decode(u)))
}

// Text decodes a Gen 5 text file: one string per line, line breaks as spaces, variables left out.
func Text(b []byte) (out []string, err error) {
	defer guard("text", &err)
	s := b[le.Uint32(b[12:]):]
	for i := 0; i < int(le.Uint16(b[2:])); i++ {
		e := s[4+8*i:]
		line := s[le.Uint32(e):][:2*int(le.Uint16(e[4:]))]
		key := uint16(0x7C89 + i*0x2983)
		u := make([]uint16, 0, len(line)/2)
		for j := 0; j < len(line); j += 2 {
			u = append(u, le.Uint16(line[j:])^key)
			key = key<<3 | key>>13
		}
		if len(u) > 0 && u[0] == 0xF100 {
			u = unpack9(u[1:])
		}
		var sb strings.Builder
		var run []uint16
		flush := func() { sb.WriteString(string(utf16.Decode(run))); run = run[:0] }
	chars:
		for j := 0; j < len(u); j++ {
			switch u[j] {
			case 0xFFFF:
				break chars
			case 0xFFFE:
				run = append(run, ' ')
			case 0xF000: // a variable: kind, number of values, values
				j += 2 + int(u[j+2])
			default:
				run = append(run, u[j])
			}
		}
		flush()
		out = append(out, Clean(sb.String()))
	}
	return out, nil
}

// unpack9: characters of 9 bits, one after the other; 0x1FF ends.
func unpack9(in []uint16) []uint16 {
	var out []uint16
	bits, n := uint32(0), 0
	for _, w := range in {
		bits |= uint32(w) << n
		for n += 16; n >= 9; n -= 9 {
			c := uint16(bits & 0x1FF)
			if c == 0x1FF {
				return out
			}
			out = append(out, c)
			bits >>= 9
		}
	}
	return out
}
