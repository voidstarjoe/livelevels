// Package pair makes the phone pairing page (GET /pair): one QR code per network address
// of this device, holding the link the app opens (docs/dev/README.md, "Pairing"). The page
// is the mGBA backend's (backends/mgba/livelevels/pair.lua): pair_test.go keeps them alike.
package pair

import (
	"bytes"
	_ "embed"
	"fmt"
	"html/template"
	"net"
	"net/netip"
	"os/exec"
	"runtime"
	"slices"
	"strings"

	"github.com/skip2/go-qrcode"
)

//go:embed page.html
var html string

var page = template.Must(template.New("pair").Parse(html))

func link(host string, port int) string {
	return fmt.Sprintf("livelevels://connect?host=%s&port=%d", host, port)
}

// svg draws the QR code of a text, with the white border it needs (4 modules).
func svg(text string) (string, error) {
	q, err := qrcode.New(text, qrcode.Low)
	if err != nil {
		return "", err
	}
	m := q.Bitmap()
	var path strings.Builder
	for y, row := range m {
		for x := 0; x < len(row); x++ {
			run := 0
			for x+run < len(row) && row[x+run] {
				run++
			}
			if run > 0 {
				fmt.Fprintf(&path, "M%d %dh%dv1h-%dz", x, y, run, run)
				x += run
			}
		}
	}
	return fmt.Sprintf(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 %d %d" shape-rendering="crispEdges">`+
		`<rect width="%d" height="%d" fill="#fff"/><path fill="#000" d="%s"/></svg>`,
		len(m), len(m), len(m), len(m), path.String()), nil
}

type code struct {
	Address string
	SVG     template.HTML
}

// Page is the pairing page. local: the server accepts this computer only.
func Page(port int, local bool) []byte {
	if local {
		return render(port, true, nil)
	}
	return render(port, false, addresses())
}

func render(port int, local bool, addrs []string) []byte {
	data := struct {
		Port  int
		Local bool
		Codes []code
	}{Port: port, Local: local}
	for _, a := range addrs {
		if s, err := svg(link(a, port)); err == nil {
			data.Codes = append(data.Codes, code{a, template.HTML(s)})
		}
	}
	var b bytes.Buffer
	page.Execute(&b, data) // (a buffer doesn't fail, and the tests run every branch)
	return b.Bytes()
}

// addresses lists this device's IPv4 addresses, best first; none when they can't be read.
func addresses() []string {
	list := []netip.Addr{}
	ifs, _ := net.Interfaces()
	for _, i := range ifs {
		// not running: no cable, or a virtual network (Docker, virtual machines) nobody uses
		if i.Flags&net.FlagUp == 0 || i.Flags&net.FlagRunning == 0 {
			continue
		}
		as, _ := i.Addrs()
		for _, a := range as {
			if p, err := netip.ParsePrefix(a.String()); err == nil {
				list = append(list, p.Addr())
			}
		}
	}
	return order(list)
}

// order leaves out what a phone can't use and puts the private networks first
// (192.168.x.x, then 10.x.x.x, then 172.16-31.x.x).
func order(list []netip.Addr) []string {
	rank := func(a netip.Addr) int {
		b := a.As4()
		switch {
		case !a.IsPrivate():
			return 3
		case b[0] == 192:
			return 0
		case b[0] == 10:
			return 1
		}
		return 2
	}
	list = slices.DeleteFunc(slices.Clone(list), func(a netip.Addr) bool {
		return !a.Is4() || a.IsLoopback() || a.IsLinkLocalUnicast()
	})
	slices.SortFunc(list, func(a, b netip.Addr) int {
		if d := rank(a) - rank(b); d != 0 {
			return d
		}
		return a.Compare(b)
	})
	out := []string{}
	for _, a := range slices.Compact(list) {
		out = append(out, a.String())
	}
	return out
}

// Open shows a page in the default browser.
func Open(url string) error {
	var cmd *exec.Cmd
	switch runtime.GOOS {
	case "windows":
		cmd = exec.Command("rundll32", "url.dll,FileProtocolHandler", url)
	case "darwin":
		cmd = exec.Command("open", url)
	default:
		cmd = exec.Command("xdg-open", url)
	}
	if err := cmd.Start(); err != nil {
		return err
	}
	go cmd.Wait()
	return nil
}
