# RetroArch backend: developer notes

Reads a game running in RetroArch through its network commands and serves it to the app
([the contract](../../docs/dev/README.md)). One program, nothing else to install; the
desktop app ships it and starts it (`gui/resources/js/lib/bridge.js`). It only ever sends reading
commands. For users: [docs/backends/retroarch](../../docs/backends/retroarch/README.md).

Works on **Pokemon White (US)**, code `IRAO`, on the **melonDS DS** core 1.4.0 or later.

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
- `GET_STATUS` gives the CRC32 of the file's first 64 MB: the ROM file, found through
  RetroArch's history, must match it.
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

`go test ./...`; with the user's own files, more of them:

```
LIVELEVELS_NDS=<white.nds> LIVELEVELS_RAM=<folder of 4 MB main memory dumps, *.bin> go test ./...
```

With `LIVELEVELS_OUT=<folder>` too, they write what the app would get (snapshots, catalog, boxes,
icons), to look at it with `tools/preview`.
