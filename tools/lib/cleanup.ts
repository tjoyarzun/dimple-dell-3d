/**
 * Tidy the detected wall network: snap, merge, and close the gaps that are
 * extraction artefacts rather than real openings.
 *
 * The measured defect before this runs is ~31% (L1) and ~37% (L2) of wall
 * endpoints with nothing within a foot — corners that stop short, faces broken
 * into pieces at jambs and columns, and offsets that disagree by an inch.
 *
 * The one rule that keeps this honest: **only close gaps under 1 foot.** The
 * narrowest door on A501 is 2'-0", so a 1 ft threshold cannot seal a real
 * doorway. Anything wider is left alone, even though closing it would make the
 * envelope tidier — a watertight model you cannot walk through is worse than an
 * honest one with holes.
 */
import type { DraftWall } from "./walls.ts";

/** Offsets closer than this are the same line, misread by an inch or two. */
const SNAP_OFFSET_FT = 0.35;
/** Collinear pieces separated by less than this are one wall. */
const CLOSE_GAP_FT = 1.0;
/** Reach this far to meet a crossing wall and form a proper corner. */
const EXTEND_FT = 1.5;

type Axis = "x" | "y";

interface Run {
  axis: Axis;
  frame: string;
  /** Perpendicular position of the wall's centreline. */
  off: number;
  /** Extent along the wall's own direction. */
  a: number;
  b: number;
  thicknessIn: number;
}

function toRun(w: DraftWall): Run {
  const axis: Axis = Math.abs(w.end[0] - w.start[0]) >= Math.abs(w.end[1] - w.start[1]) ? "x" : "y";
  const [a, b] =
    axis === "x"
      ? [Math.min(w.start[0], w.end[0]), Math.max(w.start[0], w.end[0])]
      : [Math.min(w.start[1], w.end[1]), Math.max(w.start[1], w.end[1])];
  const off = axis === "x" ? (w.start[1] + w.end[1]) / 2 : (w.start[0] + w.end[0]) / 2;
  return { axis, frame: w.frame, off, a, b, thicknessIn: w.thicknessIn };
}

function toWall(r: Run): DraftWall {
  const start: [number, number] = r.axis === "x" ? [r.a, r.off] : [r.off, r.a];
  const end: [number, number] = r.axis === "x" ? [r.b, r.off] : [r.off, r.b];
  return { frame: r.frame, start, end, thicknessIn: r.thicknessIn, lengthFt: r.b - r.a };
}

/** Snap near-equal offsets onto their shared mean so walls line up exactly. */
function snapOffsets(runs: Run[]): void {
  const byGroup = new Map<string, Run[]>();
  for (const r of runs) {
    const key = `${r.frame}:${r.axis}`;
    if (!byGroup.has(key)) byGroup.set(key, []);
    byGroup.get(key)!.push(r);
  }

  for (const group of byGroup.values()) {
    group.sort((p, q) => p.off - q.off);
    let cluster: Run[] = [];
    const flush = (): void => {
      if (cluster.length === 0) return;
      // Weight by length: a long wall's offset is better measured than a stub's.
      const totalLen = cluster.reduce((s, r) => s + (r.b - r.a), 0);
      const mean = cluster.reduce((s, r) => s + r.off * (r.b - r.a), 0) / totalLen;
      for (const r of cluster) r.off = mean;
      cluster = [];
    };
    for (const r of group) {
      if (cluster.length > 0 && r.off - cluster[cluster.length - 1]!.off > SNAP_OFFSET_FT) flush();
      cluster.push(r);
    }
    flush();
  }
}

/** Merge collinear pieces that overlap or are separated by an artefact-sized gap. */
function mergeCollinear(runs: Run[]): Run[] {
  const byLine = new Map<string, Run[]>();
  for (const r of runs) {
    const key = `${r.frame}:${r.axis}:${r.off.toFixed(3)}`;
    if (!byLine.has(key)) byLine.set(key, []);
    byLine.get(key)!.push(r);
  }

  const out: Run[] = [];
  for (const line of byLine.values()) {
    line.sort((p, q) => p.a - q.a);
    let cur = { ...line[0]! };
    for (const r of line.slice(1)) {
      if (r.a - cur.b <= CLOSE_GAP_FT) {
        cur.b = Math.max(cur.b, r.b);
        cur.thicknessIn = Math.max(cur.thicknessIn, r.thicknessIn);
      } else {
        out.push(cur);
        cur = { ...r };
      }
    }
    out.push(cur);
  }
  return out;
}

/**
 * Reach each wall end out to a crossing wall so corners actually close.
 * Only within the same frame — the two blocks meet at an angle, and forcing a
 * junction across them would invent geometry.
 */
function extendToCrossings(runs: Run[]): void {
  for (const r of runs) {
    const crossing = runs.filter((o) => o.frame === r.frame && o.axis !== r.axis);
    for (const end of ["a", "b"] as const) {
      const pos = r[end];
      let best: number | null = null;
      for (const o of crossing) {
        // The crossing wall must actually span our offset, or it is not there.
        if (r.off < o.a - SNAP_OFFSET_FT || r.off > o.b + SNAP_OFFSET_FT) continue;
        const d = Math.abs(o.off - pos);
        if (d > EXTEND_FT || d < 1e-9) continue;
        // Only extend outward, never retract a wall.
        const outward = end === "a" ? o.off < pos : o.off > pos;
        if (!outward) continue;
        if (best === null || Math.abs(o.off - pos) < Math.abs(best - pos)) best = o.off;
      }
      if (best !== null) r[end] = best;
    }
  }
}

export interface CleanupStats {
  before: number;
  after: number;
  merged: number;
}

export function cleanupWalls(walls: DraftWall[]): { walls: DraftWall[]; stats: CleanupStats } {
  const runs = walls.map(toRun);
  snapOffsets(runs);
  const merged = mergeCollinear(runs);
  extendToCrossings(merged);

  // Extending can make two pieces meet; merging again collapses them.
  const final = mergeCollinear(merged).filter((r) => r.b - r.a >= 1.0);

  return {
    walls: final.map(toWall),
    stats: { before: walls.length, after: final.length, merged: walls.length - final.length },
  };
}

/**
 * Endpoints with no neighbour within `tol` — the "holes" metric.
 *
 * Report the COUNT, not a fraction. Merging collinear pieces shrinks the
 * denominator, so a ratio can rise while the model genuinely improves.
 */
export function dangling(walls: DraftWall[], tol = 1.0): { free: number; total: number } {
  const pts = walls.flatMap((w) => [w.start, w.end]);
  let free = 0;
  for (let i = 0; i < pts.length; i++) {
    let near = false;
    for (let j = 0; j < pts.length && !near; j++) {
      if (i === j) continue;
      near = Math.hypot(pts[i]![0] - pts[j]![0], pts[i]![1] - pts[j]![1]) < tol;
    }
    if (!near) free++;
  }
  return { free, total: pts.length };
}
