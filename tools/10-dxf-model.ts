/**
 * Build src/model/house.model.json from the DWG/DXF plan set.
 *
 * This replaces the PDF pipeline (tools/01-04), which is retired. The DWG is a
 * better source in every way that matters — see agent-docs/extraction.md.
 *
 *   pnpm model:build [--force]
 *
 * Prerequisite: DWG -> DXF, once:
 *   brew install libredwg
 *   pnpm dxf:convert
 */
import { writeFileSync, existsSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { readDxf, segmentsOnLayers, type Seg } from "./lib/dxf.ts";
import { detectFrames, detectWalls, joinCorners, dangling, type Wall } from "./lib/dxf-walls.ts";
import { buildSlab, type SlabRect } from "./lib/slab.ts";
import { DOORS, WINDOWS, ROOMS, parseFeetInches } from "./data/a501-schedules.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, "out");
const MODEL_DIR = join(HERE, "..", "src", "model");
const MODEL_PATH = join(MODEL_DIR, "house.model.json");
const force = process.argv.includes("--force");

/** Layers carrying wall faces. Everything else on the sheet is ignored. */
const WALL_LAYERS = new Set(["A-WALL", "I-WALL", "S-FNDN"]);

/**
 * Layers rasterised for the floor slab. Doors and glazing are INCLUDED so their
 * openings are sealed — a slab wants a solid outline. S-FNDN is EXCLUDED: it
 * carries footings that project well beyond the walls and inflated the traced
 * area by ~20%.
 */
const SLAB_LAYERS = new Set(["A-WALL", "I-WALL", "A-DOOR", "A-DOOR-FRAM", "A-GLAZ"]);

const SHEETS = [
  { file: "a101", level: "L1" },
  { file: "a102", level: "L2" },
];

const loaded = SHEETS.map((s) => {
  const p = join(OUT, `${s.file}.dxf`);
  if (!existsSync(p)) {
    throw new Error(`missing ${p} — run 'pnpm dxf:convert' first`);
  }
  const ents = readDxf(p);
  return {
    ...s,
    segs: segmentsOnLayers(ents, WALL_LAYERS),
    slabSegs: segmentsOnLayers(ents, SLAB_LAYERS),
  };
});

/**
 * Detect frames ONCE across both levels.
 *
 * Per-sheet detection would let the two levels disagree by a fraction of a
 * degree, and that error compounds across a 70 ft building into walls that no
 * longer stack. The DWG places both levels in the same model space, so pooling
 * the segments is both valid and more robust.
 */
const allSegs: Seg[] = loaded.flatMap((l) => l.segs);
const frames = detectFrames(allSegs, 3);

console.log("frames (pooled across both levels):");
for (const f of frames) {
  console.log(
    `   ${f.id.padEnd(6)} ${f.rotationDeg.toFixed(3)} deg   aligned ${f.alignedLengthFt.toFixed(0)} ft`,
  );
}

const slabs: Record<string, SlabRect[]> = {};
for (const { level, slabSegs } of loaded) {
  const slab = buildSlab(slabSegs);
  slabs[level] = slab.rects;
  console.log(`   ${level} slab: ${slab.areaSF.toFixed(0)} SF in ${slab.rects.length} rects`);
}

function classify(w: Wall): string {
  const inches = w.thicknessFt * 12;
  if (w.foundation || inches >= 7.5) return "foundation";
  if (inches >= 5.5) return "exterior-2x6";
  return "interior-2x4";
}

const walls = loaded.flatMap(({ segs, level }) => {
  const raw = detectWalls(segs, frames);
  const found = joinCorners(raw);
  const before = dangling(raw);
  const d = dangling(found);
  console.log(
    `   ${level}: ${segs.length} face segments -> ${found.length} walls ` +
      `(>=3 ft: ${found.filter((w) => w.lengthFt >= 3).length}), ` +
      `dangling endpoints ${before.free} -> ${d.free} of ${d.total}`,
  );
  return found
    .filter((w) => w.lengthFt >= 1.5)
    .map((w, i) => ({
      id: `W-${level}-${String(i + 1).padStart(3, "0")}`,
      level,
      frame: w.frame,
      start: [Number(w.start[0].toFixed(4)), Number(w.start[1].toFixed(4))],
      end: [Number(w.end[0].toFixed(4)), Number(w.end[1].toFixed(4))],
      thickness: Number(w.thicknessFt.toFixed(4)),
      kind: classify(w),
      height: null,
      openings: [],
    }));
});

const openings: Record<string, unknown> = {};
for (const d of DOORS) {
  openings[d.mark] = {
    kind: "door",
    width: Number(parseFeetInches(d.width).toFixed(4)),
    height: Number(parseFeetInches(d.height).toFixed(4)),
    sill: 0,
    type: d.type,
    exterior: d.function === "Exterior",
  };
}
for (const w of WINDOWS) {
  openings[w.mark] = {
    kind: "window",
    width: Number(parseFeetInches(w.width).toFixed(4)),
    height: Number(parseFeetInches(w.height).toFixed(4)),
    sill: w.sill === null ? null : Number(parseFeetInches(w.sill).toFixed(4)),
    type: w.type,
    exterior: true,
  };
}

const model = {
  units: "feet",
  project: {
    name: "Dimple Dell Residence",
    address: "2113 Dimple Dell Rd, Sandy, UT 84092",
    permit: "RES08252025-037452",
  },
  levels: [
    {
      id: "L1",
      name: "First Level",
      elevation: -11.0, // A301 level datum
      defaultCeilingHeight: 9.0, // 11'-0" floor-to-floor less a ~2'-0" truss assembly
      conditionedSF: 1755, // stated on A101
      slab: slabs.L1 ?? [],
    },
    {
      id: "L2",
      name: "Second Level",
      elevation: 0.0, // the architect's datum
      defaultCeilingHeight: 9.0, // varies 8'-11" (A301) to 11'-0" (A402); per-room overrides
      conditionedSF: 1245, // stated on A102
      slab: slabs.L2 ?? [],
    },
  ],
  frames: frames.map((f) => ({
    id: f.id,
    origin: [0, 0],
    rotationDeg: Number(f.rotationDeg.toFixed(4)),
  })),
  openings,
  walls,
  rooms: ROOMS.map((r) => ({
    num: r.num,
    name: r.name,
    level: r.num.startsWith("1") ? "L1" : "L2",
    frame: frames[0]!.id,
    polygon: [],
    floorFinish: r.floorFinish,
    ceilingHeight: null,
  })),
  roof: [],
  decks: [],
  stairs: [],
};

if (existsSync(MODEL_PATH) && !force) {
  console.error(`Refusing to overwrite ${MODEL_PATH} — it is hand-corrected.`);
  console.error(`Pass --force if you really mean to regenerate it.`);
  process.exit(1);
}

mkdirSync(MODEL_DIR, { recursive: true });
writeFileSync(MODEL_PATH, JSON.stringify(model, null, 2) + "\n");

console.log(`\nWrote src/model/house.model.json`);
console.log(
  `  walls:    ${walls.length}  (L1 ${walls.filter((w) => w.level === "L1").length}, L2 ${walls.filter((w) => w.level === "L2").length})`,
);
console.log(`  openings: ${DOORS.length} doors + ${WINDOWS.length} window types`);
console.log(`  rooms:    ${ROOMS.length} (polygons still to be authored)`);
