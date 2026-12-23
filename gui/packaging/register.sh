#!/bin/sh
# The app's menu entry and icon, in the user's folder: register.sh <id> <command> <icon.png> [hidden]
# Wayland desktops take a window's icon only from <id>.desktop, the id being the name of the
# window's executable. Written again only when something changed (e.g. the app was moved); never
# over an entry made by something else (Gear Lever, a package). LIVELEVELS_NO_MENU=1: nothing written.
[ -n "$LIVELEVELS_NO_MENU" ] && exit 0
ID=$1 CMD=$2 ICON=$3 HIDDEN=$4
DATA=${XDG_DATA_HOME:-$HOME/.local/share}
APPS="$DATA/applications" ICONS="$DATA/icons"
FILE="$APPS/$ID.desktop" MARK="X-Livelevels-Registered=true"

[ -e "$FILE" ] && ! grep -qxF "$MARK" "$FILE" && exit 0
if [ -z "$HIDDEN" ]; then
  for f in "$APPS"/*.desktop; do
    [ "$f" != "$FILE" ] && grep -qxF "StartupWMClass=$ID" "$f" 2>/dev/null && exit 0
  done
fi
mkdir -p "$APPS" "$ICONS" || exit 0
# (outside the icon theme, and with its full path in the entry: a running KDE doesn't see an icon
# added to a theme until the next login)
if ! cmp -s "$ICON" "$ICONS/livelevels.png"; then
  cp "$ICON" "$ICONS/livelevels.png.$$" && mv -f "$ICONS/livelevels.png.$$" "$ICONS/livelevels.png"
fi
# (the path quoted as the Desktop Entry Specification asks: the string's escapes over the command's)
QUOTED=$(printf '%s' "$CMD" | sed -e 's/[\\"`$]/\\&/g' -e 's/\\/\\\\/g' -e 's/%/%%/g')
{
  echo "[Desktop Entry]"
  echo "Type=Application"
  echo "Name=livelevels"
  echo "Comment=Live IVs, EVs and stat analysis for Pokemon games"
  printf 'Exec="%s"\n' "$QUOTED"
  echo "Icon=$ICONS/livelevels.png"
  echo "Categories=Game;"
  echo "Terminal=false"
  echo "StartupWMClass=$ID"
  [ -z "$HIDDEN" ] || echo "NoDisplay=true"
  echo "$MARK"
} > "$FILE.$$"
if cmp -s "$FILE.$$" "$FILE"; then rm -f "$FILE.$$"; else mv -f "$FILE.$$" "$FILE"; fi
exit 0
