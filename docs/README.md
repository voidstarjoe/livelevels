# livelevels documentation

## Using the app

- [Install and connect the app](app/README.md): Android, Linux, Windows, browser, QR code, address and port, offline data.
- [Grades and analysis](app/grading.md): how every Pokémon is judged.
- [The Atlas](app/atlas.md): how every species is judged, and which stats to train.
- [FAQ](faq.md).

## Backends

A backend reads the game you are playing and serves it to the app.

- [RetroArch](backends/retroarch/README.md): supported games, set up, connect, troubleshooting.
- [mGBA 0.10.5 (script)](backends/mgba/README.md): supported games, install, connect, settings, troubleshooting.

## Development

- [Project layout and tools](dev/README.md).
- [The contract](dev/README.md#the-contract-v2) between backends and the app, with [examples](dev/examples/).
- [Writing a backend](dev/README.md#writing-a-backend).
- [mGBA backend: developer notes](../backends/mgba/README.md): adding a game, mGBA 0.10.5's quirks.
- [RetroArch backend: developer notes](../backends/retroarch/README.md): running it, its limits, tests.
