# The app

The app shows what a **backend** reads from your game. Install the app, set up a backend for
the way you play (see [Supported today](../../README.md#supported-today)), then connect the
two.

## Install

### Android

Android 8.0 or newer.

- **With [Obtainium](https://github.com/ImranR98/Obtainium)** (recommended: it tells you
  when there is an update and installs it): *Add app* → paste
  `https://github.com/voidstarjoe/livelevels` → *Add*, then *Install*.

  The same page also has the backends' releases, which have no app inside: Obtainium skips
  them by itself. To be sure it only ever looks at the app's releases, set *Filter release
  titles by regular expression* to `^livelevels app ` in the app's settings in Obtainium.
- **By hand**: from the [Releases](https://github.com/voidstarjoe/livelevels/releases), open
  the latest one titled *livelevels app* on the phone and download `livelevels-<version>.apk`.
  Android asks once to allow installing apps from your browser or file manager.

Updates install over the old version and keep your data.

### Linux

64-bit, with WebKitGTK (`libwebkit2gtk-4.1`; Debian and Ubuntu:
`sudo apt install libwebkit2gtk-4.1-0`). From the latest *livelevels app* release:

- **AppImage** (`livelevels-<version>-linux-x64.AppImage`): make it executable and open it.
  Tools like [Gear Lever](https://github.com/mijorus/gearlever) add it to the menu and can
  update it.
- **tar.gz**: extract it and run `livelevels`, keeping the `app` folder beside it.

When it starts, the app adds itself to your applications menu. To remove it, delete
`~/.local/share/applications/livelevels.desktop` and `~/.local/share/icons/livelevels.png`;
to prevent it, start the app with `LIVELEVELS_NO_MENU=1`.

### Windows

64-bit, with WebView2 (already in Windows 11 and most Windows 10). Extract
`livelevels-<version>-windows-x64.zip` and open `livelevels.exe`, keeping the other files
beside it. The app is not signed: if SmartScreen stops it, choose *More info*, then *Run
anyway*.

**Not tested on Windows yet**: reports are welcome.

On Linux and Windows, to update by hand replace the old files: your data is kept in your
user folder.

### Versions

The app and each backend have their own version and their own releases. They work together
when they speak the same version of the [contract](../dev/README.md#the-contract-v2):

| Contract | App | mGBA backend |
|---|---|---|
| v2 | 0.1.0 and later | 0.3.0 and later |

With an mGBA script older than 0.4.0 the Atlas and the grades don't know the moves taught by people in the
game (tutors): update it to have them.

The RetroArch backend has no version of its own: it is inside the desktop app. For Pokémon White the
phone's app must be 0.4.0 or later too. A backend's release title says the oldest app it works
with. When the two don't match, the app says which one to update.

### Browser

From a copy of this repository, with [mise](https://mise.jdx.dev/) installed:

```
mise install          # the tools listed in mise.toml, inside the project only
mise run gui-web      # then open http://127.0.0.1:8650 in a browser
```

`mise run gui-setup` once and then `mise run gui` open the desktop window (Neutralinojs)
instead.

## Connect

On a computer, *Settings → Connection → Backend* says where the data come from:

- **RetroArch**: the desktop app starts and closes [its backend](../backends/retroarch/README.md) by
  itself. If a backend already answers on the port, the app uses that one.
- **mGBA**: load [the script](../backends/mgba/README.md) in mGBA yourself.
- **Other**: any other backend, started by you.

While nothing is connected the app shows the steps to follow. A phone always connects to a
computer, as follows.

The backend runs a small server on the device where you play (the **host**, e.g. your
computer). The app connects to it over your network: it needs the host's **address** and
**port** (8642 unless you changed it).

### With a QR code (pairing)

In the desktop app, connected to a backend: *Settings → Pair* shows a QR code holding the
backend's address and port. (Without the desktop app, the mGBA script shows it with
[`pair()`](../backends/mgba/README.md#connect-a-phone).) Scan it:

- with the phone's **camera app**: the link opens livelevels, already set up;
- or **from the app**: the QR button next to *Host address*, on the first screen or in
  *Settings → Connection*.

On a phone, *Settings* is in the menu under the three dots, at the top right.

### By hand

Type the host's address in *Host address* and tap *Connect* (or *Apply* in *Settings →
Connection*). The port is *Backend port* in the same place.

To find the host's address, look in its network settings (Linux: `ip -4 addr`; Windows:
`ipconfig`, the *IPv4 Address* line). On a home network it usually looks like
`192.168.x.x`.

The phone must be able to reach the host: usually, both on the same Wi-Fi network.

### While you play

- The app updates as you play: party, battles, PC boxes, Day Care.
- When the host stops answering, the app keeps showing the last data with an *offline* mark,
  and reconnects by itself.
- The app remembers every game it has seen: *Games* (on a phone in the menu under the three dots, on a
  computer at the bottom of the sidebar) lists them, and you can look at them even when the host is off. The
  Atlas works offline too.

How it judges your Pokémon: [Grades and analysis](grading.md) and [The Atlas](atlas.md).

Something not working? See the [FAQ](../faq.md).
