/**
 * SVG -> tools/out/<sheet>.segments.json, plus a diagnostic report.
 *
 * This step does NOT decide what a wall is; it only recovers geometry and
 * describes what it found. Interpretation happens in 03-detect-walls.ts, so
 * that the raw extraction stays cheap to re-run and easy to reason about.
 *
 *   pnpm extract:segments
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { extractSegments, segBearing, segLength, type Segment } from "./lib/svg-segments.ts";

const OUT = join(dirname(fileURLToPath(import.meta.url)), "out");

const SHEETS = ["a101-first-level", "a102-second-level", "a103-roof"];

function histogram(values: number[], bin: number): Map<number, number> {
  const h = new Map<number, number>();
  for (const v of values) {
    const k = Math.floor(v / bin) * bin;
    h.set(k, (h.get(k) ?? 0) + 1);
  }
  return h;
}

function reportSheet(name: string): void {
  const svgPath = join(OUT, `${name}.svg`);
  if (!existsSync(svgPath)) {
    console.error(`  missing ${svgPath} — run 'pnpm extract:svg' first`);
    return;
  }

  const svg = readFileSync(svgPath, "utf8");
  const { segments, stats } = extractSegments(svg);

  console.log(`\n━━━ ${name} ━━━`);
  console.log(
    `  path elements: ${stats.pathElements}  ->  segments: ${stats.segments}` +
      `   (skipped: ${stats.skippedCurves} curved, ${stats.skippedFilled} filled)`,
  );

  const transforms = Object.entries(stats.transforms).sort((a, b) => b[1] - a[1]);
  console.log(`  transforms: ${transforms.length} distinct`);
  for (const [t, n] of transforms.slice(0, 3)) {
    console.log(`      ${n.toString().padStart(6)}x  ${t.slice(0, 60)}`);
  }

  // Lineweight is the primary signal separating wall linework from flattened
  // text and hatch fill. Report length stats per weight so the split is visible
  // rather than assumed.
  const byWeight = new Map<number, Segment[]>();
  for (const s of segments) {
    const k = Math.round(s.w * 100) / 100;
    if (!byWeight.has(k)) byWeight.set(k, []);
    byWeight.get(k)!.push(s);
  }
  console.log(`  stroke-width breakdown:`);
  for (const [w, segs] of [...byWeight].sort((a, b) => a[0] - b[0])) {
    const lens = segs.map(segLength).sort((a, b) => a - b);
    const med = lens[Math.floor(lens.length / 2)]!;
    const p90 = lens[Math.floor(lens.length * 0.9)]!;
    console.log(
      `      w=${w.toString().padEnd(5)} n=${segs.length.toString().padEnd(6)}` +
        ` median=${med.toFixed(2).padStart(8)}  p90=${p90.toFixed(2).padStart(9)}` +
        `  max=${lens[lens.length - 1]!.toFixed(2).padStart(9)}`,
    );
  }

  // Bearings of the long, heavy segments. The building is expected to be two
  // rectilinear blocks rotated relative to each other and to the page, so this
  // should show paired peaks ~90 deg apart rather than a single grid.
  const structural = segments.filter((s) => s.w >= 4 && segLength(s) > 40);
  const bearings = structural.map(segBearing);
  const hist = [...histogram(bearings, 5)].sort((a, b) => b[1] - a[1]);
  console.log(`  bearings of heavy segments >40px (n=${structural.length}), top bins:`);
  for (const [deg, n] of hist.slice(0, 8)) {
    console.log(`      ${deg.toString().padStart(3)}-${(deg + 5).toString().padEnd(3)} deg : ${n}`);
  }

  writeFileSync(join(OUT, `${name}.segments.json`), JSON.stringify(segments));
  console.log(`  wrote out/${name}.segments.json`);
}

console.log("Extracting line segments from plan sheets");
for (const s of SHEETS) reportSheet(s);
console.log("\nDone. Next: pnpm extract:walls");
