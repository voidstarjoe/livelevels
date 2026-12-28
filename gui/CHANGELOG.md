# livelevels app: release notes

What changed in each release of the app (Android APK, desktop, web page). The notes for the
next release collect under "Unreleased"; at release time that heading becomes the version and
its text goes into the GitHub release. Backends have their own notes (e.g.
`backends/mgba/CHANGELOG.md`).

## Unreleased

### New
- Desktop: **RetroArch without setup steps**: the app starts and closes the RetroArch backend by itself.
  Settings, *Backend*: RetroArch, mGBA (the script, as before) or another one. If you already
  changed the app's settings it stays on mGBA; otherwise, to use mGBA, choose it there.
- Desktop: while nothing is connected, the steps to follow for the chosen backend.
- Desktop: *Settings → Pair* shows the QR code that connects a phone, also with the mGBA script.
- The app says when RetroArch isn't connected, and why a game can't be read.
- Desktop: Settings says when another backend than the chosen one is using the port.
- **Pokémon FRLG+ and Pokémon Emerald in RetroArch** (mGBA core), without loading a script; the mGBA
  script still works.
- Works with **Pokémon White** (US), through the new RetroArch backend: physical or special
  decided by each move, forms with their name, icon and stats, females that
  look different, and in the Details the day a Pokémon was met.
- **Hidden Abilities** are marked *Hidden*, which the game itself doesn't say: in every card, and in battle
  for a wild Pokémon too. The PC has a filter for them (games from Gen 5 on).
- Settings, *Show attack category*: physical or special in every table of moves. On from Gen 4
  (each move has its own), off in Gen 3 (the type says it); your choice is kept per generation.
