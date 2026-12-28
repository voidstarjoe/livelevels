# RetroArch backend

Reads the game you are playing in [RetroArch](https://www.retroarch.com/) and serves it to the
app. It comes with the desktop app, which starts and closes it by itself. It only **reads** the
game's memory: it never changes the game or your save.

You need your own copy of a supported game: livelevels contains no games and never downloads
any.

## Supported games

| Game | Edition | Core | Status |
|---|---|---|---|
| Pokémon FRLG+ | the latest FRLG+ patch applied to FireRed (USA) 1.0 (CRC32 `964763c0`) | mGBA | party, PC and single battles checked in the game; double battles and the Day Cares not checked in RetroArch yet |
| Pokémon Emerald | USA, Europe (CRC32 `1f1c08fb`) | mGBA | not tried in RetroArch yet |
| Pokémon White | USA, Europe (game code `IRAO`) | melonDS DS, 1.4.0 or later | party, PC, single battles, battles beside an ally and the Day Care checked in the game; triple and rotation battles and eggs not supported yet |

If you already play Pokémon FRLG+ or Emerald in the mGBA emulator, the
[mGBA backend](../mgba/README.md) reads them there. To go on with the same game in RetroArch, copy
your save (keep the original):

1. Start the game once in RetroArch and close it: it creates the save's folder.
2. Copy `<ROM name>.sav` from mGBA's folder over `<ROM name>.srm` in RetroArch's *saves* folder
   (in its `mGBA` subfolder, if saves are sorted by core), with the game closed.

From then on the two saves are separate.

## Set up

Once:

1. [Install the desktop app](../../app/README.md#install) (Linux or Windows).
2. In RetroArch, turn on *Settings → Network → Network Commands*. If it isn't there, first turn on
   *Settings → User Interface → Show Advanced Settings*.
3. In RetroArch, install or update the game's core (*Main Menu → Online Updater*): see the table
   above.

Then, each time, in any order: open livelevels, open RetroArch, start your game.

RetroArch and the app must run on the same computer. For Pokémon White the app reads names, icons
and tables from your ROM file, which it finds through RetroArch's history.

## Connect a phone

In the desktop app: *Settings → Pair*, then scan the QR code with the phone's camera app or
from the app ([more](../../app/README.md#connect)). Keep livelevels open on the computer while you
use the phone: closing it closes the backend too.

If there is more than one code (e.g. a VPN adds an address), the first one usually works.

## Settings

In the app, *Settings → Connection*:

- **Backend port**: 8642. If another program uses it, choose another one: the backend starts
  again on it, and the phone needs the same (pair it again).
- **Host address**: empty for this computer. With another computer's address the app starts
  nothing here and connects to the livelevels running there.

RetroArch's own port for the network commands (55355) must stay as it is.

Anyone on the same network can read your game's data (read-only).

## Troubleshooting

**The app is connected to mGBA instead**

- The mGBA script is already on the same port, and *Settings → Connection* says so. Close mGBA (the
  app then moves to RetroArch by itself), or choose another *Backend port* and press *Apply*.

**The app keeps waiting for RetroArch**

- *Network Commands* is on, and RetroArch was opened after turning it on or shows it as on.
- With VSync on, on some systems (seen on KDE with Wayland) RetroArch stops while its window is
  hidden, and so do the data: turn off *Settings → Video → Synchronization → Vertical Sync*.
- *Settings → User Interface → Pause Content When Not Active* off, or the game stops while you
  look at the app.

**"Game not supported"**

- The game is in the table above, and runs on the core written there, at that version or later.

**The phone can't connect**

- The computer's firewall lets the port through. On Windows, allow livelevels on private networks
  when asked. On Linux with a firewall (e.g. ufw), allow TCP port 8642 from your network.

More in the [FAQ](../../faq.md).
