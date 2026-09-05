/**
 * Building footprint, derived offline from the sheet's raw linework.
 *
 * Two earlier attempts and why they failed, so nobody repeats them:
 *
 *  1. Trace the outline of the *paired walls*. Wall pairing discards any face
 *     whose partner was never detected, so the network covers only ~76% of the
 *     building. Morphological closing converged at ~1,330 SF against ~1,735
 *     expected no matter how large the radius went.
 *  2. Close small gaps only. The dangling endpoints are missing walls, not
 *     misaligned corners, so there is nothing on the far side to close to.
 *
 * This works on the raw heavy linework instead — every wall face the sheet
 * draws, whether or not it found a partner. That is far more complete, at the
 * cost of also containing furniture and fixtures, which do not matter because
 * they are strictly inside the envelope we are tracing.
 *
 * Runs offline; the result is stored in the model as `levels[].footprint`, so
 * it is inspectable and hand-correctable like every other number.
 */
import type { Segment } from "./svg-segments.ts";
import { segLength, segBearing, bearingDelta } from "./svg-segments.ts";
import { UNITS_PER_FOOT } from "./walls.ts";

/** Grid resolution. Fine enough that a 10-degree wall does not look stepped. */
const CELL_FT = 0.25;
/**
 * Isotropic closing radius. Kept SMALL on purpose.
 *
 * Door openings are bridged by `bridgeCollinear` instead, because they are gaps
 * along a straight wall line. Using dilation for them would need a radius over
 * 9 ft (the garage door D217A is 18'-0" wide) and would round every concave
 * corner of the building by the same amount.
 */
const CLOSE_RADIUS_FT = 2;
/**
 * Longest gap treated as an opening rather than a missing wall. The widest door
 * on A501 is the 18'-0" garage door, so this must clear it.
 */
const BRIDGE_GAP_FT = 20;
/** Remove protrusions thinner than twice this — annotation spurs, not building. */
const OPEN_RADIUS_FT = 1.5;
/** Douglas-Peucker tolerance when simplifying the traced outline. */
const SIMPLIFY_FT = 0.7;
/** Ignore specks — stray walls detached from the building. */
const MIN_AREA_SF = 60;

interface Grid {
  w: number;
  h: number;
  minX: number;
  minY: number;
  cells: Uint8Array;
}

function makeGrid(segs: PlanSeg[], closeRadiusFt: number): Grid | null {
  if (segs.length === 0) return null;

  const pad = closeRadiusFt * 2 + 2;
  const xs = segs.flatMap((s) => [s.ax, s.bx]);
  const ys = segs.flatMap((s) => [s.ay, s.by]);
  const minX = Math.min(...xs) - pad;
  const minY = Math.min(...ys) - pad;
  const w = Math.ceil((Math.max(...xs) + pad - minX) / CELL_FT);
  const h = Math.ceil((Math.max(...ys) + pad - minY) / CELL_FT);

  const cells = new Uint8Array(w * h);
  for (const s of segs) {
    // Walk the segment, stamping a disc of its half-thickness at each step.
    const len = Math.hypot(s.bx - s.ax, s.by - s.ay);
    const steps = Math.max(1, Math.ceil(len / (CELL_FT * 0.5)));
    const r = Math.max(s.thickness / 2, CELL_FT);
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      stampDisc(
        cells,
        w,
        h,
        (s.ax + (s.bx - s.ax) * t - minX) / CELL_FT,
        (s.ay + (s.by - s.ay) * t - minY) / CELL_FT,
        r / CELL_FT,
      );
    }
  }
  return { w, h, minX, minY, cells };
}

export interface PlanSeg {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  thickness: number;
}

/**
 * Heavy, building-aligned linework, converted to feet in page space.
 *
 * Filters, in order of how much they matter:
 *  - stroke width >= 4 drops flattened text glyphs and hatch ticks
 *  - page-aligned (within 1.5 deg of 0/90) drops the sheet border, title block
 *    and schedule rules; the building is rotated on the sheet so none of it is
 *  - frame-aligned keeps only linework belonging to one of the two blocks,
 *    which drops leader lines and most annotation
 */
export function planSegments(
  segments: Segment[],
  frameRotations: number[],
  opts: { requireFrameAligned?: boolean } = {},
): PlanSeg[] {
  const requireFrameAligned = opts.requireFrameAligned ?? true;
  const out: PlanSeg[] = [];
  for (const s of segments) {
    if (s.w < 4) continue;
    if (segLength(s) < 12) continue; // 8 inches
    const b = segBearing(s);
    // Both axes — a vertical border rule is just as page-aligned as a
    // horizontal one, and bearingDelta(90, 0) is 90, not 0.
    if (bearingDelta(b, 0) < 1.5 || bearingDelta(b, 90) < 1.5) continue;
    // Floor plans are dense with annotation, so frame alignment is a useful
    // filter there. A ROOF plan is not: its outline includes rake and hip edges
    // at angles belonging to neither frame, and dropping them opens the
    // boundary and lets the fill escape.
    if (requireFrameAligned && !frameRotations.some((f) => bearingDelta(b % 90, f) < 1.5)) continue;
    out.push({
      ax: s.x1 / UNITS_PER_FOOT,
      ay: s.y1 / UNITS_PER_FOOT,
      bx: s.x2 / UNITS_PER_FOOT,
      by: s.y2 / UNITS_PER_FOOT,
      // Linework has no thickness of its own; stamp a thin ribbon.
      thickness: 0.35,
    });
  }
  return out;
}