- Double battles against wild Pokémon (White's dark grass): each one's overall grade at its top
  right, to pick which one to catch.
- Double battles beside an ally (White): their Pokémon next to yours on the field, with moves,
  stages and damage taken as a trainer's; their team in the desktop's list under their name,
  on the phone a swipe away, on their side. Against two trainers, both teams.
- Phone, double battles: a tap on the small table under the stages changes it, as on the desktop:
  IVs, EVs and damage taken (yours), IVs and damage taken (wild ones), damage taken (a
  trainer's, an ally's). The first one shown is Settings' *Default battle chart*.
- Phone, a side with two teams (an ally, two trainers): a tab at each edge, one per team; a swipe
  goes through each one's team on its own side.

### Changed
- Settings: *Apply* can be pressed only when something in *Connection* changed.
- Phone, double battles: the arrow that turns a card is at the middle of its bottom, as in single
  battles.
- Desktop: an empty PC says so at the middle of the page in narrower windows too.
- Desktop, the list in a battle: the opponent's team is under the trainer's name (or *Wild*), a
  second trainer's under theirs; VS is the symbol alone, at the middle. Where
  a side doesn't fit in its half, every team has two Pokémon per row and the list is wider.
- Desktop: the small HP and EXP bars in the party's list move like the big ones; in a battle
  its rows are as tall as out of it, unless both teams don't fit.
- A paralyzed Pokémon on the field shows the Speed it really has (a quarter), in red.
- Desktop: the mouse over a status badge (PAR, BRN…) says what the status does.
- A fainted Pokémon is grey in the Battle screen on the desktop too; its full card in the Party
  screen now keeps its colors, to be read easily.
- Desktop: the stat stages are drawn as on the phone, a row per stat, the values of raised stats
  green and of lowered ones red.
- Desktop, double battles: under the moves the stages and a chart side by side, yours and wild
  ones' change with a click as in single battles, a trainer's shows the damage taken.
  In a window narrow and high (a tablet upright) the chart is a small table: IVs, EVs, or the
  types it is weak to and resists.
- Desktop: the *Damage taken* chart has a spoke for each type; the mouse over a point also names the
  type, e.g. *ELE × .5*.
- Desktop: *Damage taken* names the types without a background, the types' labels are all equally
  wide, and in a battle the moves keep the room of four, so nothing under them shifts.
- Phone: the red dot of a Pokémon on the field is at its icon's top left, as on the desktop.
- Desktop: a wild Pokémon's page is laid out as your own ones': Potential, Training (with the
  suggested EVs and its growth) and Battle.
- Desktop: in a battle the page of a Pokémon on the field has the red dot at its icon, as in the list.
- Desktop, single battles in wide windows: the charts are all equally tall.
- Desktop, single battles: under your Pokémon's stat stages a small table with its IVs, a click for
  the EVs, then the damage taken; in narrower windows under a wild one's too:
  the damage taken, a click for the IVs (where the window is high enough).
- On a computer: the pointer is the arrow, a hand over what can be clicked, never the text cursor over
  plain text; a faint light shows what a click takes (a card, a chart, a small table, a button).
- Desktop app: at its first start the window takes half the screen's width and its whole height,
  instead of the whole screen; then it opens as you left it, as before.
- Desktop: during a battle the sidebar's ball glows red, as on the phone.
- Desktop, single battles: the opponent's card has the same layout as yours under the HP bar.
- Desktop, single battles in narrower windows: the HP and EXP bars take the whole width; a wild
  Pokémon's verdict is above them, its words at the left of the grade.
- Desktop, single battles: the stat stages are as wide as the moves table above them.
- Desktop: in a battle a Pokémon's page no longer shows the stat stages: they are in the VS view.
- Desktop: the sections one under the other (narrower windows) are all equally tall.
- On a computer (desktop app or browser, any window size) Settings no longer offers the lighter
  animations: they are for slower phones.
- Settings: the connection's state after *Status:*, e.g. *Not connected* or, on a computer,
  *Connected to* the emulator.
- Phone: the analysis writes → instead of ->, as on the desktop.

### Fixed
- Desktop: with no host connected (or no game running), the PC's search bar and the Day Care's
  message no longer show together with the connection panel.
- Desktop: Settings, *Default battle chart (you)* lists the charts that exist there: IVs, EVs,
  Damage Taken.
- Desktop: in a low window the growth's text no longer covers the Details; the names of moves are
  no longer cut in narrower windows.
- Windows between 760 and 900 px wide: the phone layout, whole (the bottom bar, one card at a time),
  instead of a mix with the desktop one.

## 0.3.0 (2026-12-23)

### New
- **Desktop layout**, in windows at least 900 px wide (browser and desktop app): a sidebar
  (Party, PC, Day Care, Games, Settings; icons only, with names, or hidden), the list of
  Pokémon and, beside it, the full page of the one you pick.
  - A Pokémon's page shows everything at once, nothing to tap or turn: IVs, EVs and damage
    taken charts, analysis, stats, moves, details. In narrower windows its sections stack.
  - In battle the list holds your team, VS and the opponent's team. VS shows the field: every
    Pokémon on it with its moves, stat stages and charts.
  - PC: the list with search, Sort and Filter beside the Pokémon's page.
  - ↑ and ↓ move through the lists.
  - Damage taken chart: point at a dot to read its multiplier.
- **Desktop packages**: AppImage and tar.gz for Linux, zip for Windows (not tested). On Linux
  the app adds itself to the applications menu.

Phones, and windows narrower than 900 px, keep the layout they had.

### Changed
- Damage taken chart, on phones too: the dots go from green (less damage) through yellow to red
  (more damage). They were the other way round.

### Fixed
- Battle screen in a wide but low window: your Pokémon's stat stages no longer cover its HP and
  EXP bars.

## 0.2.0 (2026-12-19)

### New
- **Damage taken**: a radar of what every attacking type does to a Pokémon (one point per type,
  from immune at the center to ×4 on the outer ring; dots where it is not ×1). It replaces the
  empty IV chart on a trainer's Pokémon, and it is one tap away everywhere else.
- **Tap the chart to cycle**: your Pokémon go IVs → EVs → Damage taken; wild Pokémon go IVs →
  Damage taken. On the Battle screen your Pokémon have four steps (IVs, EVs, Damage taken with
  the EVs, Damage taken with the IVs), the row under the stat stages following along.
- **Settings → Default battle chart (you)** and **(wild)**: the chart your Pokémon and a wild
  one start on at every battle.
- **Settings → Show base stats**: a Base row (with the total) in the cards' stats table.

### Changed
- Battle screen: tapping a Pokémon in a party bar swipes that half to it (tap its card to open
  it on the Party screen).
- Party bars: the icons are grouped in the middle instead of spread out.
- Double battles: the EVs under the stat stages show their total, as in single battles.
- Party screen in battle: the small arrows between the rows bounce gently.
- Stat stages: a bar from one zero line to the stage, with the stage written at its end, in
  place of the small squares; stats still at 0 are dimmed.
- A trainer's Pokémon: the back of its card shows only the moves (no Details).

### Fixed
- Settings: the drop-down menus all have the same width.
- In battle, the "IVs" total could drift away from its chart when the Analysis was closed.

## 0.1.0 (2026-12-18)

First release.
