// Package nds reads Nintendo DS ROM files: the file system, NARC archives, compressed
// code and Gen 5 text files. Every read is checked: a damaged file is an error, never a crash.
package nds

import (
	"bytes"
	"encoding/binary"
	"errors"
	"fmt"
	"hash/crc32"
)

var le = binary.LittleEndian

// ErrFormat: the data is not what it should be.
var ErrFormat = errors.New("unexpected data")

type ROM struct {
	Data  []byte
	files map[string][]byte
}

// guard turns an out-of-range access on malformed data into an error.
func guard(what string, err *error) {
	if r := recover(); r != nil {
		*err = fmt.Errorf("%s: %w", what, ErrFormat)
	}
}

func Open(data []byte) (r *ROM, err error) {
	defer guard("ROM", &err)
	r = &ROM{Data: data, files: map[string][]byte{}}
	fnt, fat := data[le.Uint32(data[0x40:]):], data[le.Uint32(data[0x48:]):][:le.Uint32(data[0x4C:])]
	depth := 0
	var walk func(dir uint16, prefix string)
	walk = func(dir uint16, prefix string) {
		if depth++; depth > 4096 {
			panic("loop")
		}
		e := fnt[int(dir&0xFFF)*8:]
		p, id := fnt[le.Uint32(e):], int(le.Uint16(e[4:]))
		for p[0] != 0 {
			n := int(p[0] & 0x7F)
			name := prefix + string(p[1:1+n])
			if p[0]&0x80 != 0 {
				walk(le.Uint16(p[1+n:]), name+"/")
				p = p[3+n:]
				continue
			}
			r.files[name] = data[le.Uint32(fat[id*8:]):le.Uint32(fat[id*8+4:])]
			id++
			p = p[1+n:]
		}
	}
	walk(0xF000, "")
	return r, nil
}

func (r *ROM) Code() string { return string(r.Data[0x0C:0x10]) }

// PartialCRC is the CRC32 as RetroArch computes it (GET_STATUS): the first 64 MB only.
func PartialCRC(data []byte) uint32 { return crc32.ChecksumIEEE(data[:min(len(data), 64<<20)]) }

// Narc returns the files of an archive, e.g. "a/0/1/6".
func (r *ROM) Narc(path string) (out [][]byte, err error) {
	defer guard(path, &err)
	b, ok := r.files[path]
	if !ok {
		return nil, fmt.Errorf("%s: no such file", path)
	}
	if string(b[:4]) != "NARC" || string(b[0x10:0x14]) != "BTAF" {
		return nil, fmt.Errorf("%s: not an archive: %w", path, ErrFormat)
	}
	at := 0x10 + le.Uint32(b[0x14:])
	at += le.Uint32(b[at+4:]) + 8
	for i := uint32(0); i < le.Uint32(b[0x18:]); i++ {
		e := b[0x1C+8*i:]
		out = append(out, b[at+le.Uint32(e):at+le.Uint32(e[4:])])
	}
	return out, nil
}

// ARM9 returns the main program, decompressed.
func (r *ROM) ARM9() (code []byte, err error) {
	defer guard("ARM9", &err)
	h := r.Data
	code = h[le.Uint32(h[0x20:]):][:le.Uint32(h[0x2C:])]
	// the module parameters end with this mark; 8 bytes before it, the compressed end's address
	i := bytes.Index(code, []byte{0x21, 0x06, 0xC0, 0xDE})
	if i < 8 {
		return nil, fmt.Errorf("ARM9: %w", ErrFormat)
	}
	end := le.Uint32(code[i-8:])
	if end == 0 {
		return code, nil
	}
	return unpack(code[:end-le.Uint32(h[0x28:])]), nil
}

// Overlay returns a code overlay, decompressed.
func (r *ROM) Overlay(id int) (code []byte, err error) {
	defer guard("overlay", &err)
	h := r.Data
	e := h[le.Uint32(h[0x50:]):][:le.Uint32(h[0x54:])][id*32:][:32]
	fat := h[le.Uint32(h[0x48:])+le.Uint32(e[24:])*8:]
	code = h[le.Uint32(fat):le.Uint32(fat[4:])]
	if f := le.Uint32(e[28:]); f>>24&1 != 0 {
		return unpack(code[:f&0xFFFFFF]), nil
	}
	return code, nil
}

// unpack undoes the DS "backwards LZ" compression of program code.
func unpack(d []byte) []byte {
	n := len(d)
	grow := int(le.Uint32(d[n-4:]))
	if grow == 0 {
		return d
	}
	out := make([]byte, n+grow)
	copy(out, d)
	src, dst, stop := n-int(d[n-5]), n+grow, n-int(le.Uint32(d[n-8:])&0xFFFFFF)
	for src > stop {
		src--
		flags := out[src]
		for bit := 0; bit < 8 && src > stop; bit++ {
			if flags&0x80 != 0 {
				src -= 2
				v := int(le.Uint16(out[src:]))
				for i := 0; i < v>>12+3; i++ {
					dst--
					out[dst] = out[dst+v&0xFFF+3]
				}
			} else {
				src--
				dst--
				out[dst] = out[src]
			}
			flags <<= 1
		}
	}
	return out
}
