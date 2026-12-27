#!/bin/sh
# Screenshots of the GUI without mGBA (data from the test fixture).
#   tools/preview/shot.sh "<query>" WIDTH HEIGHT out.png [slow ms, default 2500]
# Prepares $TMPDIR/livelevels-preview (dump + copy of gui/resources with the fake
# backend), serves it on 127.0.0.1:8655 and runs Firefox headless with a fresh
# profile. Query options: see fake.js.
set -e
HERE=$(cd "$(dirname "$0")" && pwd); ROOT=$(cd "$HERE/../.." && pwd)
OUT="${TMPDIR:-/tmp}/livelevels-preview"; mkdir -p "$OUT/data"
if [ ! -f "$OUT/data/snap.json" ] || [ "$ROOT/backends/mgba/tests/fixtures/ram.lua" -nt "$OUT/data/snap.json" ]; then
  (cd "$ROOT/backends/mgba" && lua "$HERE/dump.lua" tests/fixtures/ram.lua "$OUT/data")
fi
rm -rf "$OUT/pv"; cp -r "$ROOT/gui/resources" "$OUT/pv"; cp "$OUT"/data/*.json "$HERE/fake.js" "$OUT/pv/"
(cd "$ROOT/backends/mgba" && lua -e 'io.write(require("livelevels.pair").page({ port = 8642, lan = true, addresses = { "192.168.1.20", "10.0.0.7" } }))') > "$OUT/pv/pair.html"
sed -e 's#<script src="/js/neutralino.js"></script>#<script src="/fake.js"></script><img src="/slow?ms='"${5:-2500}"'" alt="" style="position:absolute;width:1px;height:1px">#' \
  "$ROOT/gui/resources/index.html" > "$OUT/pv/index.html"
python3 "$HERE/srv.py" "$OUT/pv" 8655 & SRV=$!
sleep 0.5
rm -rf "$OUT/ffprof"; mkdir -p "$OUT/ffprof"
firefox --headless --profile "$OUT/ffprof" --window-size="$2,$3" --screenshot "$4" "http://127.0.0.1:8655/$1" >/dev/null 2>&1 || true
kill $SRV
