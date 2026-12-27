// livelevels backend for RetroArch: reads the running game through RetroArch's network
// commands and serves it to the livelevels app (docs/dev/README.md). Read-only.
package main

import (
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"log"
	"os"
	"os/signal"
	"sync"
	"time"

	"livelevels/retroarch/internal/contract"
	"livelevels/retroarch/internal/gen5"
	"livelevels/retroarch/internal/nds"
	"livelevels/retroarch/internal/pair"
	"livelevels/retroarch/internal/retroarch"
	"livelevels/retroarch/internal/server"
)

// Version is the app's, set when it is packaged (tools/desktop.sh)
var Version = "dev"

const (
	battleEvery = 50 * time.Millisecond
	idleEvery   = 250 * time.Millisecond
	statusEvery = 2 * time.Second // is it still the same game?
	boxesAtOnce = 2
)

// the exit code when the port is taken: the app tells it from any other failure
const exitPortBusy = 3

// without replies for this long the game is gone (shorter in the tests)
var silence = 5 * time.Second

// state is shared between the reading loop (the only writer) and the server.
type state struct {
	mu   sync.Mutex
	data *gen5.Data
	live *gen5.Live
}

func (s *state) Catalog() []byte {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.data == nil {
		return nil
	}
	return s.data.Catalog
}

func (s *state) Box(n int) []byte {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.live == nil {
		return nil
	}
	return s.live.Box(n)
}

func (s *state) Icon(name string) []byte {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.data == nil {
		return nil
	}
	icon := s.data.Icon(name)
	if icon == nil {
		return nil
	}
	b, _ := json.Marshal(icon)
	return b
}

type app struct {
	ra       *retroarch.Client
	srv      *server.Server
	st       state
	romPath  string
	emulator string

	seq      int
	last     string // the last snapshot, without seq and time
	lastNote string
	loaded   retroarch.Status // the content st.data belongs to
	problem  string           // why that content can't be used
	code     string
}

// note logs a line once, until another one replaces it.
func (a *app) note(format string, v ...any) {
	if s := fmt.Sprintf(format, v...); s != a.lastNote {
		a.lastNote = s
		log.Print(s)
	}
}

func (a *app) publish(status, message string, live *contract.Live) {
	snap := contract.Snapshot{Type: "snapshot", V: contract.Version, Live: live, Status: contract.Status{State: status},
		Backend: contract.Backend{Name: "livelevels-retroarch", Version: Version, Emulator: a.emulator},
		Game:    contract.Game{Code: a.code}}
	if status == contract.NoEmulator { // (a state of its own would be unknown to older apps)
		snap.Status = contract.Status{State: "no-game", Reason: contract.NoEmulator}
	}
	if message != "" {
		snap.Status.Message = &message
	}
	if live != nil {
		clock := "clock"
		p := a.st.live.P
		snap.Game = contract.Game{Code: p.Code, RomID: a.st.data.RomID, Profile: p.ID, Family: p.Family, Name: p.Name,
			Generation: 5, Language: "en", Settings: &contract.Settings{},
			Rules: &contract.Rules{IVMax: 31, EVCapStat: 255, EVCapTotal: 510, MaxLevel: 100, PhysicalSpecial: "by-move",
				NatureBoost: [2]int{110, 90}, HatchAbilities: true, HatchLevel: 1, TimeEvolutions: &clock}}
	}
	key, err := json.Marshal(snap)
	if err != nil {
		log.Print("cannot encode the snapshot: ", err)
		return
	}
	if string(key) == a.last {
		return
	}
	a.last = string(key)
	a.seq++
	snap.Seq, snap.Time = a.seq, time.Now().UTC().Format(time.RFC3339)
	body, _ := json.Marshal(snap)
	a.srv.Publish(body, a.seq)
}

func (a *app) drop() {
	a.st.mu.Lock()
	a.st.data, a.st.live = nil, nil
	a.st.mu.Unlock()
	a.loaded, a.problem, a.code = retroarch.Status{}, "", ""
}

