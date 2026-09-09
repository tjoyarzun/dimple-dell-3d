import { rectComponents } from "./lib/slab.ts";
/**
 * Measure the model's defects, so a quality pass fixes the biggest ones rather
 * than the most visible ones. Run: pnpm model:audit
 */
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
type Rect = [number, number, number, number];
interface Model {
  levels: { id: string; elevation: number; slab: Rect[]; deck: Rect[] }[];
  frames: { id: string; rotationDeg: number; origin: [number, number] }[];
  walls: { id: string; level: string; frame: string; start: [number, number]; end: [number, number]; thickness: number; height: number | null; corner?: boolean; openings: { ref: string; offset: number }[] }[];
  openings: Record<string, { kind: string; width: number; height: number; sill: number | null }>;
  rooms: { num: string; name: string; level: string; regionIndex: number | null }[];
  roomRegions: Rect[][];
  roof: { level: string; topFt: number; rects: Rect[] }[];
  railings: { level: string; a: [number, number]; b: [number, number] }[];
  stairs: { id: string; stairId: string; level: string; treads: number[][] }[];
  driveway: { level: string; rects: Rect[] };
}
const m = JSON.parse(readFileSync(join(HERE, "..", "src", "model", "house.model.json"), "utf8")) as Model;

const toPlan = (p: readonly [number, number], frameId: string): [number, number] => {
  const f = m.frames.find((x) => x.id === frameId)!;
  const t = (f.rotationDeg * Math.PI) / 180;
  return [p[0] * Math.cos(t) - p[1] * Math.sin(t) + f.origin[0], p[0] * Math.sin(t) + p[1] * Math.cos(t) + f.origin[1]];
};
const d2s = (p: number[], a: number[], b: number[]): number => {
  const dx = b[0]! - a[0]!, dy = b[1]! - a[1]!, l2 = dx * dx + dy * dy;
  const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0]! - a[0]!) * dx + (p[1]! - a[1]!) * dy) / l2));
  return Math.hypot(p[0]! - (a[0]! + t * dx), p[1]! - (a[1]! + t * dy));
};

/** Rasterise rects and report area, enclosed voids, and perimeter roughness. */
function analyse(rects: Rect[], label: string): void {
  if (rects.length === 0) { console.log(`  ${label.padEnd(18)} EMPTY`); return; }
  const C = 0.25;
  const xs = rects.flatMap((r) => [r[0], r[0] + r[2]]);
  const ys = rects.flatMap((r) => [r[1], r[1] + r[3]]);
  const x0 = Math.min(...xs) - 1, y0 = Math.min(...ys) - 1;
  const w = Math.ceil((Math.max(...xs) + 1 - x0) / C), h = Math.ceil((Math.max(...ys) + 1 - y0) / C);
  const solid = new Uint8Array(w * h);
  for (const [rx, ry, rw, rh] of rects)
    for (let y = Math.round((ry - y0) / C); y < Math.round((ry + rh - y0) / C); y++)
      for (let x = Math.round((rx - x0) / C); x < Math.round((rx + rw - x0) / C); x++)
        if (x >= 0 && y >= 0 && x < w && y < h) solid[y * w + x] = 1;

  const outside = new Uint8Array(w * h);
  const st: number[] = [];
  const push = (i: number): void => { if (solid[i] === 0 && outside[i] === 0) { outside[i] = 1; st.push(i); } };
  for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
  while (st.length) { const i = st.pop()!, x = i % w, y = (i / w) | 0;
    if (x > 0) push(i - 1); if (x < w - 1) push(i + 1); if (y > 0) push(i - w); if (y < h - 1) push(i + w); }

  let voids = 0, area = 0, perim = 0;
  for (let i = 0; i < solid.length; i++) {
    if (solid[i] === 0 && outside[i] === 0) voids++;
    if (solid[i] !== 1) continue;
    area++;
    const x = i % w, y = (i / w) | 0;
    for (const [nx, ny] of [[x-1,y],[x+1,y],[x,y-1],[x,y+1]] as [number,number][])
      if (nx < 0 || ny < 0 || nx >= w || ny >= h || solid[ny * w + nx] !== 1) perim++;
  }
  const areaSF = area * C * C;
  // Roughness: measured perimeter vs the perimeter of a circle of equal area.
  // A clean rectangle scores near 1.2; a staircased edge climbs well above it.
  const ideal = 2 * Math.sqrt(Math.PI * areaSF);
  console.log(
    `  ${label.padEnd(18)} ${areaSF.toFixed(0).padStart(5)} SF  ${String(rects.length).padStart(4)} rects  ` +
    `voids ${(voids * C * C).toFixed(1).padStart(6)} SF  roughness ${(perim * C / ideal).toFixed(2)}` +
      // Several components is normal — a house has more than one deck. What is
      // not normal is a tiny one: a disconnected patch of a few square feet is
      // decking floating in mid air, and one was only found by eye, west of the
      // garage's south-west corner. `dropSlivers` removes them; this reports
      // whatever survives so the next one does not need spotting.
      (() => {
        const groups = rectComponents(rects as never);
        if (groups.length <= 1) return "";
        const sf = groups.map((g) => g.reduce((t, r) => t + r[2] * r[3], 0)).sort((a, b) => b - a);
        return `  parts ${sf.length} (smallest ${sf[sf.length - 1]!.toFixed(1)} SF)`;
      })(),
  );
}

