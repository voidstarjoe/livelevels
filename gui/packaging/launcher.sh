#!/bin/sh
# livelevels on Linux (the tar.gz's `livelevels`, the AppImage's AppRun): keeps the menu entry and
# the icon up to date, then opens the app
SELF=$(readlink -f "$0")
APP="$(dirname "$SELF")/app"
sh "$APP/register.sh" livelevels "${APPIMAGE:-$SELF}" "$APP/icon.png" >/dev/null 2>&1
exec "$APP/livelevels" "$@"
