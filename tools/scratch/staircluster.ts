/** Cluster drawn stair line work per sheet and compare with the model. Diagnostic. */
import fs from "node:fs";
import { readDxf, toFeet } from "../lib/dxf.ts";

interface Seg {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}
const REACH = 4; // ft — a tread is ~3 ft, so this links a flight but not two stairs

for (const sheet of ["a101", "a102", "a002"]) {
  const segs: Seg[] = [];
  const marks: { x: number; y: number; t: string; layer: string }[] = [];
  for (const e of readDxf(`tools/out/${sheet}.dxf`)) {
    if (e.type === "LINE" && e.a && e.b && /S-STRS/i.test(e.layer)) {
      segs.push({
        x1: toFeet(e.a[0]),
        y1: toFeet(e.a[1]),
        x2: toFeet(e.b[0]),
        y2: toFeet(e.b[1]),
      });
    }
    if (e.text && /^(UP|DN)$/i.test(e.text.trim())) {
      const p = e.a;
      if (p) marks.push({ x: toFeet(p[0]), y: toFeet(p[1]), t: e.text.trim(), layer: e.layer });
    }
  }

  // union-find over segment midpoints
  const mid = segs.map((s) => [(s.x1 + s.x2) / 2, (s.y1 + s.y2) / 2] as [number, number]);
  const parent = mid.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i]!)));
  for (let i = 0; i < mid.length; i++) {
    for (let j = i + 1; j < mid.length; j++) {
      if (Math.hypot(mid[i]![0] - mid[j]![0], mid[i]![1] - mid[j]![1]) <= REACH) {
        parent[find(i)] = find(j);
      }
    }
  }
  const groups = new Map<number, number[]>();
  for (let i = 0; i < mid.length; i++) {
    const r = find(i);
    groups.set(r, [...(groups.get(r) ?? []), i]);
  }

  console.log(`\n=== ${sheet}: ${segs.length} S-STRS segments, ${groups.size} clusters ===`);
  const rows = [...groups.values()]
    .filter((g) => g.length >= 5)
    .map((g) => {
      const xs = g.flatMap((i) => [segs[i]!.x1, segs[i]!.x2]);
      const ys = g.flatMap((i) => [segs[i]!.y1, segs[i]!.y2]);
      const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
      const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
      const near = marks
        .filter((m) => Math.hypot(m.x - cx, m.y - cy) < 12)
        .map((m) => `${m.t}@${m.layer}`);
      return {
        n: g.length,
        cx,
        cy,
        w: Math.max(...xs) - Math.min(...xs),
        h: Math.max(...ys) - Math.min(...ys),
        near,
      };
    })
    .sort((a, b) => b.n - a.n);
  for (const r of rows) {
    console.log(
      `  n=${String(r.n).padStart(3)} centre=[${r.cx.toFixed(1)},${r.cy.toFixed(1)}] ` +
        `box=${r.w.toFixed(1)}x${r.h.toFixed(1)}ft  ${r.near.join(" ")}`,
    );
  }
}

const m = JSON.parse(fs.readFileSync("src/model/house.model.json", "utf8"));
console.log("\n=== model flights ===");
for (const [i, run] of m.stairs.entries()) {
  const t = run.treads;
  const xs = t.flatMap((q: number[]) => [q[0], q[2]]);
  const ys = t.flatMap((q: number[]) => [q[1], q[3]]);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const lev = m.levels.find((l: { id: string }) => l.id === run.level);
  const bot = lev.elevation + run.baseOffsetFt;
  console.log(
    `  ${run.stairId}#${i} ${run.level} n=${t.length} centre=[${cx.toFixed(1)},${cy.toFixed(1)}] ` +
      `box=${(Math.max(...xs) - Math.min(...xs)).toFixed(1)}x${(Math.max(...ys) - Math.min(...ys)).toFixed(1)}ft ` +
      `${bot.toFixed(1)}->${(bot + t.length * run.riseFt).toFixed(1)}`,
  );
}
