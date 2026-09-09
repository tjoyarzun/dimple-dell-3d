/**
 * The building's closed perimeter, traced from the footing plan.
 *
 * ## Why this is needed
 *
 * The walkthrough had no walls. With every doorway in the model sealed shut, a
 * flood through the collision barriers from inside a room covered 29,079 SF on
 * L1 and 30,569 SF on L2 — against levels of 1,755 and 1,245 SF conditioned —
 * and escaped outdoors. All 37 labelled rooms stayed reachable with all doors
 * closed. The player was not walking through doorways; they were walking
 * through the walls.
 *
 * `agent-docs/extraction.md` records four failed attempts to derive the
 * exterior boundary from A101/A102 and concludes it must be authored by hand:
 * the floor plans' perimeter is genuinely broken, by the 18 ft garage door, by
 * walls the pairing never saw, and by site linework indistinguishable from
 * building linework. Measured again here: `A-WALL` on A102 encloses 54 SF, and
 * adding `I-WALL`, `S-FNDN` and `A-GENM` gets it to 147 SF. It does not close.
 *
 * ## The fifth approach, which does work
 *
 * **A050, the footing and foundation plan.** A foundation is continuous by
 * necessity — it has no doorways to leak through — and its `S-FNDN` layer
 * encloses 2,145 SF at a 0.25 ft raster, first time, with no gap bridging and
 * no closing radius. That is the perimeter, drawn by the architect.
 *
 * The catch is that A050 is drawn at a different origin from the floor plans,
 * which is why this went unnoticed: its coordinates look plausible and are
 * 605 ft away. Registration is exact rather than fitted — see `registerByGrid`.
 *
 * ⚠️ The traced line is the OUTER face of the footings, which stands about a
 * foot beyond the wall face above it. As a barrier that is generous by that
 * foot: you can get a foot closer to an exterior wall than you could in life.
 * Stated rather than corrected, because the alternative is to invent an offset,
 * and the question this answers — can I walk out of the house — is unaffected.
 */
import { readDxf, segmentsOnLayers, segLen, segBear, type Seg } from "./dxf.ts";

/** A registration between two sheets of the set. */
export interface GridRegistration {
  dx: number;
  dy: number;
  /** Grid lines paired, and the worst residual in feet. */
  lines: number;
  residualFt: number;
}

/**
 * Register one sheet against another using the structural grid.
 *
 * `registerRcp` in rcp.ts solves the same problem by voting over wall segments
 * that agree in length, bearing and Y. That cannot work here: A050 is a FOOTING
 * plan, so its linework is footing outlines rather than the walls above, and
 * there is very little for wall-segment voting to match.
 *
 * The grid is the right anchor and a better one. It is the datum the drawing
 * itself uses to relate its sheets, all four sheets carry the same 24 segments,
 * and matching it is exact — 19 lines pair with a residual of 0.0000 ft, so
 * nothing here is fitted to the building's own shape. A grid line is identified
 * by its bearing and its perpendicular offset, which is what a grid line IS.
 */
export function registerByGrid(fromPath: string, toPath: string): GridRegistration | null {
  const lines = (path: string) =>
    segmentsOnLayers(readDxf(path), new Set(["S-GRID"]))
      .filter((s) => segLen(s) > 20)
      .map((s) => {
        const b = ((segBear(s) % 180) + 180) % 180;
        const r = (b * Math.PI) / 180;
        const nx = -Math.sin(r);
        const ny = Math.cos(r);
        return { b: Number(b.toFixed(2)), nx, ny, off: s.a[0] * nx + s.a[1] * ny };
      });

  const from = lines(fromPath);
  const to = lines(toPath);
  if (from.length < 6 || to.length < 6) return null;

  // One equation per paired line: n . d = delta.
  const rows: [number, number, number][] = [];
  for (const bearing of new Set(from.map((l) => l.b))) {
    const a = from.filter((l) => l.b === bearing).sort((p, q) => p.off - q.off);
    const c = to.filter((l) => Math.abs(l.b - bearing) < 0.5).sort((p, q) => p.off - q.off);
    // A bearing with different counts on the two sheets is not a safe pairing.
    if (a.length !== c.length || a.length === 0) continue;
    a.forEach((l, i) => rows.push([l.nx, l.ny, c[i]!.off - l.off]));
  }
  if (rows.length < 6) return null;

  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  let sxd = 0;
  let syd = 0;
  for (const [nx, ny, d] of rows) {
    sxx += nx * nx;
    sxy += nx * ny;
    syy += ny * ny;
    sxd += nx * d;
    syd += ny * d;
  }
  const det = sxx * syy - sxy * sxy;
  if (Math.abs(det) < 1e-9) return null;
  const dx = (sxd * syy - syd * sxy) / det;
  const dy = (syd * sxx - sxd * sxy) / det;

  let residualFt = 0;
  for (const [nx, ny, d] of rows) {
    residualFt = Math.max(residualFt, Math.abs(nx * dx + ny * dy - d));
  }
  return { dx, dy, lines: rows.length, residualFt };
}

/** A traced perimeter and the numbers that say whether to trust it. */
export interface TracedEnvelope {
  /** Closed polygon in the TARGET sheet's plan coordinates, feet. */
  polygon: [number, number][];
  /** Area the raster enclosed, before simplification. */
  rasterSF: number;
  /** Area of the simplified polygon. Should track rasterSF closely. */
  polygonSF: number;
}

