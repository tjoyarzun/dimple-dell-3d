/**
 * segments.json -> tools/out/<sheet>.walls.draft.json
 *
 * Produces DRAFT wall centerlines for hand-correction into
 * src/model/house.model.json. Nothing here is authoritative; the report it
 * prints is the point, because it says how well the detection did.
 *
 *   pnpm extract:walls
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import type { Segment } from "./lib/svg-segments.ts";
import { detectFrames, detectWalls, dedupeWalls, UNITS_PER_FOOT } from "./lib/walls.ts";

const OUT = join(dirname(fileURLToPath(import.meta.url)), "out");
const SHEETS = ["a101-first-level", "a102-second-level"];

for (const name of SHEETS) {
  const file = join(OUT, `${name}.segments.json`);
  if (!existsSync(file)) {
    console.error(`  missing ${file} — run 'pnpm extract:segments' first`);
    continue;
  }
  const segments: Segment[] = JSON.parse(readFileSync(file, "utf8"));

  console.log(`\n━━━ ${name} ━━━`);
  console.log(`  scale: ${UNITS_PER_FOOT} SVG units per foot (72 pt/in ÷ 4, from 1/4" = 1'-0")`);

  const frames = detectFrames(segments);
  console.log(`  frames detected:`);
  for (const f of frames) {
    console.log(
      `      ${f.id.padEnd(5)} rotation ${f.rotationDeg.toFixed(3).padStart(8)} deg` +
        `   aligned length ${Math.round(f.alignedLength)}`,
    );
  }
  if (frames.length === 2) {
    const between = Math.abs(frames[0]!.rotationDeg - frames[1]!.rotationDeg);
    console.log(`      angle between blocks: ${between.toFixed(3)} deg`);
  }

  const raw = detectWalls(segments, frames);
  const walls = dedupeWalls(raw);
  console.log(`  candidate wall pairs: ${raw.length} -> ${walls.length} after dedupe`);

  // Thickness distribution, in inches. Real walls cluster on whole and half
  // inches; a spread-out histogram would mean the pairing is picking up noise.
  const hist = new Map<number, number>();
  for (const w of walls) {
    const k = Math.round(w.thicknessIn * 2) / 2;
    hist.set(k, (hist.get(k) ?? 0) + 1);
  }
  console.log(`  thickness histogram (inches, pairs with count >= 3):`);
  for (const [t, n] of [...hist].sort((a, b) => a[0] - b[0])) {
    if (n < 3) continue;
    const note =
      t === 4.5 ? "  <- 2x4 + gyp (interior)" : t === 6.5 ? "  <- 2x6 + gyp (exterior)" : "";
    console.log(`      ${t.toFixed(1).padStart(5)}" : ${"#".repeat(Math.min(n, 50))} ${n}${note}`);
  }

  const long = walls.filter((w) => w.lengthFt >= 4).sort((a, b) => b.lengthFt - a.lengthFt);
  console.log(
    `  walls >= 4 ft: ${long.length}   longest: ${long[0]?.lengthFt.toFixed(1) ?? "-"} ft`,
  );

  writeFileSync(join(OUT, `${name}.walls.draft.json`), JSON.stringify({ frames, walls }, null, 2));
  console.log(`  wrote out/${name}.walls.draft.json`);
}

console.log(`\nDraft only. These get hand-corrected into src/model/house.model.json.`);
