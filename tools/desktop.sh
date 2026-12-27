#!/bin/sh
# Builds the desktop app's packages into dist/ (called by tools/release.sh):
#   livelevels-<version>-linux-x64.AppImage (+ .zsync, for the tools that update AppImages)
#   livelevels-<version>-linux-x64.tar.gz    livelevels (gui/packaging/launcher.sh) + app/
#   livelevels-<version>-windows-x64.zip     livelevels.exe + resources.neu
# The RetroArch backend (backends/retroarch, Go) goes beside the app's executable in each of them.
# Needs `mise run gui-setup` done once; the first run downloads appimagetool (pinned below).
set -e
ROOT=$(cd "$(dirname "$0")/.." && pwd)
cd "$ROOT"
APP=$(node -p "require('./gui/package.json').version")
CONF=$(node -p "require('./gui/neutralino.config.json').version")
[ "$APP" = "$CONF" ] || { echo "gui/package.json says $APP, gui/neutralino.config.json $CONF"; exit 1; }
for f in gui/bin/neutralino-linux_x64 gui/bin/neutralino-win_x64.exe gui/resources/js/neutralino.js gui/node_modules/.bin/neu; do
  [ -e "$f" ] || { echo "$f is missing: run \`mise run gui-setup\` first"; exit 1; }
done
TOOLS="$ROOT/.cache/appimage"
WORK="$ROOT/.cache/desktop-build"
DIST="$ROOT/dist"
rm -rf "$WORK"; mkdir -p "$WORK/gui/bin" "$TOOLS" "$DIST"

# fetch <url> <sha256> <file>: downloaded once, always checked
fetch() {
  [ -f "$TOOLS/$3" ] || curl -fsSL -o "$TOOLS/$3" "$1"
  echo "$2  $TOOLS/$3" | sha256sum -c --quiet - || { rm -f "$TOOLS/$3"; echo "$3: wrong checksum, removed"; exit 1; }
}
fetch https://github.com/AppImage/appimagetool/releases/download/1.9.1/appimagetool-x86_64.AppImage \
  ed4ce84f0d9caff66f50bcca6ff6f35aae54ce8135408b3fa33abfc3cb384eb0 appimagetool
fetch https://github.com/AppImage/type2-runtime/releases/download/20251108/runtime-x86_64 \
  2fca8b443c92510f1483a883f60061ad09b46b978b2631c807cd873a47ec260d runtime
chmod +x "$TOOLS/appimagetool"

# only the files in git go in (never local drafts), plus Neutralino's client library
git ls-files -z gui/resources gui/neutralino.config.json | xargs -0 cp --parents -t "$WORK"
cp gui/resources/js/neutralino.js "$WORK/gui/resources/js/"
cp gui/bin/neutralino-linux_x64 gui/bin/neutralino-win_x64.exe "$WORK/gui/bin/"
ln -s "$ROOT/gui/node_modules" "$WORK/gui/node_modules"
neu_build() { (cd "$WORK/gui" && node_modules/.bin/neu build --clean "$@" > "$WORK/neu.log" 2>&1) || { cat "$WORK/neu.log"; exit 1; }; }

# the RetroArch backend, with the app's version: <GOOS> <output> [linker flags]
backend() {
  (cd backends/retroarch && CGO_ENABLED=0 GOOS=$1 GOARCH=amd64 \
    go build -trimpath -ldflags "-s -w -X main.Version=$APP $3" -o "$2" .)
}

# what goes beside the app in every package
{
  echo "livelevels-retroarch contains the following software."
  printf '\n\n%s\n\n' "== go-qrcode (https://github.com/skip2/go-qrcode)"
  cat "$(cd backends/retroarch && go list -m -f '{{.Dir}}' github.com/skip2/go-qrcode)/LICENSE"
  printf '\n\n%s\n\n' "== Go, its runtime and standard library (https://go.dev)"
  cat "$(go env GOROOT)/LICENSE"
} > "$WORK/LICENSE-retroarch-backend.txt"
docs() {
  cp "$WORK/LICENSE-retroarch-backend.txt" "$1/"
  cp LICENSE "$1/"
  cp gui/packaging/LICENSE-Neutralinojs.txt "$1/"
}

