# livelevels mGBA backend: release notes

What changed in each release of the mGBA backend (`livelevels-mgba-<version>.zip`). The notes for
the next release collect under "Unreleased"; at release time that heading becomes the version and
its text goes into the GitHub release, with the app versions it works with.

## 0.4.0 (2027-01-01)

Works with app 0.1.0 and later (contract v2).

### New
- The game's data include the moves taught by people (move tutors): app 0.5.0 counts them in the Atlas and in the
  grades.
- FRLG+, Safari Zone: the Balls left, how likely the wild Pokémon is to be caught and to flee, its anger and its
  eating: app 0.5.0 shows what each throw is worth.

### Fixed
- Safari Zone: the battle never started for the app, which kept loading. The old man's catching lesson (FRLG+)
  no longer shows your first Pokémon as if it were fighting.

## 0.3.1 (2026-12-28)

Works with app 0.1.0 and later (contract v2).

### Changed
- When the port is already in use the scripting window says what to do, once: usually, choose mGBA
  as the backend in the app's Settings. The other startup messages are plainer too.

## 0.3.0 (2026-12-18)

First release. Works with app 0.1.0 and later (contract v2).
