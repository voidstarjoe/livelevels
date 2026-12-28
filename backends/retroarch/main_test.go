package main

import (
	"context"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"net"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"livelevels/retroarch/internal/contract"
	"livelevels/retroarch/internal/gen3"
	"livelevels/retroarch/internal/nds"
	"livelevels/retroarch/internal/retroarch"
	"livelevels/retroarch/internal/server"
)

func init() { silence = 600 * time.Millisecond }

// fakeRA is a RetroArch whose status line, memory and silence can be changed.
type fakeRA struct {
	status atomic.Value // string
	ram    atomic.Value // []byte
	gba    atomic.Value // func(addr, size int) []byte: a GBA game's memory (nil: refused)
	mute   atomic.Bool
	bad    atomic.Int32 // commands other than reading
}

func (f *fakeRA) serve(t *testing.T) string {
	pc, err := net.ListenPacket("udp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { pc.Close() })
	go func() {
		buf := make([]byte, 999)
		for {
			n, from, err := pc.ReadFrom(buf)
			if err != nil {
				return
			}
			if f.mute.Load() {
				continue
			}
			var addr, size int
			switch cmd := string(buf[:n]); {
			case cmd == "GET_STATUS":
				pc.WriteTo([]byte(f.status.Load().(string)+"\n"), from)
			case cmd == "VERSION":
				pc.WriteTo([]byte("1.22.2\n"), from)
			default:
				if _, err := fmt.Sscanf(cmd, "READ_CORE_MEMORY %x %d", &addr, &size); err != nil {
					f.bad.Add(1)
					continue
				}
				if gba, _ := f.gba.Load().(func(int, int) []byte); gba != nil && addr < 0x0A000000 {
					if b := gba(addr, size); b != nil {
						fmt.Fprintf(&to{pc, from}, "READ_CORE_MEMORY %x % x\n", addr, b)
						continue
					}
				}
				ram, _ := f.ram.Load().([]byte)
				at := addr & 0x3FFFFF
				if at+size > len(ram) {
					fmt.Fprintf(&to{pc, from}, "READ_CORE_MEMORY %x -1 no memory map defined\n", addr)
					continue
				}
				fmt.Fprintf(&to{pc, from}, "READ_CORE_MEMORY %x % x\n", addr, ram[at:at+size])
			}
		}
	}()
	return pc.LocalAddr().String()
}

type to struct {
	pc   net.PacketConn
	addr net.Addr
}

func (w *to) Write(b []byte) (int, error) { return w.pc.WriteTo(b, w.addr) }

func start(t *testing.T, f *fakeRA, rom string) (*app, *httptest.Server) {
	ra, err := retroarch.Dial(f.serve(t))
	if err != nil {
		t.Fatal(err)
	}
	ra.Timeout = 200 * time.Millisecond
	a := &app{ra: ra, romPath: rom, emulator: "RetroArch"}
	a.srv = &server.Server{Source: &a.st}
	ts := httptest.NewServer(a.srv.Handler())
	ctx, stop := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() { a.run(ctx); close(done) }()
	t.Cleanup(func() { stop(); <-done; ts.Close(); ra.Close() })
	return a, ts
}

func get(t *testing.T, ts *httptest.Server, path string) ([]byte, int) {
	r, err := ts.Client().Get(ts.URL + path)
	if err != nil {
		t.Fatal(err)
	}
	defer r.Body.Close()
	b := make([]byte, 0, 1<<20)
	for {
		if len(b) == cap(b) {
			b = append(b, 0)[:len(b)]
		}
		n, err := r.Body.Read(b[len(b):cap(b)])
		b = b[:len(b)+n]
		if err != nil {
			return b, r.StatusCode
		}
	}
}

func waitFor(t *testing.T, ts *httptest.Server, what string, ok func(map[string]any) bool) map[string]any {
	t.Helper()
	var last []byte
	for end := time.Now().Add(8 * time.Second); time.Now().Before(end); time.Sleep(30 * time.Millisecond) {
		b, status := get(t, ts, "/snapshot")
		last = b
		var m map[string]any
		if status == 200 && json.Unmarshal(b, &m) == nil && ok(m) {
			return m
		}
	}
	t.Fatalf("%s: never seen; last snapshot %s", what, last)
	return nil
}

func stateOf(m map[string]any) string { return m["status"].(map[string]any)["state"].(string) }

func TestStates(t *testing.T) {
	t.Parallel()
	f := &fakeRA{}
	f.status.Store("GET_STATUS CONTENTLESS")
	_, ts := start(t, f, "/nowhere.nds")
	waitFor(t, ts, "no game", func(m map[string]any) bool { return stateOf(m) == "no-game" })
	reason := func(m map[string]any) any { return m["status"].(map[string]any)["reason"] }
	waitFor(t, ts, "RetroArch open without a game", func(m map[string]any) bool { return reason(m) == nil })
	message := func(m map[string]any) string { s, _ := m["status"].(map[string]any)["message"].(string); return s }
	f.status.Store("GET_STATUS PLAYING nds,White,crc32=1") // (no memory yet: refused)
	waitFor(t, ts, "a core that hides the memory", func(m map[string]any) bool {
		return stateOf(m) == "unsupported" && strings.Contains(message(m), "melonDS DS")
	})
	f.status.Store("GET_STATUS PLAYING super_nes,Terranigma,crc32=1")
	waitFor(t, ts, "a game of another system", func(m map[string]any) bool { return stateOf(m) == "unsupported" && message(m) == "Terranigma" })
	f.status.Store("GET_STATUS PLAYING game_boy_advance,Emerald,crc32=1f1c08fb")
	waitFor(t, ts, "a GBA core that hides the memory", func(m map[string]any) bool {
		return stateOf(m) == "unsupported" && strings.Contains(message(m), "the mGBA core")
	})
	ram := make([]byte, 4<<20)
	copy(ram[0x3FFE0C:], "ADAE")
	f.ram.Store(ram)
	f.status.Store("GET_STATUS PLAYING nds,Diamond,crc32=1")
	waitFor(t, ts, "another DS game", func(m map[string]any) bool {
		return stateOf(m) == "unsupported" && m["game"].(map[string]any)["code"] == "ADAE"
	})
	ram = make([]byte, 4<<20)
	copy(ram[0x3FFE0C:], "IRAO")
	f.ram.Store(ram)
	m := waitFor(t, ts, "no ROM file", func(m map[string]any) bool { return stateOf(m) == "error" })
	if s := m["status"].(map[string]any)["message"].(string); !strings.Contains(s, "nowhere.nds") {
		t.Error(s)
	}
	if _, status := get(t, ts, "/catalog"); status != 503 {
		t.Error("catalog without a ROM: ", status)
	}
	f.mute.Store(true)
	waitFor(t, ts, "silence", func(m map[string]any) bool { return stateOf(m) == "no-game" && reason(m) == contract.NoEmulator })
	if f.bad.Load() != 0 {
		t.Error("commands other than reading were sent")
	}
}

// A GBA game, whose ROM comes from the core (what is read from it: internal/gen3).
func TestGBA(t *testing.T) {
	t.Parallel()
	mem := map[int][]byte{2: make([]byte, 0x40000), 3: make([]byte, 0x8000), 8: make([]byte, 16<<20)}
	at := func(a uint32) []byte { return mem[int(a>>24)][a&0xFFFFFF:] }
	read := func(a, size int) []byte {
		b := mem[a>>24]
		if a &= 0xFFFFFF; a+size > len(b) {
			return nil
		}
		return b[a : a+size]
	}
	p := gen3.Profiles[0]
	copy(at(gen3.CodeAddr), p.GameCode[4:])
	f := &fakeRA{}
	f.gba.Store(func(a, size int) []byte { // (without the texts that tell FRLG+ apart)
		if a == gen3.CodeAddr {
			return []byte(p.GameCode[4:])
		}
		return make([]byte, size)
	})
	f.status.Store("GET_STATUS PLAYING game_boy_advance,FireRed,crc32=dd88761c")
	_, ts := start(t, f, "")
	waitFor(t, ts, "another ROM with the same code", func(m map[string]any) bool {
		return stateOf(m) == "unsupported" && m["game"].(map[string]any)["code"] == "AGB-BPRE"
	})
	for _, x := range p.Fingerprint {
		for i, c := range []byte(x.Text) {
			at(x.Addr)[i] = c - 'A' + 0xBB
		}
		at(x.Addr)[len(x.Text)] = 0xFF
	}
	le := binary.LittleEndian
	le.PutUint32(at(p.Addr.SaveBlock2Ptr), 0x02024500)
	copy(at(0x02024500), []byte{0xBB, 0xBC, 0xFF, 0, 0, 0, 0, 0, 1, 0, 0x39, 0x30, 1, 0}) // "AB", a girl, 12345
	le.PutUint32(at(p.Addr.PokemonStoragePtr), 0x02029300)
	f.gba.Store(read)
	f.status.Store("GET_STATUS PLAYING game_boy_advance,Pokemon FRLG Plus,crc32=964763c0")
	m := waitFor(t, ts, "the game with its boxes", func(m map[string]any) bool { return stateOf(m) == "ok" && m["boxes"] != nil })
	save, game := m["save"].(map[string]any), m["game"].(map[string]any)
	if save["playerName"] != "AB" || save["trainerId"] != 12345. || save["playerFemale"] != true || save["id"] != "00013039" {
		t.Error("save: ", save)
	}
	if game["romId"] != "964763c0" || game["family"] != "frlgplus" || game["generation"] != 3. {
		t.Error("game: ", game)
	}
	for _, path := range []string{"/catalog", "/box/13"} {
		if b, status := get(t, ts, path); status != 200 || !json.Valid(b) {
			t.Error(path, status)
		}
	}
	if _, status := get(t, ts, "/box/14"); status != 404 {
		t.Error("box 14: ", status)
	}
	if f.bad.Load() != 0 {
		t.Error("commands other than reading were sent")
	}
}

// The whole program on the user's own ROM and memory dumps (see internal/gen5/rom_test.go).
// LIVELEVELS_OUT: a folder for what the app would receive.
func TestWhite(t *testing.T) {
	t.Parallel()
	rom, dir := os.Getenv("LIVELEVELS_NDS"), os.Getenv("LIVELEVELS_RAM")
	if rom == "" || dir == "" {
		t.Skip("LIVELEVELS_NDS or LIVELEVELS_RAM not set")
	}
	file, err := os.ReadFile(rom)
	if err != nil {
		t.Fatal(err)
	}
	f := &fakeRA{}
	load := func(name string) {
		b, err := os.ReadFile(filepath.Join(dir, name+".bin"))
		if err != nil {
			t.Skip(err)
		}
		f.ram.Store(b)
	}
	load("deposited")
	f.status.Store(fmt.Sprintf("GET_STATUS PLAYING nds,White,crc32=%x", nds.PartialCRC(file)))
	_, ts := start(t, f, rom)
	save := func(name string, b []byte) {
		if out := os.Getenv("LIVELEVELS_OUT"); out != "" {
			os.WriteFile(filepath.Join(out, name), b, 0o600)
		}
	}
	waitFor(t, ts, "the game with its boxes", func(m map[string]any) bool { return stateOf(m) == "ok" && m["boxes"] != nil })
	b, _ := get(t, ts, "/snapshot")
	save("pc.json", b)
	b, _ = get(t, ts, "/catalog")
	save("catalog.json", b)
	b, _ = get(t, ts, "/box/0")
	if os.Getenv("LIVELEVELS_OUT") != "" { // (the names tools/preview wants)
		boxes, icons := []json.RawMessage{}, map[string]json.RawMessage{}
		for i := 0; i < 24; i++ {
			x, _ := get(t, ts, fmt.Sprintf("/box/%d", i))
			boxes = append(boxes, x)
		}
		names := []string{"egg", "585-1", "585-2", "585-3", "521-f"}
		for i := 0; i < 668; i++ {
			names = append(names, fmt.Sprint(i))
		}
		for _, n := range names {
			if x, status := get(t, ts, "/icon/"+n); status == 200 {
				icons[n] = x
			}
		}
		x, _ := json.Marshal(boxes)
		save("boxes.json", x)
		x, _ = json.Marshal(icons)
		save("icons.json", x)
	}
	if !strings.Contains(string(b), `"speciesId":504`) {
		t.Errorf("box 1: %s", b)
	}
	load("battle1")
	waitFor(t, ts, "the battle", func(m map[string]any) bool { return m["battle"] != nil })
	b, _ = get(t, ts, "/snapshot")
	save("battle.json", b)
	load("after-catch")
	waitFor(t, ts, "the battle's end", func(m map[string]any) bool { return m["battle"] == nil && len(m["party"].([]any)) == 2 })
	if f.bad.Load() != 0 {
		t.Error("commands other than reading were sent")
	}
}
