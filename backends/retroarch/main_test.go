package main

import (
	"context"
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
	"livelevels/retroarch/internal/nds"
	"livelevels/retroarch/internal/retroarch"
	"livelevels/retroarch/internal/server"
)

func init() { silence = 600 * time.Millisecond }

// fakeRA is a RetroArch whose status line, memory and silence can be changed.
type fakeRA struct {
	status atomic.Value // string
	ram    atomic.Value // []byte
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
	f.status.Store("GET_STATUS PLAYING game_boy_advance,Emerald,crc32=1f1c08fb")
	waitFor(t, ts, "a game of another system", func(m map[string]any) bool { return stateOf(m) == "unsupported" && message(m) == "Emerald" })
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
