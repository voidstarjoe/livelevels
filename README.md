<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/img/livelevels-dark.svg">
    <img src="docs/img/livelevels-light.svg" alt="livelevels" height="64">
  </picture>
</p>

<p align="center">Live IVs, EVs and stat analysis for Pokémon games, on your phone or computer while you play.</p>

---

livelevels follows the Pokémon game you are playing and shows, as you play:

- **your party**: IVs, EVs, stats, nature, ability, moves, the EXP and HP bars;
- **battles**: the opponent's Pokémon, stat stages, hit chances, type matchups of your moves;
- **your PC boxes and the Day Care**, with search, sorting and filters, eggs included;
- **a grade and an analysis for every Pokémon**: how good its IVs and nature are for its
  species, which EVs to train, whether its Hidden Power is worth using
  ([how it works](docs/app/grading.md)).

It never changes your game or your save: it only reads.

## How it works

A **backend** reads the game where it runs and serves plain facts over your network; the
**app** (Android, Linux, Windows, or a browser) shows them and does all the computing. They speak a
documented [contract](docs/dev/README.md), so any source that follows it works with the
same app.

## Supported today

| Backend | Games |
|---|---|
| [RetroArch](docs/backends/retroarch/README.md), started by the desktop app (recommended) | Pokémon FRLG+, Pokémon Emerald (USA, Europe), Pokémon White (USA, Europe) |
| [mGBA](docs/backends/mgba/README.md) 0.10.5, a script to load | Pokémon Emerald (USA, Europe), Pokémon FRLG+ ([exact ROMs](docs/backends/mgba/README.md)) |

The app runs on Android 8.0 or newer, Linux, Windows (not tested), or in a browser (from the
source).

## Get started

1. [Install the app](docs/app/README.md#install).
2. Set up a backend, on the computer where you play: [RetroArch](docs/backends/retroarch/README.md)
   (recommended: the desktop app does the rest) or, if you play in mGBA, [its script](docs/backends/mgba/README.md).
3. To see it on your phone, [connect it](docs/app/README.md#connect) with a QR code.

## Documentation

Using it:

- [Install and connect the app](docs/app/README.md)
- [Grades and analysis](docs/app/grading.md)
- [The Atlas](docs/app/atlas.md)
- [FAQ](docs/faq.md)

Backends:

- [RetroArch](docs/backends/retroarch/README.md), with its supported games
- [mGBA](docs/backends/mgba/README.md), with its supported games

Development:

- [Layout and tools](docs/dev/README.md)
- [The contract](docs/dev/README.md#the-contract-v2)
- [Writing a backend](docs/dev/README.md#writing-a-backend)

Everything in one place: [docs/](docs/README.md).

## Legal

livelevels is not affiliated with, endorsed or sponsored by Nintendo, Game Freak, Creatures
or The Pokémon Company. Pokémon and all related names are trademarks of their respective
owners.

This repository contains no ROMs, saves or game assets. The images the app shows (e.g. menu
icons) are read at runtime from the ROM you provide. You need your own legitimate copy of
the game.

## License

Copyright (C) 2026 voidstarjoe

This program is free software: you can redistribute it and/or modify it under the terms of
the GNU General Public License as published by the Free Software Foundation, either version 3
of the License, or (at your option) any later version. See [`LICENSE`](LICENSE).

All versions of this project, including the commits made before the license file was
added, are licensed under the same terms.

Third-party code keeps its own licenses: the DejaVu fonts
(`gui/resources/fonts/LICENSE-DejaVu.txt`), the QR code encoders (mGBA backend:
`backends/mgba/livelevels/vendor/`, BSD-3-Clause; RetroArch backend:
[go-qrcode](https://github.com/skip2/go-qrcode), MIT) and the QR code reader
(`gui/resources/js/vendor/`, Apache-2.0).
