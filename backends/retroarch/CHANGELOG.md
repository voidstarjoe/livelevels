# livelevels RetroArch backend: release notes

What changed in the RetroArch backend, which is released inside the desktop app with its version.
The notes for the next release collect under "Unreleased"; at release time that heading becomes
the app's version and its text goes into the app's GitHub release.

## Unreleased

First version.

**Pokémon FRLG+** and **Pokémon Emerald** (US) on the mGBA core: everything the mGBA script shows
(party, PC, battles, Day Care, eggs), without loading a script. No ROM file to find: names,
icons and tables are read from the running game.

**Pokémon White** (US) on the melonDS DS core (1.4.0 or later):
- Party and PC boxes, single battles against wild Pokémon and trainers (with their class and
  name), with HP, status, PP, EXP, EVs, level and stat stages as the screen shows them.
- Double battles beside an ally: only your own Pokémon count as yours, and both opponents'
  Pokémon are there.
- The Day Care on Route 3: the Pokémon left there with their steps, level and fee.
- The mark on the icon of a Pokémon that holds an item.
- Names, moves, abilities, icons and the rest read from your own ROM file, found by itself
  through RetroArch's history.

For every game:
- QR codes to connect a phone (*Settings → Pair* in the app).
- Says when RetroArch doesn't answer, and why a game can't be read (e.g. a core that hides its
  memory).
- Comes with the desktop app, which starts and closes it: nothing else to install. It only reads the game.