# Windows: the plain form, the resources beside the executable
TOP="livelevels-$APP"
neu_build
mkdir -p "$WORK/win/$TOP"
cp "$WORK/gui/dist/livelevels/livelevels-win_x64.exe" "$WORK/win/$TOP/livelevels.exe"
cp "$WORK/gui/dist/livelevels/resources.neu" "$WORK/win/$TOP/"
backend windows "$WORK/win/$TOP/livelevels-retroarch.exe" -H=windowsgui # (no console window)
docs "$WORK/win/$TOP"
WIN="$DIST/livelevels-$APP-windows-x64.zip"
rm -f "$WIN"
(cd "$WORK/win" && python3 -I -m zipfile -c "$WIN" "$TOP")

# Linux: one executable, the resources embedded
# (a launcher keeps the menu entry and the icon in the user's folder: Wayland shows no icon without
# them; the executable's name, `livelevels`, is the one the entry must have)
neu_build --embed-resources
BIN="$WORK/gui/dist/livelevels/livelevels-linux_x64"
backend linux "$WORK/livelevels-retroarch"
linux_app() { # <folder> <the launcher's name>
  mkdir -p "$1/app"
  install -m 755 "$BIN" "$1/app/livelevels"
  install -m 755 "$WORK/livelevels-retroarch" "$1/app/livelevels-retroarch"
  install -m 644 gui/packaging/register.sh "$1/app/register.sh"
  install -m 644 gui/resources/icon.png "$1/app/icon.png"
  install -m 755 gui/packaging/launcher.sh "$1/$2"
}
linux_app "$WORK/linux/$TOP" livelevels
docs "$WORK/linux/$TOP"
tar -C "$WORK/linux" --owner=0 --group=0 --numeric-owner --sort=name -czf "$DIST/livelevels-$APP-linux-x64.tar.gz" "$TOP"

# the AppImage (WebKitGTK stays the system's: it can't be moved into a package reliably)
DIR="$WORK/AppDir"
linux_app "$DIR" AppRun
mkdir -p "$DIR/usr/share/applications" "$DIR/usr/share/doc/livelevels" "$DIR/usr/share/icons/hicolor/512x512/apps"
cp gui/packaging/livelevels.desktop "$DIR/usr/share/applications/"
cp gui/packaging/livelevels.desktop "$DIR/"
cp gui/resources/icon.png "$DIR/usr/share/icons/hicolor/512x512/apps/livelevels.png"
cp gui/resources/icon.png "$DIR/livelevels.png"
ln -s livelevels.png "$DIR/.DirIcon"
docs "$DIR/usr/share/doc/livelevels"
# (extract-and-run: no FUSE needed to build; the update information: the app's releases are the "latest" ones)
OUT="livelevels-$APP-linux-x64.AppImage"
rm -f "$DIST/$OUT" "$DIST/$OUT.zsync"
(cd "$DIST" && ARCH=x86_64 "$TOOLS/appimagetool" --appimage-extract-and-run --no-appstream --runtime-file "$TOOLS/runtime" \
  -u "gh-releases-zsync|voidstarjoe|livelevels|latest|livelevels-*-linux-x64.AppImage.zsync" "$DIR" "$OUT" > "$WORK/appimage.log" 2>&1) \
  || { cat "$WORK/appimage.log"; exit 1; }
rm -rf "$WORK/gui/node_modules"
for f in "$DIST/$OUT" "$DIST/$OUT.zsync" "$DIST/livelevels-$APP-linux-x64.tar.gz" "$WIN"; do
  [ -f "$f" ] && echo "dist/$(basename "$f") ($(du -h "$f" | cut -f1), tag v$APP)" || { echo "missing: $f"; exit 1; }
done
