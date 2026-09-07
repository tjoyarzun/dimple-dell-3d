#!/usr/bin/env bash
#
# Screenshot the running app, headlessly.
#
# Why this exists: the backdrop was invisible for three rounds of "fixes",
# because every check available at the time was either a unit test (which
# confirmed the drawing code RAN) or a question put to Tommy (which cost a
# round trip and told me only "still not there"). The actual cause was that
# drei's <Sky> painted over it — a fact that one screenshot would have shown
# immediately, and that no unit test was ever going to reach.
#
# So: render the real page in a real browser and look at it. Software GL, so it
# needs no display and runs over ssh.
#
# Usage:
#   tools/screenshot.sh                       # default view -> shot.png
#   tools/screenshot.sh out.png 1600 1000     # size and destination
#
# Starts its own dev server unless one is already answering on PORT.
set -euo pipefail

OUT="${1:-shot.png}"
W="${2:-1400}"
H="${3:-900}"
PORT="${PORT:-5199}"

# A Chromium that can do software WebGL. Playwright's cache first because it is
# a known-good pinned build; the user's own Chrome as a fallback.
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

STARTED=""
if ! curl -fsS -o /dev/null "http://localhost:$PORT/" 2>/dev/null; then
  echo "starting dev server on :$PORT"
  pnpm dev --port "$PORT" >/tmp/dimple-dell-vite.log 2>&1 &
  STARTED=$!
  for _ in $(seq 1 40); do
    curl -fsS -o /dev/null "http://localhost:$PORT/" 2>/dev/null && break
    sleep 0.5
  done
fi
trap '[ -n "$STARTED" ] && kill "$STARTED" 2>/dev/null || true' EXIT

# --enable-unsafe-swiftshader is required: without a GPU, Chrome refuses a
# WebGL context by default and the canvas comes back blank — which would look
# exactly like the bug this script exists to catch.
"$CHROME" \
  --headless=new --disable-gpu --use-gl=swiftshader --enable-unsafe-swiftshader \
  --hide-scrollbars --virtual-time-budget=15000 \
  --window-size="$W,$H" --screenshot="$OUT" \
  "http://localhost:$PORT/" 2>/dev/null

echo "wrote $OUT"
