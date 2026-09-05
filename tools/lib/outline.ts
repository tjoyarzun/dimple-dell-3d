/**
 * Building outline as a concave hull of the roof plan's linework.
 *
 * Why a hull rather than a filled raster — three earlier attempts, recorded so
 * nobody repeats them:
 *
 *  1. Trace the paired-wall network. Pairing discards faces whose partner was
 *     never detected, so it covers ~76% of the building.
 *  2. Rasterise the floor-plan linework, morphologically close, flood-fill the
 *     outside. The 18'-0" garage door is an 18 ft hole in the perimeter; no
 *     closing radius bridges it without rounding every corner to mush.
 *  3. Same on the roof plan, which is far cleaner. Still leaks: any single gap
 *     in the perimeter lets the outside flood in, and the trace then follows an
 *     interior ridge line instead of the eaves.
 *
 * A hull has none of that failure mode. It cannot leak, because it is built
 * from the outside in. The roof plan is the right input: it is drawn as a clean
 * perimeter with no doors, no windows and little interior clutter, and the
 * eaves line is what reads as the building's extent anyway.
 */

export type Pt = [number, number];

function cross(o: Pt, a: Pt, b: Pt): number {
  return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
}

/** Andrew's monotone chain. Counter-clockwise, no repeated final point. */
export function convexHull(pts: Pt[]): Pt[] {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;

  const build = (src: Pt[]): Pt[] => {
    const out: Pt[] = [];
    for (const q of src) {
      while (out.length >= 2 && cross(out[out.length - 2]!, out[out.length - 1]!, q) <= 0) {
        out.pop();
      }
      out.push(q);
    }
    out.pop();
    return out;
  };

  return [...build(p), ...build([...p].reverse())];
}

function dist2(a: Pt, b: Pt): number {
  const dx = a[0] - b[0];
  const dy = a[1] - b[1];
  return dx * dx + dy * dy;
}

/** Perpendicular distance from p to segment ab. */
function distToSegment(p: Pt, a: Pt, b: Pt): number {
  const l2 = dist2(a, b);
  if (l2 === 0) return Math.sqrt(dist2(p, a));
  let t = ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / l2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p[0] - (a[0] + t * (b[0] - a[0])), p[1] - (a[1] + t * (b[1] - a[1])));
}

/**
 * Concave hull by edge digging.
 *
 * Start from the convex hull, then repeatedly take the longest edge and, if
 * some unused point sits close enough to it, split the edge through that point.
 * `maxEdge` bounds how long an edge may stay; `nearness` bounds how far off the
 * edge a point may be and still be considered part of the boundary.
 *
 * Digging only ever makes the outline tighter, and every candidate must lie
 * near the edge it splits, so a ridge line in the middle of the roof is never
 * pulled into the boundary.
 */
export function concaveHull(points: Pt[], maxEdge: number, nearness: number): Pt[] {
  if (points.length < 4) return convexHull(points);

  const hull = convexHull(points);
  const onHull = new Set(hull.map((p) => `${p[0]},${p[1]}`));
  const free = points.filter((p) => !onHull.has(`${p[0]},${p[1]}`));

  // An edge nothing can improve is frozen by identity, not by fiddling with the
  // length threshold — that would silently change the search for every edge.
  const frozen = new Set<string>();
  const edgeKey = (a: Pt, b: Pt): string => `${a[0]},${a[1]}|${b[0]},${b[1]}`;

  // Bounded: each iteration either consumes a point or freezes an edge.
  for (let guard = 0; guard < points.length * 4; guard++) {
    let bestEdge = -1;
    let bestLen = maxEdge;
    for (let i = 0; i < hull.length; i++) {
      const a = hull[i]!;
      const b = hull[(i + 1) % hull.length]!;
      if (frozen.has(edgeKey(a, b))) continue;
      const len = Math.sqrt(dist2(a, b));
      if (len > bestLen) {
        bestLen = len;
        bestEdge = i;
      }
    }
    if (bestEdge === -1) break;

    const a = hull[bestEdge]!;
    const b = hull[(bestEdge + 1) % hull.length]!;

    let pick = -1;
    let pickScore = Infinity;
    for (let k = 0; k < free.length; k++) {
      const p = free[k]!;
      const d = distToSegment(p, a, b);
      if (d > nearness || d < 1e-9) continue;
      // Prefer the point that splits the edge most evenly, so the outline
      // follows the boundary rather than nicking a corner.
      const score = Math.max(dist2(p, a), dist2(p, b));
      if (score < pickScore) {
        pickScore = score;
        pick = k;
      }
    }

    if (pick === -1) {
      frozen.add(edgeKey(a, b));
      continue;
    }

    hull.splice(bestEdge + 1, 0, free[pick]!);
    free.splice(pick, 1);
  }

  return hull;
}

export function polygonArea(pts: Pt[]): number {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]!;
    const q = pts[(i + 1) % pts.length]!;
    a += p[0] * q[1] - q[0] * p[1];
  }
  return Math.abs(a) / 2;
}
