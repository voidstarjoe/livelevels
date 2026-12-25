package retroarch

import (
	"errors"
	"fmt"
	"net"
	"strings"
	"testing"
	"time"
)

func TestParseStatus(t *testing.T) {
	st := parseStatus("GET_STATUS PLAYING nds,Pokemon - White Version (USA, Europe) (NDSi Enhanced),crc32=3642559")
	if !st.Loaded || st.Paused || st.System != "nds" || st.Name != "Pokemon - White Version (USA, Europe) (NDSi Enhanced)" || st.CRC32 != 0x03642559 {
		t.Errorf("%+v", st)
	}
	if st := parseStatus("GET_STATUS PAUSED game_boy_advance,Game"); !st.Loaded || !st.Paused || st.Name != "Game" || st.CRC32 != 0 {
		t.Errorf("%+v", st)
	}
	if st := parseStatus("GET_STATUS CONTENTLESS"); st.Loaded {
		t.Errorf("%+v", st)
	}
}

// A fake RetroArch: answers in reverse order, after a stale reply; refuses 0xDEAD.
// It also records every command, to check that nothing but reads is ever sent.
func fake(t *testing.T) (string, chan string) {
	pc, err := net.ListenPacket("udp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { pc.Close() })
	seen := make(chan string, 99)
	go func() {
		buf := make([]byte, 999)
		var held []string
		for {
			n, from, err := pc.ReadFrom(buf)
			if err != nil {
				return
			}
			cmd := string(buf[:n])
			seen <- cmd
			var addr, size int
			if _, err := fmt.Sscanf(cmd, "READ_CORE_MEMORY %x %d", &addr, &size); err != nil {
				pc.WriteTo([]byte("GET_STATUS CONTENTLESS\n"), from)
				continue
			}
			reply := fmt.Sprintf("READ_CORE_MEMORY %x", addr)
			if addr == 0xDEAD {
				reply += " -1 no memory map defined"
			} else {
				reply += strings.Repeat(fmt.Sprintf(" %02x", addr&0xFF), size)
			}
			held = append(held, reply+"\n")
			if len(held) == 2 || addr == 0xDEAD {
				pc.WriteTo([]byte("READ_CORE_MEMORY 99 00\n"), from)
				for i := len(held) - 1; i >= 0; i-- {
					pc.WriteTo([]byte(held[i]), from)
				}
				held = nil
			}
		}
	}()
	return pc.LocalAddr().String(), seen
}

func TestRead(t *testing.T) {
	addr, seen := fake(t)
	c, err := Dial(addr)
	if err != nil {
		t.Fatal(err)
	}
	c.Timeout = 300 * time.Millisecond
	b, err := c.Read(Range{0x2000011, 3}, Range{0x2000022, 2})
	if err != nil || string(b[0]) != "\x11\x11\x11" || string(b[1]) != "\x22\x22" {
		t.Fatalf("%x %v", b, err)
	}
	if _, err := c.Read(Range{0xDEAD, 4}); !errors.Is(err, ErrRefused) {
		t.Errorf("refusal: %v", err)
	}
	if _, err := c.Read(Range{0x2000033, 1}); !errors.Is(err, ErrNoReply) { // (held back)
		t.Errorf("no reply: %v", err)
	}
	if st, err := c.Status(); err != nil || st.Loaded {
		t.Errorf("%+v %v", st, err)
	}
	for len(seen) > 0 {
		if s := <-seen; !strings.HasPrefix(s, "READ_CORE_MEMORY ") && s != "GET_STATUS" {
			t.Errorf("command sent: %q", s)
		}
	}
}
