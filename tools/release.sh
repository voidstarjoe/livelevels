#!/bin/sh
# Builds the files of a GitHub Release into dist/ (see docs/dev/README.md, "Releasing"):
#   livelevels-<app version>.apk        the Android app, signed with the release key
#   livelevels-<app version>-{linux-x64.AppImage,linux-x64.tar.gz,windows-x64.zip}
#                                       the desktop app (tools/desktop.sh)
#   livelevels-mgba-<mgba version>.zip  the mGBA backend (the script and its modules)
# The app's version is gui/package.json's, the backend's is VERSION in livelevels.lua:
# they are released separately (tags v<app>, mgba-v<backend>), so each file is built only
# when asked: `tools/release.sh app` (APK and desktop packages; `desktop`: these alone),
# `tools/release.sh mgba`, or everything with no argument.
set -e
ROOT=$(cd "$(dirname "$0")/.." && pwd)
cd "$ROOT"
APP=$(node -p "require('./gui/package.json').version")
MGBA=$(sed -n 's/^local VERSION = "\(.*\)"$/\1/p' backends/mgba/livelevels.lua)
[ -n "$APP" ] && [ -n "$MGBA" ] || { echo "cannot read the versions"; exit 1; }
WHAT=${1:-all}
# only committed code goes into a release (e.g. never a local debug flag in the GUI)
if ! git diff --quiet HEAD -- gui backends mobile tools; then
  echo "Uncommitted changes in gui/, backends/, mobile/ or tools/: commit or stash them first."
  git diff --stat HEAD -- gui backends mobile tools
  exit 1
fi
# (the APK takes the whole folder, drafts out of git too)
EXTRA=$(git ls-files --others --exclude-standard gui/resources)
if [ -n "$EXTRA" ]; then
  echo "Files out of git in gui/resources would go into the APK: move them away first."
  echo "$EXTRA"
  exit 1
fi
mkdir -p dist

if [ "$WHAT" = all ] || [ "$WHAT" = app ]; then
  [ -f mobile/.keystore/release.properties ] || {
    echo "No release key (mobile/.keystore/release.properties): see docs/dev/README.md, Releasing"; exit 1; }
  (cd mobile && npx cap sync android && cd android && ./gradlew --console=plain assembleRelease)
  cp mobile/android/app/build/outputs/apk/release/app-release.apk "dist/livelevels-$APP.apk"
  echo "dist/livelevels-$APP.apk (tag v$APP), signed by:"
  # (apksigner: keytool can't read the APK signature schemes v2+)
  BT=$(ls -d "${ANDROID_HOME:-$ANDROID_SDK_ROOT}"/build-tools/* | sort -V | tail -1)
  "$BT/apksigner" verify --print-certs "dist/livelevels-$APP.apk" | grep -E "certificate (DN|SHA-256)"
fi

if [ "$WHAT" = all ] || [ "$WHAT" = app ] || [ "$WHAT" = desktop ]; then
  sh tools/desktop.sh
fi

if [ "$WHAT" = all ] || [ "$WHAT" = mgba ]; then
  python3 -I - "$ROOT" "$MGBA" <<'PY'
import os, sys, zipfile
root, version = sys.argv[1], sys.argv[2]
src = os.path.join(root, "backends", "mgba")
top = f"livelevels-mgba-{version}"
out = os.path.join(root, "dist", top + ".zip")
readme = f"""livelevels, mGBA backend {version}

Load livelevels.lua in mGBA (Tools > Scripting > File > Load script), keeping the
livelevels folder next to it. Settings: copy livelevels-config.example.lua to
livelevels-config.lua.

Guide: https://github.com/voidstarjoe/livelevels/blob/master/docs/backends/mgba/README.md
License: GPL-3.0-or-later (LICENSE); livelevels/vendor keeps its own license.
"""
with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
    def add(path, name):
        z.write(path, f"{top}/{name}")
    add(os.path.join(src, "livelevels.lua"), "livelevels.lua")
    add(os.path.join(src, "livelevels-config.example.lua"), "livelevels-config.example.lua")
    add(os.path.join(root, "LICENSE"), "LICENSE")
    z.writestr(f"{top}/README.txt", readme)
    for d, dirs, files in os.walk(os.path.join(src, "livelevels")):
        dirs[:] = sorted(x for x in dirs if x != "__pycache__")
        for f in sorted(files):
            p = os.path.join(d, f)
            add(p, os.path.relpath(p, src))
print(f"dist/{top}.zip (tag mgba-v{version})")
PY
fi
