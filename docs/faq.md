# FAQ

Questions about a specific backend are on its page too:
[RetroArch](backends/retroarch/README.md#troubleshooting), [mGBA](backends/mgba/README.md#troubleshooting).

## Connecting

### The app says "Cannot reach" the host

Check, in this order:

1. **The backend is running** on the host. RetroArch: the desktop app is open there, it is what runs the
   backend. mGBA: the script is loaded and the game is running, not paused.
2. **The address and port are right** (see [Connect the app](app/README.md#connect)): the port is
   8642 unless you changed it.
3. **The phone can reach the host**: usually, both on the same Wi-Fi network. Guest
   networks and public Wi-Fi often keep devices from seeing each other ("client isolation"),
   even on the same network.
4. **The host's firewall lets the port through.**

Then the backend's own checklist: [RetroArch](backends/retroarch/README.md#troubleshooting),
[mGBA](backends/mgba/README.md#troubleshooting).

### Can I use it away from home?

The phone only needs to reach the host's address and port, so yes, through a **personal
VPN** such as [Tailscale](https://tailscale.com/) or WireGuard on your home router: phone and
host then see each other as if they were on the same network, encrypted, without opening
anything to the internet. The pairing page shows a QR code for the VPN's
address too.

**Don't** open the port on your router to reach it over the internet:

- it often can't work anyway (many providers share one public address among customers, and
  home addresses change);
- the connection is plain HTTP, without encryption or password: anyone who finds the port
  can read your game's data;
- the backends are not built to face the internet: the bots that scan it all day would hit
  them.

### I changed the port

Set the same port in the app: *Settings → Connection → Backend port*, then *Apply*.

## Games

### "Game not supported"

Each backend lists the games it supports: [RetroArch](backends/retroarch/README.md#supported-games),
[mGBA](backends/mgba/README.md#supported-games). Another game,
another language or another ROM hack is not supported yet, even when it looks the same.

### My ROM has a different CRC32 from the list

If the backend detects it, it reads it the same way: the list only says which ROM files
were checked in the game. If something looks wrong, please open an issue with the CRC32.

### Does it change my game or my save?

No. Backends only read the game: they never write to it or to the save file. (RetroArch's *Network
Commands*, which its backend needs, let other devices on your network do more:
[how to close them](backends/retroarch/README.md#security).)

## Data

### Do I have to keep the game open to see my Pokémon?

No. The app keeps the last data of every game it has seen, PC boxes included: you can look
at them later. They update the next time you play.

### Does it send my data anywhere?

No. The app talks only to the backend on your computer, over your network, and keeps what it has read on
the device. No account, no ads, no statistics. On Android it asks for the camera only to scan the QR code.

### The PC is empty / "PC data not available"

The app reads the PC boxes while you play. Play once with the app connected and they show
up.

### Some stats differ from what the game shows later

In FRLG+, the Key System menu's *IV Calculation* and *EV Calculation* options change how the
game computes stats. The app shows the stats the game stored for your party as they are,
but the ones it computes itself (the *Pending* and *Next Lv.* rows, the stats of Pokémon in
the PC or at the Day Care) assume the default options.

## Grades

### How are the grades computed?

See [Grades and analysis](app/grading.md) for a Pokémon of yours, [The Atlas](app/atlas.md) for the species.

### Why does it suggest those two stats?

They come from the species' base stats and from the moves it can learn in **your game**, so the same species
can be told to train differently in two games ([the rules](app/atlas.md#the-two-stats-to-train)). It is a
measure, not an order: support moves, Abilities and the rest of your team are up to you.

### Some Pokémon got another grade after an update

App 0.5.0 changed how the grade is computed: it now says how many of its species a Pokémon is better than. The
Pokémon are the same, the scale is another.