// identify looks at what RetroArch runs and loads the ROM's data for a new game.
// It returns the state to publish when there is nothing to read ("" = go on).
func (a *app) identify() (state, message string, err error) {
	st, err := a.ra.Status()
	if err != nil {
		return "", "", err
	}
	st.Paused = false
	if a.emulator == "RetroArch" {
		if v, err := a.ra.Version(); err == nil {
			a.emulator = "RetroArch " + v
		}
	}
	if !st.Loaded {
		a.drop()
		a.note("RetroArch is open, no game running")
		return "no-game", "", nil
	}
	if st == a.loaded {
		if a.problem != "" {
			return "error", a.problem, nil
		}
		return "", "", nil
	}
	a.drop()
	b, err := a.ra.Read(retroarch.Range{Addr: gen5.HeaderCode, Len: 4})
	if st.System != "nds" && (err == nil || errors.Is(err, retroarch.ErrRefused)) {
		a.note("%s: not a supported game", st.Name)
		return "unsupported", st.Name, nil
	} else if errors.Is(err, retroarch.ErrRefused) {
		a.note("%s: %s", st.Name, wrongCore)
		return "unsupported", wrongCore, nil
	} else if err != nil {
		return "", "", err
	}
	p := gen5.ProfileFor(string(b[0]))
	if p == nil {
		a.code = printable(b[0])
		a.note("%s (%s): not a supported game", st.Name, a.code)
		return "unsupported", st.Name, nil
	}
	a.code, a.loaded = p.Code, st
	file, path, err := nds.Find(a.romPath, st.Name, st.CRC32)
	var data *gen5.Data
	if err == nil {
		var rom *nds.ROM
		if rom, err = nds.Open(file); err == nil {
			if rom.Code() != p.Code {
				err = fmt.Errorf("%s is another game", path)
			} else {
				data, err = gen5.Load(rom)
			}
		}
	}
	if err != nil {
		a.problem = "ROM file: " + err.Error()
		a.note("%s", a.problem)
		return "error", a.problem, nil
	}
	a.st.mu.Lock()
	a.st.data, a.st.live = data, gen5.NewLive(p, data)
	a.st.mu.Unlock()
	a.note("game detected: %s (%s), data read from %s", p.Name, p.Code, path)
	return "", "", nil
}

const wrongCore = "This core doesn't let livelevels read the game. For Nintendo DS games, use the melonDS DS core, 1.4.0 or later."

func printable(b []byte) string {
	for _, c := range b {
		if c < 0x20 || c > 0x7E {
			return ""
		}
	}
	return string(b)
}

func (a *app) run(ctx context.Context) {
	var checked, boxed, answered time.Time
	a.publish(contract.NoEmulator, "", nil)
	for ctx.Err() == nil {
		start, wait, state, message := time.Now(), idleEvery, "", ""
		var err error
		if a.st.live == nil || start.Sub(checked) > statusEvery {
			state, message, err = a.identify()
			checked = start
		}
		switch {
		case err != nil:
		case state != "":
			a.publish(state, message, nil)
			wait = time.Second
		default:
			var live *contract.Live
			a.st.mu.Lock() // (the server reads the boxes)
			if start.Sub(boxed) > idleEvery {
				_, err = a.st.live.UpdateBoxes(a.ra, boxesAtOnce)
				boxed = start
			}
			if err == nil {
				live, err = a.st.live.Update(a.ra)
			}
			a.st.mu.Unlock()
			if err == nil {
				a.publish("ok", "", live)
				if live.Battle != nil {
					wait = battleEvery
				}
			}
		}
		if err == nil {
			answered = time.Now()
		} else if time.Since(answered) > silence {
			a.note("RetroArch doesn't answer: is it running, with network commands on (Settings > Network)?")
			a.drop()
			a.publish(contract.NoEmulator, "", nil)
			wait = time.Second
		}
		select {
		case <-ctx.Done():
		case <-time.After(max(0, wait-time.Since(start))):
		}
	}
}

func main() {
	port := flag.Int("port", 8642, "port for the app")
	local := flag.Bool("local", false, "accept connections from this computer only")
	showPair := flag.Bool("pair", false, "open the page that connects a phone (QR codes) in the browser")
	raddr := flag.String("retroarch", "127.0.0.1:55355", "RetroArch's network commands")
	rom := flag.String("rom", "", "the ROM file (.nds or .zip); found by itself when RetroArch opened it on this computer")
	child := flag.Bool("child", false, "started by the app: stop when it closes this program's standard input")
	version := flag.Bool("version", false, "print the version")
	flag.Parse()
	if *version {
		fmt.Println(Version)
		return
	}
	log.SetFlags(log.Ltime)
	ra, err := retroarch.Dial(*raddr)
	if err != nil {
		log.Fatal(err)
	}
	a := &app{ra: ra, romPath: *rom, emulator: "RetroArch"}
	a.srv = &server.Server{Source: &a.st, Pair: func() []byte { return pair.Page(*port, *local) }, OnEvents: func(n int, joined bool) {
		if joined {
			log.Printf("app connected (%d open)", n)
		} else {
			log.Printf("app disconnected (%d open)", n)
		}
	}}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt)
	defer stop()
	if *child { // (it closes when the app ends, however it ends)
		go func() { io.Copy(io.Discard, os.Stdin); stop() }()
	}
	host := ""
	if *local {
		host = "127.0.0.1"
	}
	if err := a.srv.Listen(ctx, fmt.Sprintf("%s:%d", host, *port)); err != nil {
		log.Printf("cannot open port %d (is another backend running, e.g. the mGBA one?): %v", *port, err)
		os.Exit(exitPortBusy)
	}
	log.Printf("livelevels RetroArch backend %s, port %d", Version, *port)
	pairURL := fmt.Sprintf("http://127.0.0.1:%d/pair", *port)
	if !*local {
		log.Printf("to connect a phone, open %s", pairURL)
	}
	if *showPair {
		if err := pair.Open(pairURL); err != nil {
			log.Printf("the browser didn't open (%v): open %s by hand", err, pairURL)
		}
	}
	a.run(ctx)
}
