// Package retroarch talks to RetroArch's network commands (UDP). It only ever
// sends GET_STATUS, VERSION and READ_CORE_MEMORY: nothing here can write.
package retroarch

import (
	"encoding/hex"
	"errors"
	"fmt"
	"net"
	"strconv"
	"strings"
	"time"
)

// MaxRead is the largest block asked in one request. A reply is one UDP datagram with
// 3 characters per byte: 21,800 bytes pass, 22,000 don't.
const MaxRead = 0x4000

// ErrNoReply: RetroArch is not running, its network commands are off, or it is stuck.
var ErrNoReply = errors.New("no reply from RetroArch")

// ErrRefused: RetroArch answered that the core can't read that address.
var ErrRefused = errors.New("the core refused the read")

type Range struct {
	Addr uint32
	Len  int
}

// Memory reads the game; all the ranges of a call come from the same moment.
type Memory interface {
	Read(...Range) ([][]byte, error)
}

type Client struct {
	conn    net.Conn
	Timeout time.Duration
}

func Dial(addr string) (*Client, error) {
	conn, err := net.Dial("udp", addr)
	if err != nil {
		return nil, err
	}
	if u, ok := conn.(*net.UDPConn); ok {
		u.SetReadBuffer(4 << 20)
	}
	return &Client{conn: conn, Timeout: 500 * time.Millisecond}, nil
}

func (c *Client) Close() error { return c.conn.Close() }

// ask sends a command and waits for the reply that starts with prefix (late replies to
// older commands are skipped).
func (c *Client) ask(command, prefix string) (string, error) {
	if _, err := c.conn.Write([]byte(command)); err != nil {
		return "", ErrNoReply
	}
	c.conn.SetReadDeadline(time.Now().Add(c.Timeout))
	buf := make([]byte, 65536)
	for {
		n, err := c.conn.Read(buf)
		if err != nil {
			return "", ErrNoReply
		}
		if s := strings.TrimSpace(string(buf[:n])); strings.HasPrefix(s, prefix) && !strings.HasPrefix(s, "READ_CORE_MEMORY") {
			return s, nil
		}
	}
}

func (c *Client) Version() (string, error) { return c.ask("VERSION", "") }

// Status of the loaded content. CRC32 is of the file's first 64 MB (all RetroArch
// computes), 0 when it doesn't say.
type Status struct {
	Loaded bool
	Paused bool
	System string
	Name   string
	CRC32  uint32
}

func (c *Client) Status() (Status, error) {
	s, err := c.ask("GET_STATUS", "GET_STATUS")
	if err != nil {
		return Status{}, err
	}
	return parseStatus(s), nil
}

// "GET_STATUS PLAYING nds,Pokemon - White Version (USA, Europe),crc32=3642559"
// (the name may hold commas) or "GET_STATUS CONTENTLESS".
func parseStatus(s string) Status {
	state, rest, _ := strings.Cut(strings.TrimPrefix(s, "GET_STATUS "), " ")
	st := Status{Loaded: state == "PLAYING" || state == "PAUSED", Paused: state == "PAUSED"}
	if !st.Loaded {
		return st
	}
	if i := strings.LastIndex(rest, ",crc32="); i >= 0 {
		v, _ := strconv.ParseUint(rest[i+7:], 16, 32)
		st.CRC32, rest = uint32(v), rest[:i]
	}
	st.System, st.Name, _ = strings.Cut(rest, ",")
	return st
}

// Read asks for all the ranges at once (RetroArch answers them in the same frame) and
// returns the blocks in order. A block missing or refused fails the whole call.
func (c *Client) Read(ranges ...Range) ([][]byte, error) {
	for _, r := range ranges {
		if _, err := fmt.Fprintf(c.conn, "READ_CORE_MEMORY %x %d", r.Addr, r.Len); err != nil {
			return nil, ErrNoReply
		}
	}
	out := make([][]byte, len(ranges))
	left := len(ranges)
	c.conn.SetReadDeadline(time.Now().Add(c.Timeout))
	buf := make([]byte, 65536)
	for left > 0 {
		n, err := c.conn.Read(buf)
		if err != nil {
			return nil, ErrNoReply
		}
		addr, data, refused, ok := parseRead(string(buf[:n]))
		if !ok {
			continue
		}
		for i, r := range ranges {
			if out[i] != nil || r.Addr != addr {
				continue
			}
			if refused {
				return nil, fmt.Errorf("%w (%08x)", ErrRefused, addr)
			}
			if len(data) == r.Len {
				out[i] = data
				left--
				break
			}
		}
	}
	return out, nil
}

// "READ_CORE_MEMORY 2000000 01 02 ..." or "READ_CORE_MEMORY 2000000 -1 <reason>"
func parseRead(s string) (addr uint32, data []byte, refused, ok bool) {
	rest, found := strings.CutPrefix(strings.TrimSpace(s), "READ_CORE_MEMORY ")
	if !found {
		return
	}
	a, body, _ := strings.Cut(rest, " ")
	v, err := strconv.ParseUint(a, 16, 32)
	if err != nil {
		return
	}
	if strings.HasPrefix(body, "-1") {
		return uint32(v), nil, true, true
	}
	data, err = hex.DecodeString(strings.ReplaceAll(body, " ", ""))
	return uint32(v), data, false, err == nil
}
