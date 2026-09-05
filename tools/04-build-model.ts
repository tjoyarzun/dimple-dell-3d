/**
 * Assemble a first house.model.json from the detected walls plus the A501
 * schedules.
 *
 * Writes to src/model/house.model.json only if it does not already exist —
 * once the file is being hand-corrected, this tool must not clobber it. Pass
 * --force to overwrite deliberately.
 *
 *   pnpm model:build [--force]
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { DOORS, WINDOWS, ROOMS, parseFeetInches } from "./data/a501-schedules.ts";
import type { DraftWall } from "./lib/walls.ts";
import { cleanupWalls, dangling } from "./lib/cleanup.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, "out");
const MODEL_DIR = join(HERE, "..", "src", "model");
const MODEL_PATH = join(MODEL_DIR, "house.model.json");

const force = process.argv.includes("--force");

interface Draft {
  frames: { id: string; rotationDeg: number; alignedLength: number }[];
  walls: DraftWall[];
}

const SHEETS: { file: string; level: string }[] = [
  { file: "a101-first-level", level: "L1" },
  { file: "a102-second-level", level: "L2" },
];

/** Classify by measured thickness — see the histogram in agent-docs/extraction.md. */
function classify(thicknessIn: number, level: string): string {
  if (thicknessIn >= 7) return level === "L1" ? "foundation" : "garage";
  if (thicknessIn >= 5) return "exterior-2x6";
  return "interior-2x4";
}

const drafts = SHEETS.map((s) => {
  const p = join(OUT, `${s.file}.walls.draft.json`);
  if (!existsSync(p)) throw new Error(`missing ${p} — run 'pnpm extract:walls' first`);
  return { ...s, draft: JSON.parse(readFileSync(p, "utf8")) as Draft };
});

// Frame rotations agree between the two sheets to within a hundredth of a
// degree, which is itself a check that detection is stable. Average them.
const frameIds = ["main", "wing"];
const frames = frameIds.map((id) => {
  const rots = drafts
    .map((d) => d.draft.frames.find((f) => f.id === id)?.rotationDeg)
    .filter((r): r is number => r !== undefined);
  const spread = Math.max(...rots) - Math.min(...rots);
  if (spread > 0.05) {
    console.warn(`  ! frame "${id}" rotation differs by ${spread.toFixed(3)} deg between sheets`);
  }
  return {
    id,
    // Both sheets were rotated about the page origin, so the frames share it.
    origin: [0, 0] as [number, number],
    rotationDeg: rots.reduce((a, b) => a + b, 0) / rots.length,
  };
});

const walls = drafts.flatMap(({ draft, level }) => {
  const kept = draft.walls.filter((w) => w.lengthFt >= 2);
  const before = dangling(kept);
  const { walls: tidy, stats } = cleanupWalls(kept);
  const after = dangling(tidy);
  console.log(
    `  ${level}: ${stats.before} -> ${stats.after} walls; ` +
      `dangling endpoints ${before.free}/${before.total} -> ${after.free}/${after.total}`,
  );

  return tidy
    // Under 3 ft is jamb returns and closet stubs; they add clutter without
    // changing the read of the space, and each is a hand-review burden.
    .filter((w) => w.lengthFt >= 3)
    .map((w, i) => ({
      id: `W-${level}-${String(i + 1).padStart(3, "0")}`,
      level,
      frame: w.frame,
      start: w.start,
      end: w.end,
      thickness: Number((w.thicknessIn / 12).toFixed(4)),
      kind: classify(w.thicknessIn, level),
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
      // A301 (page 14) level datum.
      elevation: -11.0,
      // 11'-0" floor-to-floor less a ~2'-0" floor-truss assembly measured in
      // section A301. Cross-checks against the 8'-11" dimensioned on L2.
      defaultCeilingHeight: 9.0,
      conditionedSF: 1755,
    },
    {
      id: "L2",
      name: "Second Level",
      // The architect's datum. Everything else is measured from here.
      elevation: 0.0,
      // Varies 8'-11" (A301, primary bedroom) to 11'-0" (A402, kitchen). This
      // is the fallback; per-room values override it.
      defaultCeilingHeight: 9.0,
      conditionedSF: 1245,
    },
  ],
  frames,
  openings,
  walls,
  // Polygons are authored by hand. Names, numbers and finishes are from A501.
  rooms: ROOMS.map((r) => ({
    num: r.num,
    name: r.name,
    level: r.num.startsWith("1") ? "L1" : "L2",
    frame: "main",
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

console.log(`Wrote src/model/house.model.json`);
console.log(`  frames:   ${frames.map((f) => `${f.id}@${f.rotationDeg.toFixed(3)}`).join("  ")}`);
console.log(`  walls:    ${walls.length}  (L1 ${walls.filter((w) => w.level === "L1").length}, L2 ${walls.filter((w) => w.level === "L2").length})`);
console.log(`  openings: ${DOORS.length} doors + ${WINDOWS.length} window types`);
console.log(`  rooms:    ${ROOMS.length} (polygons still to be authored)`);
