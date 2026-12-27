package server

import (
	"bufio"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

type fake struct{ on bool }

func (f *fake) Catalog() []byte {
	if !f.on {
		return nil
	}
	return []byte(`{"v":2}`)
}
func (f *fake) Box(n int) []byte {
	if f.on && n == 0 {
		return []byte(`{"index":0}`)
	}
	return nil
}
func (f *fake) Icon(name string) []byte {
	if f.on && name == "585-2" {
		return []byte(`{}`)
	}
	return nil
}

func TestEndpoints(t *testing.T) {
	src := &fake{}
	s := &Server{Source: src, Pair: func() []byte { return []byte("<html>") }}
	ts := httptest.NewServer(s.Handler())
	defer ts.Close()
	check := func(path string, status int, body string) {
		t.Helper()
		r, err := http.Get(ts.URL + path)
		if err != nil {
			t.Fatal(err)
		}
		defer r.Body.Close()
		b, _ := io.ReadAll(r.Body)
		if r.StatusCode != status || body != "" && string(b) != body {
			t.Errorf("%s: %d %q", path, r.StatusCode, b)
		}
		if r.Header.Get("Access-Control-Allow-Origin") != "*" || r.Header.Get("Cache-Control") != "no-cache" {
			t.Errorf("%s: headers %v", path, r.Header)
		}
	}
	for _, p := range []string{"/snapshot", "/catalog", "/box/0", "/icon/1"} {
		check(p, 503, "")
	}
	check("/pair", 200, "<html>") // needs no game
	src.on = true
	s.Publish([]byte(`{"seq":1}`), 1)
	check("/snapshot", 200, `{"seq":1}`)
	check("/catalog", 200, `{"v":2}`)
	check("/box/0", 200, `{"index":0}`)
	check("/box/99", 404, "")
	check("/box/x", 404, "")
	check("/icon/585-2", 200, "{}")
	check("/icon/9999", 404, "")
	check("/nothing", 404, "")
}

func TestEvents(t *testing.T) {
	left := make(chan int, 9)
	s := &Server{Source: &fake{}, OnEvents: func(n int, joined bool) {
		if !joined {
			left <- n
		}
	}}
	ts := httptest.NewServer(s.Handler())
	defer ts.Close()
	s.Publish([]byte(`{"seq":1}`), 1)
	r, err := http.Get(ts.URL + "/events")
	if err != nil {
		t.Fatal(err)
	}
	if ct := r.Header.Get("Content-Type"); ct != "text/event-stream" {
		t.Error(ct)
	}
	rd := bufio.NewReader(r.Body)
	event := func() string {
		var sb strings.Builder
		for {
			l, err := rd.ReadString('\n')
			if err != nil {
				t.Fatal(err)
			}
			if l == "\n" {
				return sb.String()
			}
			sb.WriteString(l)
		}
	}
	if e := event(); e != "event: snapshot\nid: 1\ndata: {\"seq\":1}\n" {
		t.Errorf("on connecting: %q", e)
	}
	s.Publish([]byte(`{"seq":2}`), 2)
	if e := event(); !strings.Contains(e, `{"seq":2}`) {
		t.Errorf("a change: %q", e)
	}
	r.Body.Close()
	select {
	case n := <-left:
		if n != 0 {
			t.Errorf("%d still open", n)
		}
	case <-time.After(3 * time.Second):
		t.Error("the app's leaving goes unnoticed")
	}
	for i := 3; i < 50; i++ { // nobody listening, or a stuck app: never blocks
		s.join()
		s.Publish([]byte("{}"), i)
	}
}
