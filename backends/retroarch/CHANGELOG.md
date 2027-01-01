# livelevels RetroArch backend: release notes

What changed in the RetroArch backend, which is released inside the desktop app with its version.
The notes for the next release collect under "Unreleased"; at release time that heading becomes
the app's version and its text goes into the app's GitHub release.

## 0.5.0 (2027-01-01)

### New
- The game's data include the moves taught by people (move tutors), for the Atlas and the grades.
- FRLG+, Safari Zone: the Balls left, how likely the wild Pokémon is to be caught and to flee, its anger and its
  eating: app 0.5.0 shows what each throw is worth.

### Fixed
- Pokémon White: at the end of a battle the party could show for a moment the HP and EXP from before
  it, so the bars moved again on the Party screen.
- FRLG+, Emerald: in the Safari Zone the battle never started for the app, which kept loading. The old man's
  catching lesson (FRLG+) no longer shows your first Pokémon as if it were fighting.

## 0.4.0 (2026-12-28)

First version. It comes with the desktop app: nothing else to install.

| Game | Core | What it reads |
|---|---|---|
| Pokémon FRLG+, Pokémon Emerald (US) | mGBA | everything the mGBA script does: party, PC, battles, Day Care, eggs |
| Pokémon White (US) | melonDS DS, 1.4.0 or later | party, PC, single battles, double battles beside an ally, the Day Care on Route 3 |

- FRLG+ and Emerald: names, icons and tables come from the running game, zipped ROMs included.
  White: from your ROM file, found through RetroArch's history.
- Not checked in the game yet: double battles and Day Cares of FRLG+ and Emerald. Not supported yet
  in White: eggs, triple and rotation battles.
- It only reads the game. RetroArch's *Network Commands*, which it needs, are open to your network:
  see [Security](https://github.com/voidstarjoe/livelevels/blob/master/docs/backends/retroarch/README.md#security).