function stampDisc(
  cells: Uint8Array,
  w: number,
  h: number,
  cx: number,
  cy: number,
  r: number,
): void {
  const r2 = r * r;
  const x0 = Math.max(0, Math.floor(cx - r));
  const x1 = Math.min(w - 1, Math.ceil(cx + r));
  const y0 = Math.max(0, Math.floor(cy - r));
  const y1 = Math.min(h - 1, Math.ceil(cy + r));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      if (dx * dx + dy * dy <= r2) cells[y * w + x] = 1;
    }
  }
}

/**
 * Chebyshev-distance morphology. A square structuring element is a visible
 * approximation for a single pass, but dilate-then-erode by the same radius
 * cancels the bias, and it is O(n) per pass rather than O(n r^2).
 */
function morph(src: Uint8Array, w: number, h: number, radius: number, dilate: boolean): Uint8Array {
  const target = dilate ? 1 : 0;
  let cur = src;
  for (let pass = 0; pass < radius; pass++) {
    const next = new Uint8Array(cur.length);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        let hit = cur[i] === target;
        if (!hit) {
          for (let dy = -1; dy <= 1 && !hit; dy++) {
            for (let dx = -1; dx <= 1 && !hit; dx++) {
              const nx = x + dx;
              const ny = y + dy;
              // Treat outside the grid as background.
              const v = nx < 0 || ny < 0 || nx >= w || ny >= h ? 0 : cur[ny * w + nx];
              if (v === target) hit = true;
            }
          }
        }
        next[i] = hit ? target : dilate ? 0 : 1;
      }
    }
    cur = next;
  }
  return cur;
}

/** Everything reachable from the border is outside; the rest is the building. */
function fillInterior(cells: Uint8Array, w: number, h: number): Uint8Array {
  const outside = new Uint8Array(cells.length);
  const stack: number[] = [];
  const push = (i: number): void => {
    if (cells[i] === 0 && outside[i] === 0) {
      outside[i] = 1;
      stack.push(i);
    }
  };
  for (let x = 0; x < w; x++) {
    push(x);
    push((h - 1) * w + x);
  }
  for (let y = 0; y < h; y++) {
    push(y * w);
    push(y * w + w - 1);
  }
  while (stack.length > 0) {
    const i = stack.pop()!;
    const x = i % w;
    const y = (i / w) | 0;
    if (x > 0) push(i - 1);
    if (x < w - 1) push(i + 1);
    if (y > 0) push(i - w);
    if (y < h - 1) push(i + w);
  }

  const solid = new Uint8Array(cells.length);
  for (let i = 0; i < cells.length; i++) solid[i] = outside[i] === 1 ? 0 : 1;
  return solid;
}

/** Trace the boundary of each solid region as a closed loop of grid edges. */
function traceLoops(solid: Uint8Array, g: Grid): [number, number][][] {
  const { w, h } = g;
  const at = (x: number, y: number): number =>
    x < 0 || y < 0 || x >= w || y >= h ? 0 : solid[y * w + x]!;

  // Collect boundary edges as directed segments so they chain consistently.
  const edges = new Map<string, [number, number]>();
  const key = (p: [number, number]): string => `${p[0]},${p[1]}`;
  const add = (a: [number, number], b: [number, number]): void => {
    edges.set(key(a), b);
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (at(x, y) !== 1) continue;
      // Wind counter-clockwise in grid space so loops are consistently oriented.
      if (at(x, y - 1) === 0) add([x, y], [x + 1, y]);
      if (at(x + 1, y) === 0) add([x + 1, y], [x + 1, y + 1]);
      if (at(x, y + 1) === 0) add([x + 1, y + 1], [x, y + 1]);
      if (at(x - 1, y) === 0) add([x, y + 1], [x, y]);
    }
  }

  const loops: [number, number][][] = [];
  while (edges.size > 0) {
    const startKey = edges.keys().next().value as string;
    const start = startKey.split(",").map(Number) as [number, number];
    const loop: [number, number][] = [];
    let cur = start;
    // Guard against a malformed chain rather than spinning forever.
    for (let guard = 0; guard < edges.size + 8; guard++) {
      const next = edges.get(key(cur));
      if (!next) break;
      edges.delete(key(cur));
      loop.push(cur);
      cur = next;
      if (cur[0] === start[0] && cur[1] === start[1]) break;
    }
    if (loop.length >= 4) loops.push(loop);
  }

  return loops.map((loop) =>
    loop.map(([gx, gy]) => [g.minX + gx * CELL_FT, g.minY + gy * CELL_FT] as [number, number]),
  );
}

function polygonArea(pts: [number, number][]): number {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]!;
    const q = pts[(i + 1) % pts.length]!;
    a += p[0] * q[1] - q[0] * p[1];
  }
  return Math.abs(a) / 2;
}

