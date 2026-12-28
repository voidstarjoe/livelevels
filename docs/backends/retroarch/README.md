# RetroArch backend

Reads the game you are playing in [RetroArch](https://www.retroarch.com/) and serves it to the
app. It comes with the desktop app, which starts and closes it by itself. It only **reads** the
game's memory: it never changes the game or your save.

You need your own copy of a supported game: livelevels contains no games and never downloads
any.

## Supported games

| Game | Edition | Core | Status |
|---|---|---|---|
| Pokémon FRLG+ | the latest FRLG+ patch applied to FireRed (USA) 1.0 (CRC32 `964763c0`) | mGBA | party, PC and single battles checked in the game; double battles and the Day Cares not yet |
| Pokémon Emerald | USA, Europe (CRC32 `1f1c08fb`) | mGBA | party, PC and single battles checked in the game; double battles and the Day Care not yet |
| Pokémon White | USA, Europe (game code `IRAO`) | melonDS DS, 1.4.0 or later | party, PC, single battles, battles beside an ally and the Day Care checked in the game; triple and rotation battles and eggs not supported yet |

A ROM with another CRC32 is still read when it passes the same checks (e.g. a patch that only
changes graphics), but it has not been tested. Zipped ROMs work.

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

## Security

- **livelevels** only reads, but anyone on your network can read your game's data from it.
- **RetroArch's Network Commands** are wider: RetroArch accepts them from the whole network, not only
  from this computer, without a password, and some of them **change** the game (e.g. writing to its
  memory). livelevels never sends those, but another device could.

At home this is usually fine. Elsewhere, or to be safe, block RetroArch's port to other devices:
livelevels keeps working, because it talks to RetroArch from the same computer.

- **Linux** with ufw: `sudo ufw deny 55355/udp`.
- **Windows**: when the firewall asks about RetroArch, don't allow it (allow livelevels, for the phone).

On a network you don't trust, turn *Network Commands* off when you don't use livelevels.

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
