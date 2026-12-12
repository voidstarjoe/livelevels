# ivev

Live IVs, EVs and stats of your Pokémon while you play a Gen 3 game in an emulator.

**Experimental.** Today it supports one game: the ROM hack **Pokémon FRLG+** (based on FireRed
US 1.0) in **mGBA 0.10.5**.

How it works:

- a **backend** reads the running game and publishes facts (IVs, EVs, levels, stats, battle
  state…) over HTTP on your computer: today a Lua script for mGBA (`backends/mgba/`);
- a **GUI** shows them and does all the analysis (IV grades, nature fit, stat projections…):
  a desktop app (Neutralinojs, `gui/`) that also works in a browser, e.g. on a phone in the
  same network.

They talk through a documented contract: [`docs/contract.md`](docs/contract.md).

The backend only reads the game's memory: it never writes to it or to your save file.

## Quick start

Tools are managed with [mise](https://mise.jdx.dev/) (`mise.toml`).

1. In mGBA, load your ROM, then *Tools → Scripting → File → Load script* →
   `backends/mgba/ivev.lua`.
2. `mise run gui-setup` once, then `mise run gui` (desktop app), or `mise run gui-web` and
   open the address it prints in a browser.
3. Phone in the same network: copy `backends/mgba/ivev-config.example.lua` to
   `ivev-config.lua` with `lan = true`, reload the script, run `mise run gui-lan` and open
   the address it prints.

Tests: `mise run test`.

## Legal

ivev is not affiliated with, endorsed or sponsored by Nintendo, Game Freak, Creatures or The
Pokémon Company. Pokémon and all related names are trademarks of their respective owners.

This repository contains no ROMs, saves or game assets. The images the GUI shows (e.g. menu
icons) are read at runtime from the ROM you provide. You need your own legitimate copy of the
game.

## License

Copyright (C) 2026 voidstarjoe

This program is free software: you can redistribute it and/or modify it under the terms of
the GNU General Public License as published by the Free Software Foundation, either version 3
of the License, or (at your option) any later version. See [`LICENSE`](LICENSE).

All versions of this project, including the commits made before the license file was
added, are licensed under the same terms.

The bundled DejaVu fonts (`gui/resources/fonts/`) keep their own license
(`LICENSE-DejaVu.txt`).