console.log("=== areas: voids and edge roughness (1.0 = a circle, ~1.2 = a clean rectangle) ===");
for (const l of m.levels) { analyse(l.slab, `${l.id} slab`); analyse(l.deck, `${l.id} deck`); }
for (const r of m.roof) analyse(r.rects, `roof +${r.topFt.toFixed(1)}`);
analyse(m.driveway.rects, "driveway");
m.roomRegions.forEach((r, i) => analyse(r, `region ${i}`));

console.log("\n=== walls ===");
const W = m.walls.map((w) => ({ ...w, pa: toPlan(w.start, w.frame), pb: toPlan(w.end, w.frame) }));
let touch = 0, freeEnd = 0;
const freeList: string[] = [];
for (const w of W) for (const e of [w.pa, w.pb]) {
  const meets = W.some((o) => o.id !== w.id && o.level === w.level && d2s(e, o.pa, o.pb) < 0.35);
  if (meets) touch++; else { freeEnd++; if (freeList.length < 8) freeList.push(`${w.id}@${e.map((v)=>v.toFixed(0)).join(",")}`); }
}
console.log(`  endpoints touching ${touch}, free ${freeEnd} (${((touch/(touch+freeEnd))*100).toFixed(0)}% joined)`);
console.log(`  free: ${freeList.join("  ")}`);
// Corner returns are DELIBERATELY short — a return is as long as the step in
// the facade. Counting them here would retire the metric as a noise detector.
const shorty = m.walls.filter(
  (w) => !w.corner && Math.hypot(w.end[0] - w.start[0], w.end[1] - w.start[1]) < 1.5,
);
console.log(
  `  walls under 1.5 ft: ${shorty.length} (excluding ${m.walls.filter((w) => w.corner).length} corner returns)`,
);

/*
 * Coplanar faces, which show up as FLICKER rather than as a hole.
 *
 * Two overlapping walls whose faces land in the same plane, facing the same
 * way, both render at the same depth and the winner changes as the camera
 * moves. It is invisible in the code and unmistakable on screen, so it needs a
 * number here. Backface culling means face-to-face CONTACT is fine — only
 * same-facing faces in one plane fight.
 *
 * Two ways this has happened: growing a wall into a collinear neighbour to
 * fill a corner that was not there, and emitting one corner return per PAIR of
 * walls at a corner where three runs meet.
 */
const bearingOf = (a: readonly [number, number], b: readonly [number, number]): number => {
  const d = (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
  return ((d % 180) + 180) % 180;
};
let coplanar = 0;
const coplanarList: string[] = [];
for (let i = 0; i < W.length; i++) {
  for (let j = i + 1; j < W.length; j++) {
    const A = W[i]!;
    const B = W[j]!;
    if (A.level !== B.level) continue;
    const delta = Math.abs(bearingOf(A.pa, A.pb) - bearingOf(B.pa, B.pb));
    if (Math.min(delta, 180 - delta) > 5) continue;

    const la = Math.hypot(A.pb[0] - A.pa[0], A.pb[1] - A.pa[1]) || 1;
    const ux = (A.pb[0] - A.pa[0]) / la;
    const uy = (A.pb[1] - A.pa[1]) / la;
    // Do they overlap along their shared direction at all?
    const along = (p: readonly [number, number]): number =>
      (p[0] - A.pa[0]) * ux + (p[1] - A.pa[1]) * uy;
    const lo = Math.min(along(B.pa), along(B.pb));
    const hi = Math.max(along(B.pa), along(B.pb));
    if (hi < 0.05 || lo > la - 0.05) continue;

    const perp = (B.pa[0] - A.pa[0]) * -uy + (B.pa[1] - A.pa[1]) * ux;
    // Faces of A at +/- tA/2; of B at perp +/- tB/2. Same-facing pairs align
    // when the centrelines coincide, or when the offset is half the difference
    // in thickness.
    const gaps = [
      Math.abs(perp),
      Math.abs(perp - (A.thickness - B.thickness) / 2),
      Math.abs(perp + (A.thickness - B.thickness) / 2),
    ];
    if (Math.min(...gaps) > 0.02) continue;
    coplanar++;
    if (coplanarList.length < 6) coplanarList.push(`${A.id}/${B.id}`);
  }
}
console.log(`  coplanar overlapping faces (flicker): ${coplanar}`);
if (coplanar > 0) console.log(`    ${coplanarList.join("  ")}`);

console.log("\n=== rooms and openings ===");
console.log(`  rooms with no traced region: ${m.rooms.filter((r) => r.regionIndex === null).length} of ${m.rooms.length}`);
const placed = m.walls.reduce((n, w) => n + w.openings.length, 0);
console.log(`  openings placed: ${placed}`);
const noSill = Object.entries(m.openings).filter(([, o]) => o.sill === null).map(([k]) => k);
console.log(`  opening types with no sill (unpunched): ${noSill.length ? noSill.join(", ") : "none"}`);

console.log("\n=== railings ===");
let onWall = 0;
for (const r of m.railings) {
  const mid = [(r.a[0]+r.b[0])/2, (r.a[1]+r.b[1])/2];
  if (W.some((w) => w.level === r.level && d2s(mid, w.pa, w.pb) < 0.6)) onWall++;
}
console.log(`  railings within 0.6 ft of a wall centreline: ${onWall} of ${m.railings.length}`);
