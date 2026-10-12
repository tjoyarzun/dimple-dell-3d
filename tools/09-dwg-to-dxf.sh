#!/usr/bin/env bash
# Convert the DWG plan set to DXF, once.
#
# The DWG files are AutoCAD 2018 (AC1032). LibreDWG's support for that version
# is partial and it prints errors on some sheets — the output is still usable,
# but 10-dxf-model.ts reports entity counts so a silent truncation would show
# up as a wall count that does not match the drawing.
#
# Output lands in tools/out/, which is gitignored: a DXF of a floor plan is the
# floor plan. See README > Privacy.
set -euo pipefail

SRC="${DIMPLE_DELL_DWG:-$HOME/Downloads/2113 Dimple Dell Residence - CAD Plans}"
OUT="$(cd "$(dirname "$0")" && pwd)/out"

if [ ! -d "$SRC" ]; then
  echo "DWG folder not found: $SRC" >&2
  echo "Set DIMPLE_DELL_DWG to its location. The CAD set is not in this repo." >&2
  exit 1
fi

if ! command -v dwg2dxf >/dev/null 2>&1; then
  echo "dwg2dxf not found. Install LibreDWG:  brew install libredwg" >&2
  exit 1
fi

mkdir -p "$OUT"

convert() { # <source basename> <output stem>
  local src="$SRC/$1.dwg" dst="$OUT/$2.dxf"
  if [ ! -f "$src" ]; then echo "  missing: $1.dwg" >&2; return 1; fi
  echo "  $1.dwg -> out/$2.dxf"
  # dwg2dxf REFUSES to overwrite ("WRITE ERROR") and still exits 0, and the
  # size check below cannot tell a stale file from a fresh one. Without this
  # the script silently keeps last month's DXF when the DWG set is reissued.
  rm -f "$dst"
  # LibreDWG warns loudly on AC1032; only a non-zero exit is fatal.
  dwg2dxf -o "$dst" "$src" >/dev/null 2>&1 || {
    echo "    (dwg2dxf reported errors; checking output)" >&2
  }
  if [ ! -s "$dst" ]; then echo "    FAILED: no output for $1" >&2; return 1; fi
}

# The whole set. The stem is the sheet code lowercased — A101 becomes a101 —
# which is what 10-dxf-model.ts already reads, so converting everything does not
# rename anything it depends on.
#
# Which sheets carry what, for whoever reads this next:
#   a101/a102  the floor plans, the source of walls, rooms and openings
#   a401/a402  reflected ceiling plans, the only source of per-room ceiling heights
#   a002       site plan; states the retaining-wall heights (36" and 42" minimum),
#              which keeps the garage and east-stair walls below full storey height
#   a201/a202  exterior elevations, where sills and heads are read off the datums
#   a501       the room finish, window and door schedules
failed=""
for src in "$SRC"/*.dwg; do
  base="$(basename "$src" .dwg)"
  stem="$(printf '%s' "${base%% *}" | tr '[:upper:]' '[:lower:]')"
  convert "$base" "$stem" || failed="$failed $stem"
done

echo
ls -la "$OUT"/*.dxf
if [ -n "$failed" ]; then
  echo >&2
  echo "FAILED to convert:$failed" >&2
  exit 1
fi
