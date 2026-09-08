/** Measure the footings as the section draws them. Diagnostic. */
import { readDxf, toFeet } from "../lib/dxf.ts";

const segs = readDxf("tools/out/a301.dxf")
  .filter((e) => e.type === "LINE" && e.a && e.b && /S-FNDN/i.test(e.layer))
  .map((e) => ({
    x1: toFeet(e.a![0]), y1: toFeet(e.a![1]),
    x2: toFeet(e.b![0]), y2: toFeet(e.b![1]),
  }));

// The section's own datum: SECOND LEVEL label sits 0.62 above L2, and
// L2 - L1 comes out at exactly 11.00, so the label offset is constant.
const FIRST_LEVEL = -10.38;

const horiz = segs.filter((s) => Math.abs(s.y1 - s.y2) < 0.02 && s.y1 < FIRST_LEVEL + 0.1);
const byY = new Map<string, number>();
for (const s of horiz) {
  const k = s.y1.toFixed(2);
  byY.set(k, (byY.get(k) ?? 0) + Math.abs(s.x2 - s.x1));
}
console.log("horizontal S-FNDN at or below the first level (y : feet of line drawn)");
for (const [y, len] of [...byY].sort((a, b) => Number(b[0]) - Number(a[0]))) {
  console.log(
    `  y=${y.padStart(7)}  ${(Number(y) - FIRST_LEVEL).toFixed(2).padStart(6)} ft rel. floor` +
      `   ${len.toFixed(1)} ft of line`,
  );
}

const short = segs
  .filter((s) => Math.abs(s.x1 - s.x2) < 0.02)
  .map((s) => ({ x: s.x1, lo: Math.min(s.y1, s.y2), hi: Math.max(s.y1, s.y2) }))
  .filter((p) => p.hi - p.lo < 3 && p.lo < FIRST_LEVEL - 1.5);
console.log("\nfooting edge verticals:", short.length);
console.log("  heights:", [...new Set(short.map((p) => (p.hi - p.lo).toFixed(2)))].join(", "));
console.log("  tops:   ", [...new Set(short.map((p) => p.hi.toFixed(2)))].join(", "));
console.log("  bottoms:", [...new Set(short.map((p) => p.lo.toFixed(2)))].join(", "));

// Pad widths: pair up the tops at a common y.
const tops = short.map((p) => p.x).sort((a, b) => a - b);
console.log("  edge x positions:", tops.map((v) => v.toFixed(2)).join(", "));

// ── pad widths: individual horizontal runs at each pad level ──────────────
console.log("\nindividual horizontal runs (pad widths), grouped by y:");
for (const y of [-12.17, -13.17, -15.0, -15.83]) {
  const runs = horiz
    .filter((s) => Math.abs(s.y1 - y) < 0.02)
    .map((s) => Math.abs(s.x2 - s.x1))
    .filter((w) => w > 0.3)
    .sort((a, b) => a - b);
  const med = runs.length ? runs[Math.floor(runs.length / 2)]! : 0;
  console.log(
    `  y=${y.toFixed(2).padStart(7)}  ${runs.length} runs  ` +
      `median ${med.toFixed(2)} ft  range ${runs[0]?.toFixed(2)}..${runs[runs.length - 1]?.toFixed(2)}`,
  );
}
