package pair

import (
	"net/netip"
	"os"
	"slices"
	"strings"
	"testing"
)

func read(t *testing.T, path string) string {
	t.Helper()
	b, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

// gui/tests/pair.test.js decodes the example with the app's scanner. (The mGBA backend's own
// example holds the same text; its encoder picks another of the eight QR masks.)
func TestQR(t *testing.T) {
	got, err := svg(link("192.168.1.20", 8642))
	if err != nil {
		t.Fatal(err)
	}
	if got+"\n" != read(t, "../../../../docs/dev/examples/pair-qr-retroarch.svg") {
		t.Errorf("not docs/dev/examples/pair-qr-retroarch.svg: %s", got)
	}
}

func TestSameLookAsMGBA(t *testing.T) {
	lua := read(t, "../../../mgba/livelevels/pair.lua")
	between := func(s, from, to string) string {
		t.Helper()
		_, s, ok := strings.Cut(s, from)
		s, _, ok2 := strings.Cut(s, to)
		if !ok || !ok2 {
			t.Fatalf("%q...%q not found", from, to)
		}
		return s
	}
	got := string(render(8642, false, []string{"192.168.1.20"}))
	if between(got, "<style>\n", "</style>") != between(lua, "local STYLE = [[\n", "]]") {
		t.Error("the style differs from pair.lua's")
	}
	if !strings.Contains(got, between(lua, "local WORDMARK = '", "'\n")) {
		t.Error("the logo differs from pair.lua's")
	}
}

func TestPage(t *testing.T) {
	for _, c := range []struct {
		name  string
		local bool
		addrs []string
		codes int
		has   []string
		not   string
	}{
		{"one", false, []string{"192.168.1.20"}, 1, []string{"192.168.1.20:9000</figcaption>"}, "several addresses"},
		{"two", false, []string{"192.168.1.20", "10.0.0.7"}, 2, []string{"192.168.1.20:9000", "10.0.0.7:9000", "several addresses"}, "-local"},
		{"none", false, nil, 0, []string{"by hand", "<code>9000</code>"}, "Scan"},
		{"local", true, nil, 0, []string{"<code>-local</code>"}, "Scan"},
	} {
		p := string(render(9000, c.local, c.addrs))
		if n := strings.Count(p, "<figure><svg"); n != c.codes {
			t.Errorf("%s: %d codes", c.name, n)
		}
		for _, s := range append(c.has, "Pair a phone", "</html>") {
			if !strings.Contains(p, s) {
				t.Errorf("%s: no %q", c.name, s)
			}
		}
		for _, s := range []string{c.not, "src=", "<link", "<script", "ZgotmplZ"} { // (nothing from outside)
			if strings.Contains(p, s) {
				t.Errorf("%s: %q", c.name, s)
			}
		}
	}
}

func TestOrder(t *testing.T) {
	in := []netip.Addr{}
	for _, s := range []string{"100.64.0.3", "172.20.1.2", "127.0.0.1", "10.0.0.7", "fe80::1", "192.168.1.20",
		"169.254.3.4", "192.168.0.5", "10.0.0.7", "::1"} {
		in = append(in, netip.MustParseAddr(s))
	}
	want := []string{"192.168.0.5", "192.168.1.20", "10.0.0.7", "172.20.1.2", "100.64.0.3"}
	if got := order(in); !slices.Equal(got, want) {
		t.Errorf("%v", got)
	}
}
