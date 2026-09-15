#!/usr/bin/env bash
#
# The contractor exterior finish schedule, end to end.
#
#   tools/schedule.sh <scheme.json> [out.pdf]
#
# A scheme file is what the viewer's Saves panel downloads (the download icon
# beside a named save). Everything else is derived from house.model.json, so the
# PDF and the 3D view cannot disagree about a wall.
#
# Four steps, two of which need a real browser:
#   20  scheme + model -> tools/out/schedule.json   (and the takeoff report)
#   22  the two design-intent elevations            (dev server + headless Chrome)
#   21  schedule + renders -> printable HTML
#   22  HTML -> PDF                                 (headless Chrome)
set -euo pipefail

SCHEME="${1:-}"
OUT_PDF="${2:-Dimple-Dell-Exterior-Finish-Schedule.pdf}"
if [ -z "$SCHEME" ] || [ ! -f "$SCHEME" ]; then
  echo "usage: tools/schedule.sh <scheme.json> [out.pdf]" >&2
  echo "  export a scheme from the viewer: Saves -> download beside a named save" >&2
  exit 2
fi
cd "$(dirname "$0")/.."
OUT_PDF="$(cd "$(dirname "$OUT_PDF")" && pwd)/$(basename "$OUT_PDF")"

APP_PORT="${APP_PORT:-5199}"
CDP_PORT="${CDP_PORT:-9333}"
export APP_PORT CDP_PORT

# Software GL, so this needs no display and runs over ssh — same reasoning as
# tools/screenshot.sh, which this borrows its Chrome discovery from.
CHROME=""
for c in \
  "$HOME/Library/Caches/ms-playwright"/chromium-*/chrome-mac-arm64/"Google Chrome for Testing.app"/Contents/MacOS/"Google Chrome for Testing" \
  "$HOME/Library/Caches/ms-playwright"/chromium-*/chrome-linux/chrome \
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
  "$(command -v google-chrome || true)" \
  "$(command -v chromium || true)"; do
  if [ -n "$c" ] && [ -x "$c" ]; then CHROME="$c"; break; fi
done
if [ -z "$CHROME" ]; then
  echo "No Chromium found. Install one, or set CHROME=/path/to/chrome." >&2
  exit 1
fi

VITE_PID=""; CHROME_PID=""
cleanup() {
  [ -n "$CHROME_PID" ] && kill "$CHROME_PID" 2>/dev/null || true
  [ -n "$VITE_PID" ] && kill "$VITE_PID" 2>/dev/null || true
}
trap cleanup EXIT

echo "==> 1/4  schedule + takeoff"
npx tsx tools/20-schedule.ts "$SCHEME"

echo
echo "==> 2/4  design-intent renders"
if ! curl -fsS -o /dev/null "http://localhost:$APP_PORT/" 2>/dev/null; then
  npx vite --port "$APP_PORT" >tools/out/vite.log 2>&1 &
  VITE_PID=$!
  for _ in $(seq 1 40); do
    curl -fsS -o /dev/null "http://localhost:$APP_PORT/" 2>/dev/null && break
    sleep 0.5
  done
fi
"$CHROME" --headless=new --disable-gpu --use-gl=swiftshader \
  --enable-unsafe-swiftshader --hide-scrollbars \
  --remote-debugging-port="$CDP_PORT" --window-size=1600,1000 \
  "http://localhost:$APP_PORT/?debug" >tools/out/chrome.log 2>&1 &
CHROME_PID=$!
for _ in $(seq 1 40); do
  curl -fsS -o /dev/null "http://127.0.0.1:$CDP_PORT/json/list" 2>/dev/null && break
  sleep 0.5
done
node tools/22-schedule-render.mjs views "$SCHEME"
kill "$CHROME_PID" 2>/dev/null || true; CHROME_PID=""

echo
echo "==> 3/4  printable HTML"
npx tsx tools/21-schedule-doc.ts

echo
echo "==> 4/4  PDF"
# A second Chrome, with no GL flags: printing needs no WebGL and the software
# rasterizer only slows it down.
"$CHROME" --headless=new --disable-gpu --hide-scrollbars \
  --remote-debugging-port="$CDP_PORT" --window-size=1200,1600 \
  "about:blank" >>tools/out/chrome.log 2>&1 &
CHROME_PID=$!
for _ in $(seq 1 40); do
  curl -fsS -o /dev/null "http://127.0.0.1:$CDP_PORT/json/list" 2>/dev/null && break
  sleep 0.5
done
node tools/22-schedule-render.mjs pdf "$PWD/tools/out/exterior-schedule.html" "$OUT_PDF"
