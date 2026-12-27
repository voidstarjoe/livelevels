// Package server is the app's side: HTTP and Server-Sent Events (docs/dev/README.md).
package server

import (
	"context"
	"fmt"
	"net"
	"net/http"
	"strconv"
	"sync"
	"time"
)

const (
	pingEvery    = 15 * time.Second
	writeTimeout = 10 * time.Second // a client that takes nothing for this long is gone
)

// Source gives the slow data; nil = not available. Called from the server's goroutines.
type Source interface {
	Catalog() []byte
	Box(n int) []byte
	Icon(name string) []byte
}

type Server struct {
	Source   Source
	Pair     func() []byte               // the phone pairing page (HTML)
	OnEvents func(open int, joined bool) // an app connected or left

	mu      sync.Mutex
	event   []byte
	body    []byte
	clients map[chan []byte]bool
}

// Publish sends a snapshot (JSON, one line) to every app and keeps it for the next ones.
func (s *Server) Publish(body []byte, seq int) {
	ev := fmt.Appendf(nil, "event: snapshot\nid: %d\ndata: %s\n\n", seq, body)
	s.mu.Lock()
	defer s.mu.Unlock()
	s.body, s.event = body, ev
	for ch := range s.clients {
		// each app has room for one event: every snapshot is complete, so a slow one skips to the latest
		select {
		case <-ch:
		default:
		}
		ch <- ev
	}
}

func (s *Server) join() chan []byte {
	ch := make(chan []byte, 1)
	s.mu.Lock()
	if s.clients == nil {
		s.clients = map[chan []byte]bool{}
	}
	s.clients[ch] = true
	if s.event != nil {
		ch <- s.event
	}
	n := len(s.clients)
	s.mu.Unlock()
	if s.OnEvents != nil {
		s.OnEvents(n, true)
	}
	return ch
}

func (s *Server) leave(ch chan []byte) {
	s.mu.Lock()
	delete(s.clients, ch)
	n := len(s.clients)
	s.mu.Unlock()
	if s.OnEvents != nil {
		s.OnEvents(n, false)
	}
}

func (s *Server) events(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "text/event-stream")
	w.WriteHeader(http.StatusOK)
	rc := http.NewResponseController(w)
	ch := s.join()
	defer s.leave(ch)
	ping := time.NewTicker(pingEvery)
	defer ping.Stop()
	out := []byte{}
	for {
		rc.SetWriteDeadline(time.Now().Add(writeTimeout))
		if _, err := w.Write(out); err != nil {
			return
		}
		if rc.Flush() != nil {
			return
		}
		select {
		case <-r.Context().Done():
			return
		case out = <-ch:
		case <-ping.C:
			out = []byte(": ping\n\n")
		}
	}
}

func (s *Server) Handler() http.Handler {
	mux := http.NewServeMux()
	reply := func(w http.ResponseWriter, body []byte, missing int) {
		if body == nil {
			http.Error(w, http.StatusText(missing), missing)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		w.Write(body)
	}
	// without a game: 503; with one, 404 for what it doesn't have
	missing := func() int {
		if s.Source.Catalog() == nil {
			return http.StatusServiceUnavailable
		}
		return http.StatusNotFound
	}
	mux.HandleFunc("GET /events", s.events)
	mux.HandleFunc("GET /snapshot", func(w http.ResponseWriter, r *http.Request) {
		s.mu.Lock()
		body := s.body
		s.mu.Unlock()
		reply(w, body, http.StatusServiceUnavailable)
	})
	mux.HandleFunc("GET /catalog", func(w http.ResponseWriter, r *http.Request) {
		reply(w, s.Source.Catalog(), http.StatusServiceUnavailable)
	})
	mux.HandleFunc("GET /box/{n}", func(w http.ResponseWriter, r *http.Request) {
		n, err := strconv.Atoi(r.PathValue("n"))
		if err != nil {
			n = -1
		}
		reply(w, s.Source.Box(n), missing())
	})
	mux.HandleFunc("GET /icon/{name}", func(w http.ResponseWriter, r *http.Request) {
		reply(w, s.Source.Icon(r.PathValue("name")), missing())
	})
	if s.Pair != nil {
		mux.HandleFunc("GET /pair", func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			w.Write(s.Pair())
		})
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("Access-Control-Allow-Origin", "*")
		h.Set("Cache-Control", "no-cache")
		if r.Method == http.MethodOptions {
			h.Set("Access-Control-Allow-Methods", "GET")
			h.Set("Access-Control-Allow-Headers", "*")
			w.WriteHeader(http.StatusNoContent)
			return
		}
		mux.ServeHTTP(w, r)
	})
}

// Listen opens the port at once (so a busy one is reported) and serves until ctx ends.
func (s *Server) Listen(ctx context.Context, addr string) error {
	l, err := net.Listen("tcp", addr)
	if err != nil {
		return err
	}
	hs := &http.Server{Handler: s.Handler(), ReadHeaderTimeout: 10 * time.Second}
	go func() { <-ctx.Done(); hs.Close() }()
	go hs.Serve(l)
	return nil
}
