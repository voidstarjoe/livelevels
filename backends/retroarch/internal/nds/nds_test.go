package nds

import (
	"archive/zip"
	"errors"
	"os"
	"path/filepath"
	"reflect"
	"testing"
)

func TestHistory(t *testing.T) {
	list := []byte(`{"items":[{"path":"/r/Other.nds"},{"path":"/r/White (USA, Europe).nds"},{"path":"C:\\r\\a.zip#White (USA, Europe).nds"}]}`)
	want := []string{"/r/White (USA, Europe).nds", `C:\r\a.zip#White (USA, Europe).nds`}
	if got := historyPaths(list, "White (USA, Europe)"); !reflect.DeepEqual(got, want) {
		t.Errorf("%q", got)
	}
	if historyPaths([]byte("junk"), "x") != nil {
		t.Error("junk")
	}
}

func TestFind(t *testing.T) {
	dir := t.TempDir()
	p := filepath.Join(dir, "a.zip")
	f, _ := os.Create(p)
	z := zip.NewWriter(f)
	for _, n := range []string{"readme.txt", "game.nds"} {
		w, _ := z.Create(n)
		w.Write([]byte("content of " + n))
	}
	z.Close()
	f.Close()
	crc := PartialCRC([]byte("content of game.nds"))
	for _, path := range []string{p, p + "#game.nds"} {
		if b, _, err := Find(path, "", crc); err != nil || string(b) != "content of game.nds" {
			t.Errorf("%s: %q %v", path, b, err)
		}
	}
	if _, _, err := Find(p, "", crc+1); err == nil {
		t.Error("another game's file accepted")
	}
}

// Damaged files give an error, never a crash.
func TestDamaged(t *testing.T) {
	for _, n := range []int{0, 10, 0x200, 0x4000} {
		b := make([]byte, n)
		for i := range b {
			b[i] = byte(i*31 + 7)
		}
		if r, err := Open(b); err == nil {
			if _, err := r.Narc("a/0/0/2"); err == nil {
				t.Error("an archive in junk")
			}
			if _, err := r.ARM9(); err == nil {
				t.Error("a program in junk")
			}
		} else if !errors.Is(err, ErrFormat) {
			t.Error(err)
		}
		Text(b)
	}
}

func TestText(t *testing.T) {
	if got := unpack9([]uint16{'A' | 'B'<<9, 'B'>>7 | 0x1FF<<2}); !reflect.DeepEqual(got, []uint16{'A', 'B'}) {
		t.Errorf("%v", got)
	}
	if got := UTF16([]byte{'N', 0, 0x6E, 0x24, 0xFF, 0xFF, 'x', 0}); got != "N♀" {
		t.Errorf("%q", got)
	}
}
