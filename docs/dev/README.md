# For developers

## Layout

| Folder | What |
|---|---|
| `backends/mgba/` | the mGBA backend: `livelevels.lua` (entry point), `livelevels/` (modules: game detection, one data-only profile per ROM, the Gen 3 decoding, the DTOs, the HTTP/SSE server), `tests/`, `tools/` |
| `backends/retroarch/` | the RetroArch backend, in Go: `internal/retroarch` (the network commands), `internal/gen3` and `internal/gen5` (one engine each: the Pokémon structures, the ROM's tables, the live state), `internal/nds` (DS ROM files), `internal/contract` (the messages), `internal/server` (HTTP/SSE), `internal/pair` (the pairing page) |
| `gui/` | the app's pages (`resources/`: HTML, CSS, JS modules, i18n), the Neutralinojs desktop shell, `tests/` |
| `mobile/` | the Android app (Capacitor), wrapping `gui/resources` |
| `docs/` | the [documentation](../README.md); `docs/dev/` the [contract](#the-contract-v2) between backend and app, with examples |
| `tools/` | GUI and contract tools: `explain.mjs` (render a snapshot as text), `serve-gui.mjs`, `preview/` (screenshots of the GUI without mGBA) |

The backend only reads the game and publishes **facts** (IVs, EVs, stats, battle state,
ROM tables); everything derived (grades, analysis, projections) is computed by the app.

## Tools

Everything goes through [mise](https://mise.jdx.dev/) and the project's `mise.toml`
(nothing global):

| Task | |
|---|---|
| `mise run test` | all offline tests: the mGBA backend (Lua) and its script as mGBA loads it, the RetroArch backend (Go), the app (Node) |
| `mise run fixture` | rebuild the backend's test data from a save and its ROM (`LIVELEVELS_SAV`, `LIVELEVELS_ROM`; kept out of git) |
| `mise run profiles` | copy the Gen 3 profiles into the RetroArch backend, after changing one |
| `mise run retroarch` | run the RetroArch backend alone (to use the app in a browser) |
| `mise run gui-web` / `gui-lan` | serve the app to a browser on this computer / on the network |
| `mise run gui-setup`, `gui` | the desktop shell (`gui` builds the RetroArch backend, which it starts) |
| `mise run app-setup`, `app` | Android SDK, then build the APK and copy it to a phone (adb) |
| `mise run explain` | the latest snapshot as text, with the app's own logic |

Each backend has its own notes: [mGBA](../../backends/mgba/README.md) (adding a game, mGBA
0.10.5's quirks) and [RetroArch](../../backends/retroarch/README.md) (its limits, the game's
memory, tests with your own files).

**Keep this page true**: a change to the contract, the layout or the tools updates its text in
the same commit. It describes how things are, not how they came to be: what changed and when
is in the release notes (`CHANGELOG.md`) and in git.

## Releasing

The app and each backend are versioned and released separately; what ties them is the
contract's version ([table](../app/README.md#versions)).

| | App | mGBA backend |
|---|---|---|
| Version | `version` in `gui/package.json`, the same in `gui/neutralino.config.json` (Android's `versionName`; `versionCode` = major × 10000 + minor × 100 + patch) | `VERSION` in `backends/mgba/livelevels.lua` |
| Tag | `v0.1.0` | `mgba-v0.3.0` |
| Release title | `livelevels app 0.1.0` | `livelevels mGBA backend 0.3.0, for app 0.1.0 and later` |
| Files | `livelevels-0.1.0.apk`, `livelevels-0.1.0-linux-x64.AppImage` with its `.zsync`, `livelevels-0.1.0-linux-x64.tar.gz`, `livelevels-0.1.0-windows-x64.zip` | `livelevels-mgba-0.3.0.zip` |
| *Latest* on GitHub | yes | no (the page keeps showing the app) |

Obtainium follows the repository's releases: the backends' have no APK and are skipped
(and the app's guide suggests a title filter `^livelevels app `). Keep the app's titles
starting with `livelevels app `.

`mise run release` (or `mise run release -- app` / `-- desktop` / `-- mgba`) runs the tests and
writes the files into `dist/`. It refuses to run with uncommitted changes in the code.

The RetroArch backend is released inside the desktop packages, with the app's version: no tag or
file of its own (its `CHANGELOG.md` goes into the app's notes).

The desktop packages are made by `tools/desktop.sh` (`-- app` includes them, `-- desktop` makes
them alone) from Neutralinojs' prebuilt binaries (`mise run gui-setup`); the first run downloads
appimagetool, at a pinned version. WebKitGTK and WebView2 are the system's. The AppImage says
where to find its updates (the `.zsync` of the latest release): attach that file too. The app
keeps its data in the user's folder (`~/.local/share/io.github.voidstarjoe.livelevels`,
`%APPDATA%` on Windows).

### The release key

The APK is signed with a key that must never change: Android installs an update only when
it is signed by the same key as the installed app. Make it once, keep it out of git, and
keep a backup somewhere safe (losing it means users must uninstall and reinstall).

```
mise exec -- keytool -genkeypair -keystore mobile/.keystore/release.jks -alias livelevels \
  -keyalg RSA -keysize 4096 -validity 36500 -dname "CN=livelevels"
```

Then `mobile/.keystore/release.properties` (the folder is git-ignored):

```
storeFile=release.jks
storePassword=<the keystore password>
keyAlias=livelevels
keyPassword=<the key password>
```

## Writing a backend

A backend is anything that reads a running Pokémon game and serves it to the app following
the [contract](#the-contract-v2): an emulator script (like the [mGBA one](../../backends/mgba/)),
a program reading an emulator's memory from outside (like the [RetroArch one](../../backends/retroarch/)), a tool reading a save file, or a game rebuilt to serve the
contract itself. The app doesn't know or care which.

### What it must do

- **Serve HTTP** on a port (8642 by default) reachable from the phone, with the endpoints of
  the contract's [Transport](#transport): the live snapshot as Server-Sent Events
  (`/events`), the game's static data (`/catalog`), the PC boxes (`/box/<n>`), the menu icons
  (`/icon/<id>`). Every response carries `Access-Control-Allow-Origin: *`.
- **Publish facts, not opinions.** IVs, EVs, stats, moves, battle state, the game's tables:
  the app computes grades, analysis and projections itself, the same way for every backend.
- **Describe the game's rules** (`game.rules`: EV caps, the physical/special split, what
  hatching and time-based evolutions depend on), so the app doesn't assume one game.
- **Identify the ROM and the save** (`game.romId`, `game.family`, `save.id`): the app keeps
  data per game with them.
- **Only read.** A backend never writes to the game or to the save.
- **Never ship game data.** Names, icons and tables are read from the user's own ROM at
  runtime.

### Nice to have

- A **pairing page** (`/pair`) with a QR code holding `livelevels://connect?host=…&port=…`
  (contract: [Pairing](#pairing)).
- Debug logs of the snapshots, to check what the user saw (the mGBA backend writes
  `livelevels-live.json` and friends; `mise run explain` renders them with the app's logic).


### Adding it here

A new backend gets its folder in `backends/<name>/`, its user page in
`docs/backends/<name>/` (install, settings, supported games) and a row in the README's
*Supported today* table.

The contract has a version (`v`): new fields keep it, a changed or removed field raises it,
and the app then tells the user which side to update ([Versioning](#versioning)).

## The contract (v2)

The contract between a **backend** (something that reads a running Pokémon game) and the
**GUI**. The GUI knows only this contract: nothing about emulators,
RAM addresses or ROMs.

Principles:

- **The backend publishes facts, the GUI derives everything else.** Facts are values read from
  the game (IVs, EVs, level, stats, stat stages…) and data the game needs to interpret them
  (species base stats, names, abilities, evolutions, EXP thresholds), because ROM hacks can
  change them. Grades, analysis, stat projections, EXP percentages, Hidden Power are computed
  by the GUI.
- **Game rules are explicit.** Anything that differs between games or hacks (EV cap per stat,
  physical/special split…) travels in `game.rules`; the GUI never hardcodes it.
- **Full snapshots of the live state.** Every message carries the whole *live* state (party,
  battle…). It is a few KB, so there is no delta logic to get wrong.
- **Static and slow data apart, fetched once.** The ROM's data (catalog, icons) never changes
  for a ROM: the GUI fetches it once per `game.romId` and keeps it. The PC boxes change
  rarely: the snapshot lists one hash per box and the GUI fetches only the boxes whose hash
  differs from the copy it keeps (`game.family` + `save.id` + box). The GUI can then also show the kept data
  while the backend is not running.

### Transport

The backend runs an HTTP server. To be reachable from another device (a phone) it listens on
the network, not only on `127.0.0.1` (the mGBA backend does by default: see
[its settings](../backends/mgba/README.md#settings)). The port is configurable on both sides;
default **8642**, the app's default.
The GUI finds the backend on `127.0.0.1`, or, when the page was served over the network,
on the host the page came from.

| Endpoint | Response |
|---|---|
| `GET /events` | `text/event-stream` ([Server-Sent Events](https://html.spec.whatwg.org/multipage/server-sent-events.html)). One `snapshot` event right after connecting, then one per state change. A comment line (`: ping`) every 15 s keeps the connection alive. |
| `GET /snapshot` | The latest snapshot as `application/json` (debugging, `curl`). |
| `GET /catalog` | The ROM's whole [catalog](#catalog) as `application/json`. 503 while no supported game is loaded. |
| `GET /box/<n>` | PC box `n` (0-based, below the number of box hashes in the snapshot) as `application/json` (see [Box](#box)). 404 for no such box or while the PC data is not readable, 503 while no supported game is loaded. |
| `GET /pair` | The phone pairing page (`text/html`, for a person, not the GUI): one QR code per LAN address of the PC (see [Pairing](#pairing)). |
| `GET /icon/<speciesId>`, `GET /icon/egg` | The species' menu icon (or a Mon's `icon`: a form's, a female's) as `application/json` (see [Icon](#icon)). 404 for an unknown species, 503 while no supported game is loaded. |
| `GET /icon/item` | The mark the game draws over the icon of a Pokémon holding an item (8×8, same format). 404 if the profile doesn't know it. |

All responses carry `Access-Control-Allow-Origin: *` and `Cache-Control: no-cache`.

SSE framing of a snapshot:

```
event: snapshot
id: 42
data: {"type":"snapshot","v":2,"seq":42,...}

```

The JSON is on a single `data:` line (no newlines inside). `EventSource` reconnects by
itself, so the GUI survives emulator restarts.

### Pairing

A phone app finds the backend through a link, shown as a QR code by `GET /pair`
(mGBA backend: type `pair()` in the scripting console to open it; RetroArch one: its address is
printed at the start, `-pair` opens it; the two pages look the same, and a test keeps them so;
the desktop app shows them in a panel, *Settings → Pair*):

```
livelevels://connect?host=<IPv4>&port=<port>
```

The phone's camera app opens the livelevels app with it (the app registers the `livelevels` scheme),
and the app's own scanner reads the same text. Unknown query parameters are ignored, so
more (e.g. a pairing token) can be added later. Example QR:
[`examples/pair-qr.svg`](examples/pair-qr.svg) (`192.168.1.20`, port 8642), or, with the same
text drawn by the other backend's encoder,
[`examples/pair-qr-retroarch.svg`](examples/pair-qr-retroarch.svg).

### Versioning

- `v` is the contract version (an integer).
- **Same version**: fields may be *added*. Consumers must ignore fields they do not know.
- **New version**: a field is removed, renamed, or changes meaning or type.
- A GUI that receives an unknown `v` shows an "incompatible backend" message instead of
  guessing.

### Conventions

- **Stat keys**: `hp`, `atk`, `def`, `spe`, `spa`, `spd`. Every per-stat value is an object with
  these keys (never a positional array). Battle-only stats add `acc` and `eva`.
- **IDs** are the game's internal numbers (species, ability, type, item, nature). Names come
  from the [catalog](#catalog) (read from the ROM, so in the game's language) except for natures, whose
  names are fixed and translated by the GUI.
- `null` means "unknown / not applicable"; a missing field means "this backend does not
  provide it" (treat the same way).
- Party/box `slot` is 1-based, as shown in the game.

### Message: `snapshot`

| Field | Type | Meaning |
|---|---|---|
| `type` | `"snapshot"` | |
| `v` | int | contract version (2) |
| `seq` | int | increases by 1 per message; resets when the backend restarts |
| `time` | string | ISO 8601 UTC |
| `backend` | object | `name`, `version`, `emulator` (free text, for display/debug) |
| `game` | object | which game and its rules, see below |
| `status` | object | `state`: `"ok"`, `"no-game"`, `"unsupported"`, `"error"`, `"replay"` (the game is replaying past scenes, e.g. FRLG's recap when a save is loaded: the party and PC in memory are not the real ones, so none is sent); `message`: text or null (`"unsupported"`: the game's name, or why it can't be read); `reason`: `"no-emulator"` with `"no-game"` when the backend runs but the emulator doesn't answer it, else missing |
| `party` | Mon[] | the player's party |
| `opponent` | object | `lastBattle` (bool: data from a finished battle), `party`: Mon[] |
| `battle` | Battle or null | null when not in battle |
| `save` | object or null | the save being played: `id`, `playerName`, `playerFemale` (bool: the player's character is a girl; the game writes the name in red), `trainerId` (the ID number the game shows, for display only). null before a game is started. `id` is opaque to the GUI: chosen by the backend, unique within `game.family` (FRLG+: the player's trainer ID, 8 hex digits: TID + SID; games with 16-bit IDs and no SID would add the player's name). `game.family` + `save.id` identify a game for the GUI (its kept data: boxes, last snapshot) |
| `daycare` | Daycare[] or null | the Day Cares holding Pokémon (see [Day Care](#day-care)); empty when nobody is there, null if not readable or the game has none |
| `eggSteps` | int or null | the eggs' step counter (0–255, shared by every egg): each egg in the party loses one egg cycle (its `friendship`) when it reaches 255 (one step later it starts again from 0); an egg whose cycles are at 0 hatches at that moment. null if not readable |
| `boxes` | object or null | PC boxes: `current` (0-based: the box last opened in the PC), `hashes` (one string per box, so its length is the number of boxes: 14 in Gen 3, 24 in Gen 5; a hash changes when the box's Pokémon or name change). null if the PC data is not readable yet |

When `status.state` is not `"ok"`, the other state fields may be empty or missing.

#### `game`

| Field | Meaning |
|---|---|
| `code` | cartridge game code, e.g. `AGB-BPRE` |
| `romId` | identity of the ROM: its CRC32 as 8 hex digits (a hash with an `h` prefix if the emulator can't give it). Keys the catalog and the icons |
| `profile` | backend profile that recognized the ROM, e.g. `frlgplus`, `firered-us-1.0`, `emerald-us` |
| `family` | the game the saves belong to, e.g. `frlgplus`: the same across versions of a ROM (a new release changes `romId`, maybe `profile`, not `family`). With `save.id` it identifies a game |
| `name` | display name |
| `generation` | 3, 5 |
| `language` | language of the ROM texts (`en`, …) |
| `rules.ivMax` | 31 |
| `rules.evCapStat` | max EVs per stat (252 in FRLG+, 255 in vanilla Gen 3) |
| `rules.evCapTotal` | 510 |
| `rules.maxLevel` | 100 |
| `rules.physicalSpecial` | `"by-type"` (Gen 1–3: the move's type decides) or `"by-move"` (Gen 4+) |
| `rules.natureBoost` | `[110, 90]`: raised/lowered stat multiplier, in percent |
| `rules.hatchAbilities` | bool: a party Pokémon with Flame Body or Magma Armor makes eggs lose 2 cycles at a time instead of 1 (FRLG+, Emerald; not vanilla FRLG/RS) |
| `rules.hatchLevel` | level of a hatched Pokémon (missing: 5, Gen 3's) |
| `rules.timeEvolutions` | what the game's "day"/"night" friendship evolutions (Espeon, Umbreon) need: `"clock"` (the time of day), `"location"` (FRLG+: outdoors = day, indoors or caves = night), `"none"` (they never happen: vanilla FRLG has no clock), or null if unknown |
| `settings.ivCalc` | FRLG+ Key System "IV Calculation": `"actual"`, `"perfect"`, `"zero"`, or null if unknown |
| `settings.evCalc` | FRLG+ Key System "EV Calculation": `"actual"`, `"zero"`, or null if unknown |

#### Mon

| Field | Type | Meaning |
|---|---|---|
| `slot` | int | position in party/box (1-based) |
| `pid` | int | personality value (identifies the Pokémon; Gen 3: nature = `pid % 25`) |
| `otId` | int | original trainer ID as stored by the game (Gen 3: u32, visible TID in the low 16 bits, secret SID in the high 16 bits). With `pid` it decides shininess |
| `nickname` | string | |
| `speciesId` | int | key into `catalog.species`; a form with stats of its own has its own entry (see `baseSpecies` there) |
| `form` | int | Gen 5: the form's number, 0 = the first (index into the species' `forms`) |
| `icon` | string | Gen 5: the name of its icon, for `GET /icon/<icon>`; missing: `speciesId` |
| `level` | int | |
| `exp` | object | `total`, `levelStart` (EXP needed for the current level), `nextLevel` (for level+1; null at max level) |
| `natureId` | int | 0–24 |
| `abilitySlot` | int | 0 or 1: which entry of the species' `abilities` it has (if the second is 0, the first applies); Gen 5: 2 = the hidden one |
| `abilityId` | int | Gen 5: the ability it has, a key into `catalog.abilities`; when present it wins over `abilitySlot` |
| `ivs`, `evs` | stats | |
| `stats` | stats | stats stored by the game (they change only at level up, PC withdrawal, vitamins…) |
| `hp` | object | `current`, `max` |
| `status` | string or null | non-volatile status: `"slp"`, `"psn"`, `"tox"` (bad poison), `"brn"`, `"frz"`, `"par"`; null = none. Party Pokémon only |
| `sleepTurns` | int | sleep turns left (0 unless `"slp"`). Party Pokémon only |
| `pokerus` | object | `strain` (0 = never infected), `daysLeft` (0 with strain > 0 = cured) |
| `isEgg` | bool | |
| `friendship` | int | 0–255; an egg: the egg cycles left before it hatches (the game keeps them in the same byte), see `eggSteps` |
| `heldItemId` | int | 0 = none; the name is `catalog.items[id]` |
| `moves` | array | the known moves in the game's order (empty slots left out): `{ "id", "pp", "ppMax" }`; `id` is a key into `catalog.moves`, `ppMax` counts the PP Ups used (base + 20% of the base each, up to 3) |
| `origin` | object | `otName` (original trainer's name), `otFemale` (bool: the game writes the name in red), `metLocation` (key into `catalog.locations`), `metLevel` (0 = hatched from an egg), `metDate` (`YYYY-MM-DD` or null; Gen 5), `game` (game of origin: 1 Sapphire, 2 Ruby, 3 Emerald, 4 FireRed, 5 LeafGreen, 7 HeartGold, 8 SoulSilver, 10 Diamond, 11 Pearl, 12 Platinum, 15 Colosseum/XD, 20 White, 21 Black), `ball` (the Poké Ball's item ID, a key into `catalog.items`) |

Box Pokémon have no `stats`, `hp` or `status` (the game does not store them there). Their `level` is
not stored either: the backend derives it from `exp.total` and the species' growth rate.

A slot whose data fails the game's checksum is sent as `{ "slot": n, "invalid": true }` with
no other field (corrupted data, or wrong addresses for this ROM).

#### Battle

| Field | Meaning |
|---|---|
| `kind` | `"wild"` or `"trainer"` |
| `double` | bool |
| `pending` | true while the battle is starting and the Pokémon on the field are not decided yet (`active` may be empty). Once it is false, `active` has the opponent's side; the player's too, except where nobody of theirs fights (Gen 3: the Safari Zone, the old man's catching lesson in FRLG) |
| `active` | array of `{ "side": "player"\|"opponent", "position": 0–3, "slot": int, "hp": {"current","max"}, "stats": stats (atk..spd, before stages), "stages": stats + `acc`, `eva` (−6..+6), "status", "sleepTurns", "moves" (as in Mon, from the battle copy: more current during a battle; its moves can also differ from the party's, e.g. after Transform or Mimic) }` |
| `trainer` | object or null | trainer battles: `id`, `classId`, `className` (e.g. "LEADER"), `name` (e.g. "BROCK"; rivals: the name the player chose); null in wild battles |
| `second` | object or null | another opponent beside the first (optional): `trainer` (as above), `firstSlot` (their Pokémon follow the first one's in `opponent.party`, from this slot) |
| `ally` | object or null | who fights beside the player with Pokémon of their own (optional): `trainer` (as above), `party` (Mon[]), `active` (as above, `side` `"player"`, `slot` into this `party`). `battle.active` holds the player's own Pokémon and the opponents' only |
| `safari` | object, optional | only in a battle of the Safari Zone (Gen 3), once it is not pending: `balls` (Safari Balls left), `catch` and `flee` (the game's factors of the moment, 0–20: the Ball's catch rate is `catch` × 1275 / 100, the chance to flee 5% × `flee` before anger or eating), `catchBase` (the species' own `catch`), `angry` and `eating` (turns left, 0 = not). FRLG's rules: a rock doubles `catch` (20 at most) until the anger ends, a bait halves it for good (3 at least); `flee` counts double when angry, a quarter when eating. Each is null where the backend doesn't read it (Emerald: all of them) |

`slot` points into `party` (player side) or `opponent.party`. Stat stages are battle-only and
reset when a Pokémon leaves the field.

#### Catalog

`GET /catalog`: every species of the ROM (internal IDs 1–411 in Gen 3), the abilities they
use, the item names, the moves, the type chart and the location names. `v` and `romId` as in the snapshot. Built once per ROM by the backend.
`dataVersion` (int) goes up whenever the catalog's content or its reading from the ROM changes
(a new field, a text decoding fix): a GUI that kept a catalog with a lower one fetches it again.

| Field | Meaning |
|---|---|
| `species[id]` | `name`, `baseStats` (stats), `types` (type IDs, 1 or 2), `growthRate` (0–5), `genderRatio` (0 = always male, 254 = always female, 255 = genderless; otherwise female when `pid & 0xFF` < ratio), `nationalDex` (National Pokédex number, null if none), `evYield` (stats, 0–3 each), `abilities` (2 ability IDs, 0 = none), `evolutions` (`{method, param, target}`; method numbers as in the game), `eggCycles` (cycles of 256 steps to hatch its egg), `eggGroups` (2 IDs, the same twice when it has one), `learnset` (`[level, move]` pairs in the game's order), `eggMoves` (move IDs), `machines` (indexes into `machines`: the TMs and HMs it can learn), `tutors` (indexes into `tutors`: the moves people in the game can teach it). Gen 5: 3 `abilities` (the third hidden), `forms` (the forms' names, when it has more than one); forms with data of their own are more entries (IDs from 650), with `form` (its name) and `baseSpecies` |
| `abilities[id]` | `name`, `description` |
| `machines` | the move of each TM and HM, in order (index 0 = TM01; Gen 3: 50 TMs then 8 HMs) |
| `tutors` | the moves taught by people in the game (move tutors), in the backend's order |
| `types` | type names by ID (the same numbers for every game: Gen 3's, where 9 is the unused `???` type; a backend for a game that numbers them otherwise converts them) |
| `items[id]` | item name (as in the game); unused IDs are left out |
| `moves[id]` | `name`, `type` (type ID), `category` (`"physical"`, `"special"`, `"status"`; only where `rules.physicalSpecial` is `"by-move"`), `power` (0 = no damage; 1 = computed by the move, e.g. Hidden Power), `accuracy` (percent; 0 = never misses), `pp` (base PP) |
| `typeChart` | `[attacker, defender, factor]` triplets (type IDs; factor 0, 0.5 or 2); pairs not listed are ×1 |
| `locations[id]` | name of a map section (a Pokémon's `origin.metLocation`) |
| `expMax` | total EXP at Lv.100 for each growth rate, indexed by a species' `growthRate` (0 Medium Fast, 1 Erratic, 2 Fluctuating, 3 Medium Slow, 4 Fast, 5 Slow) |

#### Box

`GET /box/<n>`:

| Field | Meaning |
|---|---|
| `v`, `romId` | as in the snapshot |
| `save` | the save's id (as `save.id` in the snapshot) |
| `index` | 0-based |
| `name` | the box name set in the game |
| `hash` | the same hash the snapshot lists for this box (a GUI keeps it to know when to fetch again) |
| `mons` | Mon[] of the occupied slots (`slot` 1–30), without `stats`, `hp`, `status` |

#### Day Care

One entry per Day Care holding Pokémon (FRLG: `"route5"` keeps one, no eggs; `"fourIsland"`
keeps two and makes eggs; Emerald: `"route117"`, two, makes eggs;
White: `"route3"`, two, no `eggReady` / `eggPid`: a waiting egg is not read yet):

| Field | Meaning |
|---|---|
| `place` | `"route5"`, `"fourIsland"`, `"route117"`, `"route3"` |
| `mons` | Mon[] (`slot` 1–2), without `stats`, `hp`, `status`, **as they will be when taken back**: the game keeps a Pokémon as it was left and adds 1 EXP per step only then (up to the max level's EXP), so `exp` and `level` already include the steps. Plus `steps` (walked since it was left) and `levelLeft` (its level when left; the fee is 100 + 100 per level gained) |
| `eggReady` | a Day Care that makes eggs only: an egg is waiting to be picked up |
| `eggPid` | a Day Care that makes eggs only: the waiting egg's personality (null when there is none). The game decides it when the egg appears: nature, gender, ability slot and shininess are known before the pickup; species, IVs and moves are decided at the pickup |

### Example

[`examples/snapshot-v2.json`](examples/snapshot-v2.json): a snapshot built from a real save
and ROM (party of two, outside a battle; `save.id` and the box hashes are made up).
[`examples/catalog-v2.json`](examples/catalog-v2.json): the catalog entries that snapshot
needs (the real one has every species). [`examples/box-v2.json`](examples/box-v2.json): a box.

A battle fragment (illustrative values):

```json
"battle": {
  "kind": "wild",
  "double": false,
  "pending": false,
  "active": [
    { "side": "player", "position": 0, "slot": 1,
      "hp": { "current": 31, "max": 35 },
      "stats": { "atk": 24, "def": 23, "spe": 25, "spa": 19, "spd": 17 },
      "stages": { "atk": 0, "def": -1, "spe": 0, "spa": 0, "spd": 0, "acc": 0, "eva": 0 },
      "status": null, "sleepTurns": 0 },
    { "side": "opponent", "position": 1, "slot": 1,
      "hp": { "current": 12, "max": 20 },
      "stats": { "atk": 11, "def": 9, "spe": 14, "spa": 8, "spd": 9 },
      "stages": { "atk": -1, "def": 0, "spe": 0, "spa": 0, "spd": 0, "acc": 0, "eva": 0 },
      "status": "par", "sleepTurns": 0 }
  ]
}
```

### Icon

Game graphics are read from the user's ROM by the backend; the GUI never ships them. An icon
never changes for a ROM, so it is not part of the snapshot: the GUI asks for it once per
species and keeps it (keyed by `game.romId`).

```json
{"width": 32, "height": 32,
 "palette": ["#rrggbb", ... 16 colors],
 "pixels": "000...  (width*height hex digits, row by row: palette index per pixel)"}
```

Palette index 0 is transparent. Gen 3: the first frame of the party-menu icon; `item`: the
held-item mark of the party menu (its mail variant is not served).

### Open points

- History (encounters, battles, EV gains…): to record even while no GUI is connected, the
  backend would append events to a log and serve them incrementally (e.g. `GET /log?after=<id>`);
  not designed yet.
- `settings.ivCalc` / `evCalc` stay null until the backend reads the FRLG+ Key System flags
  (backlog).
- GUI → backend commands are not needed yet. If they become needed: a `POST` endpoint, or a
  move to WebSocket, with the same DTOs.
