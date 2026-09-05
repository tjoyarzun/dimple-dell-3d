#!/usr/bin/env bash
# Convert the plan sheets we need into SVG, so 02-extract-segments.ts can read
# real vector geometry out of them.
#
# Why SVG and not text: pdftotext recovers almost no dimension strings from
# these sheets — the CAD text is flattened to vector outlines. The geometry is
# all still there as paths, it just isn't text. See agent-docs/extraction.md.
#
# Output lands in tools/out/, which is gitignored (it is the floor plan in
# another shape — see README > Privacy).
set -euo pipefail

PDF="${DIMPLE_DELL_PDF:-$HOME/Downloads/37542 combined plans-Reviewed-Approved (1).pdf}"
OUT="$(cd "$(dirname "$0")" && pwd)/out"

if [ ! -f "$PDF" ]; then
  echo "Plan set not found: $PDF" >&2
  echo "Set DIMPLE_DELL_PDF to its location. The PDF is deliberately not in this repo." >&2
  exit 1
fi

if ! command -v pdftocairo >/dev/null 2>&1; then
  echo "pdftocairo not found. Install poppler:  brew install poppler" >&2
  exit 1
fi

mkdir -p "$OUT"

# page:name  — see the sheet index in README.md
SHEETS=(
  "9:a101-first-level"
  "10:a102-second-level"
  "11:a103-roof"
)

for entry in "${SHEETS[@]}"; do
  page="${entry%%:*}"
  name="${entry##*:}"
  echo "  page $page -> out/$name.svg"
  pdftocairo -svg -f "$page" -l "$page" "$PDF" "$OUT/$name.svg"
done

echo
echo "Wrote ${#SHEETS[@]} SVG files to $OUT"
ls -la "$OUT"/*.svg