/** Douglas-Peucker, to turn the grid staircase back into straight runs. */
function simplify(pts: [number, number][], tol: number): [number, number][] {
  if (pts.length < 3) return pts;

  const dist = (p: [number, number], a: [number, number], b: [number, number]): number => {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const l2 = dx * dx + dy * dy;
    if (l2 === 0) return Math.hypot(p[0] - a[0], p[1] - a[1]);
    let t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
  };

  const run = (lo: number, hi: number, keep: boolean[]): void => {
    let worst = -1;
    let worstI = -1;
    for (let i = lo + 1; i < hi; i++) {
      const d = dist(pts[i]!, pts[lo]!, pts[hi]!);
      if (d > worst) {
        worst = d;
        worstI = i;
      }
    }
    if (worst > tol && worstI > 0) {
      keep[worstI] = true;
      run(lo, worstI, keep);
      run(worstI, hi, keep);
    }
  };

  const keep = new Array<boolean>(pts.length).fill(false);
  keep[0] = true;
  keep[pts.length - 1] = true;
  run(0, pts.length - 1, keep);
  return pts.filter((_, i) => keep[i]);
}

export interface Footprint {
  /** Outer boundary in page coordinates, feet. */
  outline: [number, number][];
  areaSF: number;
}

/**
 * Footprint polygons for one level, largest first. Usually one, but a detached
 * mass (the garage wing when its link is missing) can produce more.
 */
/**
 * Join gaps along the same wall line — doorways, garage doors, and stretches
 * where pairing simply missed a face. Unlike dilation this only closes ALONG a
 * line, so corners and genuine building steps are untouched.
 */
export function bridgeCollinear(segs: PlanSeg[], frameRotations: number[]): PlanSeg[] {
  const out = [...segs];

  for (const rot of frameRotations) {
    const t = (-rot * Math.PI) / 180;
    const c = Math.cos(t);
    const sn = Math.sin(t);
    const fwd = (x: number, y: number): [number, number] => [x * c - y * sn, x * sn + y * c];
    const back = (x: number, y: number): [number, number] => [
      x * Math.cos(-t) - y * Math.sin(-t),
      x * Math.sin(-t) + y * Math.cos(-t),
    ];

    // Bucket by axis and perpendicular offset, then bridge along each line.
    const lines = new Map<string, { a: number; b: number }[]>();
    for (const s of segs) {
      const [ax, ay] = fwd(s.ax, s.ay);
      const [bx, by] = fwd(s.bx, s.by);
      const dx = Math.abs(bx - ax);
      const dy = Math.abs(by - ay);
      if (Math.min(dx, dy) > 0.4) continue; // not aligned to this frame
      const horiz = dx >= dy;
      const off = horiz ? (ay + by) / 2 : (ax + bx) / 2;
      const key = `${horiz ? "h" : "v"}:${(Math.round(off / 0.35) * 0.35).toFixed(2)}`;
      if (!lines.has(key)) lines.set(key, []);
      lines.get(key)!.push(
        horiz
          ? { a: Math.min(ax, bx), b: Math.max(ax, bx) }
          : { a: Math.min(ay, by), b: Math.max(ay, by) },
      );
    }

    for (const [key, spans] of lines) {
      const [kind, offStr] = key.split(":");
      const off = Number(offStr);
      spans.sort((p, q) => p.a - q.a);
      for (let i = 0; i + 1 < spans.length; i++) {
        const gap = spans[i + 1]!.a - spans[i]!.b;
        if (gap <= 0.01 || gap > BRIDGE_GAP_FT) continue;
        const p =
          kind === "h"
            ? back(spans[i]!.b, off)
            : back(off, spans[i]!.b);
        const q =
          kind === "h"
            ? back(spans[i + 1]!.a, off)
            : back(off, spans[i + 1]!.a);
        out.push({ ax: p[0], ay: p[1], bx: q[0], by: q[1], thickness: 0.35 });
      }
    }
  }

  return out;
}

export function buildFootprint(
  segs: PlanSeg[],
  closeRadiusFt: number = CLOSE_RADIUS_FT,
): Footprint[] {
  const grid = makeGrid(segs, closeRadiusFt);
  if (!grid) return [];

  const r = Math.round(closeRadiusFt / CELL_FT);
  const closed = morph(morph(grid.cells, grid.w, grid.h, r, true), grid.w, grid.h, r, false);
  const filled = fillInterior(closed, grid.w, grid.h);

  // Opening (erode then dilate) shaves thin protrusions — leader lines and
  // section marks that survived filtering and would otherwise trace as wedges.
  const o = Math.round(OPEN_RADIUS_FT / CELL_FT);
  const solid = morph(morph(filled, grid.w, grid.h, o, false), grid.w, grid.h, o, true);

  return traceLoops(solid, grid)
    .map((loop) => simplify(loop, SIMPLIFY_FT))
    .map((outline) => ({ outline, areaSF: polygonArea(outline) }))
    .filter((f) => f.areaSF >= MIN_AREA_SF)
    .sort((a, b) => b.areaSF - a.areaSF);
}
