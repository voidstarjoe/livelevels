# livelevels app: release notes

What changed in each release of the app (Android APK, desktop, web page). The notes for the
next release collect under "Unreleased"; at release time that heading becomes the version and
its text goes into the GitHub release. Backends have their own notes (e.g.
`backends/mgba/CHANGELOG.md`).

## 0.5.0 (2027-01-01)

**The Atlas, and a new grade**: every species of your game, how to train it and why; and for each of your
Pokémon, how many of its species it is better than.

Update the phone and the computer. If you play in mGBA, update its script too (0.4.0), so that the moves
taught by people in the game are counted.

### New
- **Atlas**: every species of your game, also when you are not playing. A list to search, order and filter, and
  a page for each species: how it compares with the other final forms, which two stats are worth training and
  why, EVs, IVs and natures, its moves by strength, damage taken, evolutions, Abilities. Tap an underlined
  number to see what it means. [How it works](https://github.com/voidstarjoe/livelevels/blob/master/docs/app/atlas.md).
  - Phones: it is in the bar at the bottom.
  - Computer: the list and the species side by side; ↑ and ↓ go through the list.
- **A new grade**, for your Pokémon and the wild ones: how many of its species it is better than ("92%, B").
  [How it works](https://github.com/voidstarjoe/livelevels/blob/master/docs/app/grading.md).
  - Phones: the percentage is in the middle of the IV chart. If you prefer the letter, or both: *Settings → In
    the middle of the IV chart*.
  - Computer: at the top right of a Pokémon's page, and of the wild ones in the VS view.
- **A new analysis**: which two stats to train, what its nature does for the grade, which IV holds it back the
  most, how much each IV counts, how hard it hits and how much it resists, now and once trained.
  - Phones: the short one in *Quick Analysis*, the rest on the card's back.
- **Eevee and the like** are judged as the form they are best as, or as the one you choose for each of them, with the
  `▾` beside the form's name. A Wurmple is judged as the one it will be, Beautifly or Dustox, decided at birth like the gender
  some evolutions need.
- **Natures in color**, by how much they suit the Pokémon: from red to green, purple the best.
- **A tap on a Pokémon's name** opens its species in the Atlas.
- **Safari Zone** (FRLG+): in battle and on the wild Pokémon's card, the chance to catch it and that it flees, now and after a
  Rock or a Bait, which throw is the best, and how long it stays angry or eating. It needs the mGBA script 0.4.0, if you use that one.

### Changed
- The grades are not the ones of before: the scale is another. The PC's list orders and filters by the new
  one; its Nature filter is now *best*, *helps*, *doesn't help*.
- Phones: *Games* and *Settings* are in the menu under the three dots, at the top right.
- Phones: the analysis starts open on a wild Pokémon's card too.
- Phones: a trainer's Pokémon no longer shows its Hidden Power, as on the computer; if it knows the move, its type and
  power are among the moves.
- Computer: a Pokémon's page is laid out alike for yours, the wild ones and the trainers': nothing moves from one
  to the next.
- Computer: *Games* is at the bottom of the sidebar; the list on the left shows the gender.
- Computer, in battle: *VS* is only in the list on the left, no longer between the two halves too.

### Fixed
- Safari Zone: the Battle screen kept loading. With none of your Pokémon on the field it shows the wild one and
  your name.
- Android 17: the app could not connect to the computer and stayed on "connecting".
- Phones: the party bars on the Battle screen did not mark the Pokémon shown.
- Phones, double battles: the held item was above the EXP bar; on a card's back, all four moves fit without
  scrolling.

## 0.4.0 (2026-12-28)

**RetroArch, with no script to load**: open livelevels on your computer, open your game in
RetroArch, play. Pokémon FRLG+, Emerald and, new, **Pokémon White**.

Update the phone too: Pokémon White needs this version there.

### New
- **RetroArch backend**, inside the desktop app, which starts and closes it by itself. Turn on
  RetroArch's *Network Commands* once ([set up](https://github.com/voidstarjoe/livelevels/blob/master/docs/backends/retroarch/README.md)).
  The mGBA script still works: choose it in *Settings → Backend*. If you had already changed the
  app's settings, it stays on mGBA until you choose RetroArch there.
- **Pokémon White** (US), the first Gen 5 game: physical or special decided by each move, forms and
  females with their own icon, the day a Pokémon was met.
- **Hidden Abilities** are marked *Hidden*, which the game itself doesn't say, on wild Pokémon too.
  The PC has a filter for them (Gen 5).
- **Battles beside an ally** and against two trainers: every team is shown, your ally's next to yours.
- **Pair a phone from the desktop app**: *Settings → Pair* shows the QR code, with any backend.
- While nothing is connected, the desktop app shows the steps to follow; when a game can't be read, the
  app says why.
- Settings, *Show attack category*: physical or special in the tables of moves.

### Changed
- **Desktop battles**, tidied up: the opponent's card is laid out as yours; stat stages are drawn as on
  the phone, and only in the VS view; under them a small table that a click changes (IVs, EVs,
  damage taken); charts equally tall. In the list, each team is under its trainer's name.
- **Phone, double battles**: a tap on the small table under the stages changes it (IVs, EVs, damage taken).
- Double battles against wild Pokémon: each one's grade is at its top right.
- A paralyzed Pokémon on the field shows the Speed it really has, in red. Desktop: the mouse over a status
  badge says what it does.
- Desktop: a wild Pokémon's page is laid out as your own ones'.
- Desktop: *Damage taken* has a spoke for each type; the mouse over a point names the type.
- Desktop: a hand and a faint light show what can be clicked. The first window takes half the screen, then
  opens as you left it.
- A fainted Pokémon keeps its colors in its full card, to be read easily.

### Fixed
- Windows between 760 and 900 px wide mixed the phone and the desktop layout: now they have the phone's.
- Desktop: texts that covered each other or were cut in low or narrow windows.
- Desktop: with nothing connected, the PC's search bar no longer shows with the connection panel.
- Desktop: *Default battle chart (you)* lists only the charts that exist there.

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
