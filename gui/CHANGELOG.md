# livelevels app: release notes

What changed in each release of the app (Android APK, desktop, web page). The notes for the
next release collect under "Unreleased"; at release time that heading becomes the version and
its text goes into the GitHub release. Backends have their own notes (e.g.
`backends/mgba/CHANGELOG.md`).

## Unreleased

### New
- **Damage taken**: a radar of what every attacking type does to a Pokémon (one point per type,
  from immune at the center to ×4 on the outer ring; dots where it is not ×1). It replaces the
  empty IV chart on a trainer's Pokémon, and it is one tap away everywhere else.
- **Tap the chart to cycle**: your Pokémon go IVs → EVs → Damage taken; wild Pokémon go IVs →
  Damage taken. On the Battle screen your Pokémon have four steps (IVs, EVs, Damage taken with
  the EVs, Damage taken with the IVs), the row under the stat stages following along.
- **Settings → Default chart in battle**: the chart your Pokémon start on at every battle.
- **Settings → Show base stats**: a Base row (with the total) in the cards' stats table.

### Changed
- Battle screen: tapping a Pokémon in a party bar swipes that half to it (tap its card to open
  it on the Party screen).
- Party bars: the icons are grouped in the middle instead of spread out.
- Double battles: the EVs under the stat stages show their total, as in single battles.
- Party screen in battle: the small arrows between the rows bounce gently.

### Fixed
- In battle, the "IVs" total could drift away from its chart when the Analysis was closed.

## 0.1.0 (2026-12-18)

First release.
