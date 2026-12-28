# RetroArch backend: developer notes

Reads a game running in RetroArch through its network commands and serves it to the app
([the contract](../../docs/dev/README.md)). One program, nothing else to install; the
desktop app ships it and starts it (`gui/resources/js/lib/bridge.js`). It only ever sends reading
commands. For users: [docs/backends/retroarch](../../docs/backends/retroarch/README.md).

| Engine | Games | Core |
|---|---|---|
| `internal/gen3` | Pokemon FRLG+, Pokemon Emerald (US) | mGBA |
| `internal/gen5` | Pokemon White (US), code `IRAO` | melonDS DS, 1.4.0 or later |

`main.go` picks the engine by the console RetroArch names and the game code (Gen 3: also a few
texts of the ROM, which tell FRLG+ from FireRed), then only asks it to refresh.

```
mise run retroarch                  # go run .
go run . -h                         # -port, -local, -pair, -retroarch, -rom, -child
```

`-child` is for the app: the program stops when its standard input closes, so it never outlives
the app. Exit code 3: the port is taken.

To connect a phone, open http://127.0.0.1:8642/pair (`-pair` does it at the start): a QR code
for each network address of this computer. It works without a game too.

RetroArch: Settings > Network > Network Commands on. With VSync on, on some systems (seen
on KDE, Wayland) RetroArch stops while its window is hidden, and so do the data.

## Things to know

- Commands are answered once per frame, those sent together in the same frame. A reply is one
  UDP datagram: 21,800 bytes pass, 22,000 don't.
- `GET_STATUS` gives the CRC32 of the file's first 64 MB.

Gen 3:

- The mGBA core exposes the whole ROM: it is read from there (16 MB, 1-2 s) when the game starts,
  so no file is needed. Its identity is RetroArch's CRC32, not the one of the copy in memory, where
  the core writes the cartridge clock's pins.
- The profiles (addresses, rules) are the mGBA backend's: edit those, then `mise run profiles`.
  The engine is a port of its Lua one.
- The game moves the save's blocks (player, Day Care, PC) around, e.g. when a battle starts:
  their pointers are read together with the data, and if they moved it is all read again.

Gen 5:

- The ROM file is found through RetroArch's history and must match the CRC32.
- The game keeps the save's image whole in memory: party, boxes, player are at the offsets
  of the save file.
- In a battle, two copies of the live data exist. The second gets the result of the whole
  turn at once, before the screen shows it: only the first is used.
- The party's structures keep the HP, status, PP, EXP, EVs and level from before the battle until it
  ends. The battle has its own copy of the parties (EVs are read there, the rest in the live
  data); it gets reordered, each Pokemon keeps its number.
- The battle's setup says wild or trainer, who the trainers are, and single, double, triple or
  rotation. Four teams have a table each: yours, the opponent's, an ally's, a second opponent's.
  Checked on the game: single battles, and a double one with an ally against two trainers.

## Tests

`go test ./...`; with your own files, more of them. The Gen 3 engine is compared, field by field, with the mGBA
backend's (it needs `lua`, so run them through mise): on an invented ROM and memories, and with
`LIVELEVELS_GBA=<roms.gba>` (separated as in `PATH`) and `LIVELEVELS_GBA_RAM=<folder>`
(`<profile>-*.ram`: EWRAM followed by IWRAM) on real ones. Gen 5:

```
LIVELEVELS_NDS=<white.nds> LIVELEVELS_RAM=<folder of 4 MB main memory dumps, *.bin> go test ./...
```

With `LIVELEVELS_OUT=<folder>` too, the Gen 5 ones write what the app would get (snapshots, catalog, boxes,
icons), to look at it with `tools/preview`.
