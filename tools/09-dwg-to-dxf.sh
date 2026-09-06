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
  # LibreDWG warns loudly on AC1032; only a non-zero exit is fatal.
  dwg2dxf -o "$dst" "$src" >/dev/null 2>&1 || {
    echo "    (dwg2dxf reported errors; checking output)" >&2
  }
  if [ ! -s "$dst" ]; then echo "    FAILED: no output for $1" >&2; return 1; fi
}

convert "A101 - FIRST LEVEL FLOOR PLAN"  a101
convert "A102 - SECOND LEVEL FLOOR PLAN" a102
convert "A103 - ROOF PLAN"               a103
convert "A301 - BUILDING SECTIONS"       a301
# Reflected ceiling plans: the only source for per-room ceiling heights.
convert "A401 - FIRST LEVEL REFLECTED CEILING PLAN"  a401
convert "A402 - SECOND LEVEL REFLECTED CEILING PLAN" a402
# Site plan: states the retaining-wall heights (36" and 42" minimum), which is
# what keeps the walls at the garage and the east stairs from standing full
# storey height.
convert "A002 - SITE PLAN"               a002

echo
ls -la "$OUT"/*.dxf
