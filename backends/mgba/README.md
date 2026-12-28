# mGBA backend — developer notes

Using it: see [docs/backends/mgba](../../docs/backends/mgba/README.md).

| Path | What |
|---|---|
| `livelevels.lua` | entry point loaded in mGBA: detection, refresh every 30 frames, debug logs, the server, `pair()` |
| `livelevels/` | modules: `ctx` (memory readers), `detect` + `profiles/` (which game), `gen3/` (struct decoding, text, ROM tables, battle, PC), `dto` (the contract's JSON), `server` (HTTP/SSE), `net` + `pair` (pairing page), `logs` |
| `tests/` | `test_backend.lua`, `test_script.lua` (the script as mGBA loads it, with mock APIs), `test_structs.lua`; `fixtures/` (built from a save by `mise run fixture`, not in git) |
| `tools/` | `find_addrs.py` (ROM tables and RAM addresses of a profile), `sav2ram.py` (save + ROM → test fixture), `livelevels_sav.py` (independent reference decoder of a save), `profiles.lua` and `reference.lua` (for the RetroArch backend: the profiles as JSON, this engine's output for given memory images) |

## Adding a game

A game is a profile in `backends/mgba/livelevels/profiles/`: data only (RAM and ROM
addresses, rules such as the EV cap, the Day Cares, a fingerprint that tells it apart from
other ROMs with the same game code). The decompilation projects (pokefirered, pokeemerald,
pokeruby) give the RAM symbols; `backends/mgba/tools/find_addrs.py` finds the ROM tables by
their contents and checks the RAM addresses by counting their uses in the ROM.

A count says an address is used a lot, not which variable it is: every RAM address needs one
check in the game. Then add the ROM's CRC32 to the profile's `verified` list and to
[`docs/backends/mgba/README.md`](../../docs/backends/mgba/README.md) (a test keeps the two equal).

The [RetroArch backend](../retroarch/README.md) uses the same profiles: `mise run profiles`
copies them there after a change (a test fails until then). Its Gen 3 engine is a port of this
one, and a test compares what the two send: a change in `gen3/` or `dto.lua` goes in both.

## mGBA 0.10.5 notes

- The script must not return values from its top-level chunk: mGBA 0.10.5 can crash on it.
- Scripts run only on frames: no game, or the game paused, means no callbacks and no
  network.
- Sockets are non-blocking and polled each frame; `send` may be partial. `close()` doesn't
  invalidate the socket and the garbage collector closes it again, possibly closing a newer
  connection that got the same number (fixed in mGBA after 0.10.5): the server leaves client
  sockets to the collector only, and keeps the closed listener referenced.
- There is no way to load a script at startup or from the command line (mGBA 0.11 adds it),
  and no overlay on the game screen.