/**
 * Trace the closed outline of whatever the given linework encloses.
 *
 * Rasterise, flood from outside the extent, then walk the boundary of what the
 * flood could not reach and simplify it. Deliberately NOT a hull and NOT a gap
 * bridge — both were tried on the floor plans and recorded as failures. This
 * only works at all because a foundation is continuous.
 *
 * Returns null when the linework does not enclose a plausible building, which
 * is the check that stops a silently-open trace becoming a silently-open
 * envelope.
 */
export function traceEnvelope(
  segs: Seg[],
  opts: { cellFt?: number; simplifyFt?: number; minSF?: number } = {},
): TracedEnvelope | null {
  const cell = opts.cellFt ?? 0.25;
  const simplify = opts.simplifyFt ?? 0.5;
  const minSF = opts.minSF ?? 500;
  if (segs.length === 0) return null;

  const pad = 4;
  const xs = segs.flatMap((s) => [s.a[0], s.b[0]]);
  const ys = segs.flatMap((s) => [s.a[1], s.b[1]]);
  const x0 = Math.min(...xs) - pad;
  const y0 = Math.min(...ys) - pad;
  const nx = Math.ceil((Math.max(...xs) + pad - x0) / cell) + 1;
  const ny = Math.ceil((Math.max(...ys) + pad - y0) / cell) + 1;
  if (nx * ny > 8e6) return null;

  const wall = new Uint8Array(nx * ny);
  for (const s of segs) {
    const n = Math.max(1, Math.ceil(segLen(s) / (cell * 0.4)));
    for (let k = 0; k <= n; k++) {
      const i = Math.round((s.a[0] + ((s.b[0] - s.a[0]) * k) / n - x0) / cell);
      const j = Math.round((s.a[1] + ((s.b[1] - s.a[1]) * k) / n - y0) / cell);
      if (i >= 0 && j >= 0 && i < nx && j < ny) wall[j * nx + i] = 1;
    }
  }

  const outside = new Uint8Array(nx * ny);
  const stack = new Int32Array(nx * ny);
  let sp = 0;
  stack[sp++] = 0;
  outside[0] = 1;
  while (sp > 0) {
    const k = stack[--sp]!;
    const i = k % nx;
    const j = (k - i) / nx;
    for (const [di, dj] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const ni = i + di;
      const nj = j + dj;
      if (ni < 0 || nj < 0 || ni >= nx || nj >= ny) continue;
      const m = nj * nx + ni;
      if (outside[m] || wall[m]) continue;
      outside[m] = 1;
      stack[sp++] = m;
    }
  }

  let inside = 0;
  for (let k = 0; k < nx * ny; k++) if (!wall[k] && !outside[k]) inside++;
  const rasterSF = inside * cell * cell;
  if (rasterSF < minSF) return null;

  // "Solid" is everything the flood could not reach: the building and its own
  // linework. Walk its boundary with a right-hand rule.
  const solid = (i: number, j: number): boolean =>
    i >= 0 && j >= 0 && i < nx && j < ny && outside[j * nx + i] === 0;
  let sx = -1;
  let sy = -1;
  for (let j = 0; j < ny && sy < 0; j++) {
    for (let i = 0; i < nx; i++) {
      if (solid(i, j)) {
        sx = i;
        sy = j;
        break;
      }
    }
  }
  if (sx < 0) return null;

  const dirs = [
    [1, 0],
    [0, 1],
    [-1, 0],
    [0, -1],
  ] as const;
  const ring: [number, number][] = [];
  let ci = sx;
  let cj = sy;
  let dir = 0;
  for (let guard = 0; guard < nx * ny * 8; guard++) {
    ring.push([x0 + ci * cell, y0 + cj * cell]);
    let moved = false;
    // Turn left first, then straight, right, back — hugs the boundary.
    for (const t of [3, 0, 1, 2]) {
      const d = (dir + t) % 4;
      const [dx, dy] = dirs[d]!;
      if (solid(ci + dx, cj + dy)) {
        ci += dx;
        cj += dy;
        dir = d;
        moved = true;
        break;
      }
    }
    if (!moved) break;
    if (ci === sx && cj === sy) break;
  }
  if (ring.length < 12) return null;

  const polygon = douglasPeucker(ring, simplify);
  return { polygon, rasterSF, polygonSF: Math.abs(shoelace(polygon)) };
}

/** Signed area; sign tells winding. */
export function shoelace(p: readonly [number, number][]): number {
  let a = 0;
  for (let i = 0; i < p.length; i++) {
    const q = p[(i + 1) % p.length]!;
    a += p[i]![0] * q[1] - q[0] * p[i]![1];
  }
  return a / 2;
}

/** Iterative Douglas-Peucker. Iterative because the ring can be thousands long. */
function douglasPeucker(points: readonly [number, number][], epsilon: number): [number, number][] {
  const n = points.length;
  const keep = new Uint8Array(n);
  keep[0] = 1;
  keep[n - 1] = 1;
  const work: [number, number][] = [[0, n - 1]];
  while (work.length > 0) {
    const [lo, hi] = work.pop()!;
    if (hi <= lo + 1) continue;
    const [ax, ay] = points[lo]!;
    const [bx, by] = points[hi]!;
    const len = Math.hypot(bx - ax, by - ay) || 1;
    let worst = 0;
    let at = lo;
    for (let k = lo + 1; k < hi; k++) {
      const [px, py] = points[k]!;
      const d = Math.abs((bx - ax) * (ay - py) - (ax - px) * (by - ay)) / len;
      if (d > worst) {
        worst = d;
        at = k;
      }
    }
    if (worst > epsilon) {
      keep[at] = 1;
      work.push([lo, at], [at, hi]);
    }
  }
  const out: [number, number][] = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push([points[i]![0], points[i]![1]]);
  return out;
}
