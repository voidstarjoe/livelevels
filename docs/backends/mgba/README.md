# mGBA backend

A script for the [mGBA](https://mgba.io/) emulator: it reads the game you are playing and
serves it to the app. It only **reads** the game's memory: it never changes the game or your
save.

- **mGBA**: 0.10.5 (tested on Linux; Windows and macOS should work the same way, not tried
  yet).
- **Games**: see [supported games](#supported-games).

The same games are read in [RetroArch](../retroarch/README.md) too, with no script to load: use this
backend if you play in mGBA.

You need your own copy of a supported game: livelevels contains no games and never
downloads any.

## Supported games

The script recognizes a game by its game code and a few texts read from the ROM. The ROMs
below are the ones **checked in the game**, identified by the CRC32 of the whole ROM file
(most ROM managers and `crc32 <file>` show it). A ROM with a different CRC32 is still
accepted when it passes the same checks (e.g. a patch that only changes graphics), but it
has not been tested.

| Game | Edition | CRC32 | Status | Since |
|---|---|---|---|---|
| Pokémon FRLG+ | the latest FRLG+ patch (not updated for years) applied to FireRed (USA) 1.0 | `964763c0` | verified | 0.1.0 |
| Pokémon Emerald | Emerald (USA, Europe) | `1f1c08fb` | verified; the Route 117 Day Care and double battles not checked yet | 0.1.0 |

Not supported yet: vanilla FireRed / LeafGreen, Ruby / Sapphire, other languages, other ROM
hacks. Generations 1 and 2 work differently (no natures, abilities or IVs in the Gen 3
sense) and will need their own analysis in the app.

## Install

1. From the [Releases](https://github.com/voidstarjoe/livelevels/releases), take the latest one
   titled *livelevels mGBA backend* (its title says the oldest app it works with) and
   download `livelevels-mgba-<version>.zip`. Unzip it anywhere, for example in your
   Documents folder. Keep its files together: `livelevels.lua` needs the `livelevels` folder
   next to it.
2. In mGBA, load your game.
3. Open *Tools → Scripting…*, then *File → Load script…* and choose `livelevels.lua`.
4. The scripting window says the script is loaded and, a moment later, which game it detected:

   ```
   18:42:07 livelevels: 0.3.0 loaded. Ready for the app on port 8642.
   18:42:07 livelevels: game detected: Pokemon Emerald (AGB-BPEE, profile emerald)
   ```

Next time, *File → Recent scripts* in the same window loads it in one click. mGBA 0.10.5
cannot load a script by itself at startup: load it each time you open mGBA.

**The game must be running.** mGBA 0.10.5 runs scripts only while the game runs: with no
game loaded, or the game paused, the script can't answer the app (the app shows the last
data and reconnects when you play again).

## Connect the desktop app

In its *Settings → Connection*, choose *mGBA* as the backend and press *Apply*: otherwise it starts
the RetroArch one, and the two can't use the same port.

## Connect a phone

From the desktop app: *Settings → Pair*. Or without it:

1. In mGBA's scripting window, type `pair()` in the field at the bottom and press Enter.
2. A page opens in your browser with a QR code for each address of this computer. If the
   browser doesn't open, the scripting window prints the page's address: open it by hand.
3. Scan it with the phone's camera app or from the app ([more](../../app/README.md#connect)).

If the page shows more than one code (e.g. a VPN adds an address), the first one usually
works.

## Settings

The script works without any setting. To change one, copy `livelevels-config.example.lua`
to `livelevels-config.lua` next to `livelevels.lua`, edit it and load the script again:

| Setting | Default | |
|---|---|---|
| `port` | `8642` | the server's port: set the same one in the app (*Settings → Connection*) |
| `lan` | `true` | `false` lets only this computer connect (e.g. on a public network) |
| `server` | `true` | `false` turns the server off |

With `lan = true` anyone on the same network can read your game's data (read-only). On a
network you don't trust, set `lan = false`.

## Troubleshooting

The app can't reach the script:

1. **A game is running in mGBA, not paused**, with `livelevels.lua` loaded.
2. **`lan` is not `false`** in `livelevels-config.lua` (if you have one).
3. **The firewall lets the port through.** On Windows, allow mGBA on private networks when
   asked. On Linux with a firewall (e.g. ufw), allow TCP port 8642 from your network.

The scripting window says **"port 8642 is already in use"**: usually the livelevels app is open
with another backend chosen. In its *Settings → Connection* choose *mGBA*, press *Apply*, then load
the script again. Otherwise a second mGBA or another program has the port: close it, or change
`port` in [the settings](#settings).

The scripting window says **"no matching profile"**: the game is not one of the
[supported games](#supported-games).

More in the [FAQ](../../faq.md).

## Away from home

Use a personal VPN between phone and computer (see the [FAQ](../../faq.md#can-i-use-it-away-from-home)).
Don't open the port on your router: the script's server has no encryption and no password,
and it runs inside mGBA.
