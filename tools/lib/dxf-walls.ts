/**
 * Wall centrelines from DXF wall layers.
 *
 * Same pairing idea as the retired SVG pipeline — a wall is two parallel faces
 * with nothing between them — but on far better input. Because the source is
 * layer-classified (A-WALL, I-WALL, S-FNDN), there is no furniture, hatch,
 * dimension linework or sheet border to reject first. Everything here is a wall
 * face; the only question is which faces belong together.
 *
 * All units are FEET.
 */
import type { Seg } from "./dxf.ts";
import { segLen, segBear } from "./dxf.ts";

/** Below this is a jamb return or a corner nick, not a wall face. */
const MIN_SEGMENT_FT = 0.5;
/** 3.5" (a bare 2x4) to 12" (a furred concrete foundation wall). */
const MIN_THICKNESS_FT = 3.5 / 12;
const MAX_THICKNESS_FT = 12 / 12;
/** Two faces must run alongside each other this far to be one wall. */
const MIN_OVERLAP_FT = 1.5;
/** Closer than half an inch apart is the same line drawn twice. */
const SAME_LINE_FT = 0.5 / 12;
/** How close a bearing must be to a frame axis to belong to it. */
const FRAME_TOL_DEG = 1.0;

export interface Frame {
  id: string;
  rotationDeg: number;
  alignedLengthFt: number;
}

export interface Wall {
  frame: string;
  /** Centreline in frame-local feet. */
  start: [number, number];
  end: [number, number];
  thicknessFt: number;
  lengthFt: number;
  /** True when either face came from a foundation layer. */
  foundation: boolean;
  /**
   * Added by `closeJogs` to fill a corner, rather than detected.
   *
   * These are legitimately short — a return is as long as the step in the
   * facade, often under a foot — so they must survive the minimum-length filter
   * that drops detection noise. Without the flag every one of them was dropped
   * and the corners stayed open.
   */
  corner?: boolean;
}

function delta(a: number, b: number): number {
  const d = Math.abs(a - b) % 90;
  return Math.min(d, 90 - d);
}

/** The building's rectilinear blocks, from a length-weighted bearing histogram. */
export function detectFrames(segs: Seg[], max = 2): Frame[] {
  const hist = new Map<number, number>();
  for (const s of segs) {
    const L = segLen(s);
    if (L < MIN_SEGMENT_FT * 2) continue;
    const k = Math.floor(segBear(s) % 90);
    hist.set(k, (hist.get(k) ?? 0) + L);
  }

  const frames: Frame[] = [];
  for (const [bin] of [...hist].sort((a, b) => b[1] - a[1])) {
    const centre = bin + 0.5;
    if (frames.some((f) => delta(f.rotationDeg, centre) < 4)) continue;

    let wsum = 0;
    let lsum = 0;
    for (const s of segs) {
      const L = segLen(s);
      if (L < MIN_SEGMENT_FT * 2) continue;
      let b = segBear(s) % 90;
      if (delta(b, centre) >= 2) continue;
      if (b - centre > 45) b -= 90;
      if (b - centre < -45) b += 90;
      wsum += b * L;
      lsum += L;
    }
    if (lsum === 0) continue;
    frames.push({
      id: ["main", "wing", "third", "fourth"][frames.length] ?? `frame${frames.length}`,
      rotationDeg: wsum / lsum,
      alignedLengthFt: lsum,
    });
    if (frames.length === max) break;
  }
  return frames;
}

interface Span {
  off: number;
  a: number;
  b: number;
  foundation: boolean;
}

const toLocal = (p: [number, number], deg: number): [number, number] => {
  const t = (-deg * Math.PI) / 180;
  const c = Math.cos(t);
  const s = Math.sin(t);
  return [p[0] * c - p[1] * s, p[0] * s + p[1] * c];
};

/** Merge fragments lying on one drawn line. */
function consolidate(spans: Span[]): Span[] {
  const sorted = [...spans].sort((p, q) => p.off - q.off || p.a - q.a);
  const out: Span[] = [];
  let group: Span[] = [];

  const flush = (): void => {
    if (group.length === 0) return;
    const off = group.reduce((s, g) => s + g.off, 0) / group.length;
    const byStart = [...group].sort((p, q) => p.a - q.a);
    let cur = { off, a: byStart[0]!.a, b: byStart[0]!.b, foundation: byStart[0]!.foundation };
    for (const g of byStart.slice(1)) {
      // Keep genuine breaks: a gap wider than a hand is a doorway, not a seam.
      if (g.a <= cur.b + 0.5) {
        cur.b = Math.max(cur.b, g.b);
        cur.foundation ||= g.foundation;
      } else {
        out.push(cur);
        cur = { off, a: g.a, b: g.b, foundation: g.foundation };
      }
    }
    out.push(cur);
    group = [];
  };

  for (const s of sorted) {
    if (group.length > 0 && s.off - group[group.length - 1]!.off > SAME_LINE_FT) flush();
    group.push(s);
  }
  flush();
  return out.sort((p, q) => p.off - q.off);
}

function hasLineBetween(lines: Span[], i: number, j: number, lo: number, hi: number): boolean {
  for (let k = i + 1; k < j; k++) {
    const m = lines[k]!;
    if (m.off - lines[i]!.off < SAME_LINE_FT) continue;
    if (lines[j]!.off - m.off < SAME_LINE_FT) continue;
    if (Math.min(m.b, hi) - Math.max(m.a, lo) > (hi - lo) * 0.5) return true;
  }
  return false;
}

export function detectWalls(segs: Seg[], frames: Frame[]): Wall[] {
  const walls: Wall[] = [];

  for (const frame of frames) {
    const mine = segs.filter(
      (s) =>
        segLen(s) >= MIN_SEGMENT_FT && delta(segBear(s) % 90, frame.rotationDeg) < FRAME_TOL_DEG,
    );

    for (const horiz of [true, false]) {
      const spans: Span[] = [];
      for (const s of mine) {
        const a = toLocal(s.a, frame.rotationDeg);
        const b = toLocal(s.b, frame.rotationDeg);
        const isH = Math.abs(b[0] - a[0]) > Math.abs(b[1] - a[1]);
        if (isH !== horiz) continue;
        const foundation = s.layer === "S-FNDN";
        spans.push(
          horiz
            ? {
                off: (a[1] + b[1]) / 2,
                a: Math.min(a[0], b[0]),
                b: Math.max(a[0], b[0]),
                foundation,
              }
            : {
                off: (a[0] + b[0]) / 2,
                a: Math.min(a[1], b[1]),
                b: Math.max(a[1], b[1]),
                foundation,
              },
        );
      }

      const lines = consolidate(spans);

      // Emit every valid pair, then dedupe. A greedy "each face pairs once"
      // rule looks tidier but is wrong: a long exterior face is consumed by
      // whichever parallel line happens to be nearest -- often a furring line
      // or a neighbouring wall's face -- and can then never pair with its
      // actual partner. That silently drops whole wings of the building.
      const found: Wall[] = [];
      for (let i = 0; i < lines.length; i++) {
        for (let j = i + 1; j < lines.length; j++) {
          const gap = lines[j]!.off - lines[i]!.off;
          if (gap < MIN_THICKNESS_FT) continue;
          if (gap > MAX_THICKNESS_FT) break;
          const lo = Math.max(lines[i]!.a, lines[j]!.a);
          const hi = Math.min(lines[i]!.b, lines[j]!.b);
          if (hi - lo < MIN_OVERLAP_FT) continue;
          if (hasLineBetween(lines, i, j, lo, hi)) continue;

          const mid = (lines[i]!.off + lines[j]!.off) / 2;
          found.push({
            frame: frame.id,
            start: horiz ? [lo, mid] : [mid, lo],
            end: horiz ? [hi, mid] : [mid, hi],
            thicknessFt: gap,
            lengthFt: hi - lo,
            foundation: lines[i]!.foundation || lines[j]!.foundation,
          });
        }
      }

      // Collapse pairs describing the same physical wall: same centreline
      // within an inch, overlapping extents. Keep the longer run.
      for (const w of found) {
        const off = horiz ? w.start[1] : w.start[0];
        const a = horiz ? w.start[0] : w.start[1];
        const b = horiz ? w.end[0] : w.end[1];
        const hit = walls.find((o) => {
          if (o.frame !== w.frame) return false;
          const ooff = horiz ? o.start[1] : o.start[0];
          if (Math.abs(ooff - off) > 1 / 12) return false;
          const oa = horiz ? o.start[0] : o.start[1];
          const ob = horiz ? o.end[0] : o.end[1];
          return Math.min(ob, b) - Math.max(oa, a) > 0;
        });
        if (!hit) {
          walls.push(w);
        } else if (w.lengthFt > hit.lengthFt) {
          hit.start = w.start;
          hit.end = w.end;
          hit.lengthFt = w.lengthFt;
          hit.thicknessFt = Math.max(hit.thicknessFt, w.thicknessFt);
        }
      }
    }
  }

  return walls;
}

/**
 * Reach each wall end out to a crossing wall so corners actually close.
 *
 * Without this the model reads as a scatter of loose panels rather than rooms:
 * every wall stops at its own face line, so each corner has a notch the width
 * of the crossing wall. Extending is only safe because the DWG's wall layers
 * are complete — the same pass on the PDF-derived data did nothing, since the
 * wall being reached for usually had not been detected at all.
 *
 * Only within a frame. The blocks meet at 10 degrees, and forcing a junction
 * across that boundary would invent geometry.
 */
export function joinCorners(walls: Wall[], reachFt = 1.25): Wall[] {
  const axisOf = (w: Wall): "x" | "y" =>
    Math.abs(w.end[0] - w.start[0]) >= Math.abs(w.end[1] - w.start[1]) ? "x" : "y";

  const out = walls.map((w) => ({
    ...w,
    start: [...w.start] as [number, number],
    end: [...w.end] as [number, number],
  }));

  for (const w of out) {
    const ax = axisOf(w);
    const i = ax === "x" ? 0 : 1; // index that runs along the wall
    const j = 1 - i; // index that is constant along it
    const off = w.start[j]!;

    for (const end of [w.start, w.end] as const) {
      const crossing = out.filter((o) => o.frame === w.frame && axisOf(o) !== ax);
      let best: number | null = null;

      for (const o of crossing) {
        const oi = axisOf(o) === "x" ? 0 : 1;
        const oj = 1 - oi;
        // The crossing wall must actually span our offset, or it is elsewhere.
        const lo = Math.min(o.start[oi]!, o.end[oi]!);
        const hi = Math.max(o.start[oi]!, o.end[oi]!);
        if (off < lo - 0.5 || off > hi + 0.5) continue;

        const target = o.start[oj]!;
        const d = Math.abs(target - end[i]!);
        if (d > reachFt || d < 1e-9) continue;
        if (best === null || d < Math.abs(best - end[i]!)) best = target;
      }

      if (best !== null) end[i] = best;
    }
  }

  for (const w of out) {
    w.lengthFt = Math.hypot(w.end[0] - w.start[0], w.end[1] - w.start[1]);
  }
  return out;
}


/**
 * Close the gaps `joinCorners` cannot reach.
 *
 * That pass only joins PERPENDICULAR walls inside a single frame, which leaves
 * three kinds of hole measured on the real model:
 *
 *   collinear  (28) two walls on the same line with a gap between them, where
 *                   detection broke one run into two. Never perpendicular, so
 *                   the old pass skipped every one.
 *   long reach (15) perpendicular and same-frame, but further apart than the
 *                   1.25 ft reach — some are 2.7 ft.
 *   cross-frame (9) the main and wing blocks meet at 10.3 degrees, and joins
 *                   across that boundary were skipped on the grounds that they
 *                   would invent geometry.
 *
 * The cross-frame case is worth stating plainly, because the old comment was
 * too cautious. Extending a wall along ITS OWN axis to where it crosses another
 * wall's line invents nothing: the direction is the wall's own, and the meeting
 * point is where the drawing already puts the two lines. What would be
 * invention is moving a wall sideways or inventing a length out of nothing,
 * which the reach limit and the span test both prevent.
 *
 * Runs in PLAN coordinates so frames are irrelevant, then converts back.
 */
export function closeGaps(walls: Wall[], frames: Frame[], reachFt = 3): Wall[] {
  const byId = new Map(frames.map((f) => [f.id, f]));

  const toPlan = (p: [number, number], frameId: string): [number, number] => {
    const f = byId.get(frameId);
    if (!f) return [...p];
    const t = (f.rotationDeg * Math.PI) / 180;
    const c = Math.cos(t);
    const s = Math.sin(t);
    return [p[0] * c - p[1] * s, p[0] * s + p[1] * c];
  };
  const toLocal = (p: [number, number], frameId: string): [number, number] => {
    const f = byId.get(frameId);
    if (!f) return [...p];
    const t = (-f.rotationDeg * Math.PI) / 180;
    const c = Math.cos(t);
    const s = Math.sin(t);
    return [p[0] * c - p[1] * s, p[0] * s + p[1] * c];
  };

  const plan = walls.map((w) => ({
    w,
    a: toPlan(w.start, w.frame),
    b: toPlan(w.end, w.frame),
  }));

  const dist2seg = (p: number[], a: number[], b: number[]): number => {
    const dx = b[0]! - a[0]!;
    const dy = b[1]! - a[1]!;
    const l2 = dx * dx + dy * dy;
    const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0]! - a[0]!) * dx + (p[1]! - a[1]!) * dy) / l2));
    return Math.hypot(p[0]! - (a[0]! + t * dx), p[1]! - (a[1]! + t * dy));
  };

  const TOUCH_FT = 0.35;

  for (const cur of plan) {
    for (const which of ["a", "b"] as const) {
      const end = cur[which];
      const other = which === "a" ? cur.b : cur.a;

      // Already meeting something? Leave it alone.
      if (plan.some((o) => o !== cur && dist2seg(end, o.a, o.b) < TOUCH_FT)) continue;

      // Unit vector pointing OUT of the wall at this end.
      const ux = end[0] - other[0];
      const uy = end[1] - other[1];
      const ulen = Math.hypot(ux, uy);
      if (ulen < 1e-9) continue;
      const dx = ux / ulen;
      const dy = uy / ulen;

      let bestT: number | null = null;

      for (const o of plan) {
        if (o === cur) continue;
        const ox = o.b[0] - o.a[0];
        const oy = o.b[1] - o.a[1];
        const olen = Math.hypot(ox, oy);
        if (olen < 1e-9) continue;

        const denom = dx * oy - dy * ox;

        if (Math.abs(denom) < 1e-6) {
          // Parallel. Only a COLLINEAR neighbour is meetable: same line, and
          // its nearer end facing ours across a small gap.
          const perp = Math.abs((o.a[0] - end[0]) * -dy + (o.a[1] - end[1]) * dx);
          if (perp > 0.5) continue;
          for (const oe of [o.a, o.b]) {
            const along = (oe[0] - end[0]) * dx + (oe[1] - end[1]) * dy;
            // Forward only, and within reach: extending backwards would eat
            // the wall rather than lengthen it.
            if (along <= 1e-6 || along > reachFt) continue;
            if (bestT === null || along < bestT) bestT = along;
          }
          continue;
        }

        // Where this wall's ray crosses the other wall's infinite line.
        const t = ((o.a[0] - end[0]) * oy - (o.a[1] - end[1]) * ox) / denom;
        if (t <= 1e-6 || t > reachFt) continue;

        // The crossing must land ON the other wall, not past its end.
        const hit: [number, number] = [end[0] + dx * t, end[1] + dy * t];
        const s2 = ((hit[0] - o.a[0]) * ox + (hit[1] - o.a[1]) * oy) / (olen * olen);
        const slack = 0.75 / olen;
        if (s2 < -slack || s2 > 1 + slack) continue;

        if (bestT === null || t < bestT) bestT = t;
      }

      if (bestT === null) continue;
      end[0] += dx * bestT;
      end[1] += dy * bestT;
    }
  }

  /*
   * Mutual corners: both walls stop short.
   *
   * The single-sided pass above cannot fix these. If wall A ends 2.7 ft from
   * wall B's end and they are perpendicular, extending A along its axis meets
   * B's LINE at a point past B's end, which the span test correctly rejects —
   * the wall really does not reach there. The answer is to extend BOTH to where
   * their lines cross, which is the corner the drawing implies.
   *
   * Guarded the same way: each end must travel forward, and no further than the
   * reach. A corner that needs more than that is not a detection gap.
   */
  for (let i = 0; i < plan.length; i++) {
    for (let j = i + 1; j < plan.length; j++) {
      const p1 = plan[i]!;
      const p2 = plan[j]!;

      const d1x = p1.b[0] - p1.a[0];
      const d1y = p1.b[1] - p1.a[1];
      const d2x = p2.b[0] - p2.a[0];
      const d2y = p2.b[1] - p2.a[1];
      const denom = d1x * d2y - d1y * d2x;
      if (Math.abs(denom) < 1e-9) continue; // parallel: no corner to make

      const t = ((p2.a[0] - p1.a[0]) * d2y - (p2.a[1] - p1.a[1]) * d2x) / denom;
      const hit: [number, number] = [p1.a[0] + d1x * t, p1.a[1] + d1y * t];

      for (const e1 of [p1.a, p1.b]) {
        for (const e2 of [p2.a, p2.b]) {
          const r1 = Math.hypot(hit[0] - e1[0], hit[1] - e1[1]);
          const r2 = Math.hypot(hit[0] - e2[0], hit[1] - e2[1]);
          if (r1 > reachFt || r2 > reachFt) continue;
          // Act ONLY on ends that are dangling against everything. Without this
          // the pass drags endpoints that had already found a partner, and the
          // measured count of touching ends goes DOWN.
          const dangling = (e: number[]): boolean =>
            !plan.some((o) => dist2seg(e, o.a, o.b) < TOUCH_FT && o.a !== e && o.b !== e);
          if (!dangling(e1) || !dangling(e2)) continue;
          // Forward only: the far end must not be nearer the corner than this
          // one, or "extending" would shorten the wall through itself.
          const far1 = e1 === p1.a ? p1.b : p1.a;
          const far2 = e2 === p2.a ? p2.b : p2.a;
          if (Math.hypot(hit[0] - far1[0], hit[1] - far1[1]) < r1) continue;
          if (Math.hypot(hit[0] - far2[0], hit[1] - far2[1]) < r2) continue;
          e1[0] = hit[0];
          e1[1] = hit[1];
          e2[0] = hit[0];
          e2[1] = hit[1];
        }
      }
    }
  }

  return plan.map(({ w, a, b }) => {
    const start = toLocal(a, w.frame);
    const end = toLocal(b, w.frame);
    return { ...w, start, end, lengthFt: Math.hypot(end[0] - start[0], end[1] - start[1]) };
  });
}

/**
 * Close a JOG: two parallel walls, offset across, with a corner between them.
 *
 * `closeGaps` handles two cases and skips this one. A collinear neighbour it
 * reaches along the wall's own axis; a perpendicular one it meets where the
 * lines cross. Two PARALLEL walls at different offsets have no crossing to find
 * and no amount of extending will make them touch — the drawing has a short
 * return between them, and that return is what has to be added.
 *
 * 31 of these exist across this house, wherever the facade steps: the living
 * room's glass wall stands 0.95 ft forward of the kitchen wall and their ends
 * face each other across 1.43 ft, leaving a slot about a foot wide in the
 * envelope. The returns ARE drawn — the DXF has 1.0 to 1.5 ft face lines at
 * that corner — but they are too short, and their two faces too close, for
 * pairing to find them.
 *
 * So: square the two ends up to a common position along the walls, then add the
 * piece between them. Both ends move, by at most half the reach each, and only
 * ends that are dangling against everything are touched.
 */
export function closeJogs(
  walls: Wall[],
  frames: Frame[],
  reachFt = 2.5,
): { walls: Wall[]; returns: Wall[] } {
  const byId = new Map(frames.map((f) => [f.id, f]));
  const toPlan = (p: [number, number], frameId: string): [number, number] => {
    const f = byId.get(frameId);
    if (!f) return [...p];
    const t = (f.rotationDeg * Math.PI) / 180;
    return [p[0] * Math.cos(t) - p[1] * Math.sin(t), p[0] * Math.sin(t) + p[1] * Math.cos(t)];
  };
  const toLocal = (p: [number, number], frameId: string): [number, number] => {
    const f = byId.get(frameId);
    if (!f) return [...p];
    const t = (-f.rotationDeg * Math.PI) / 180;
    return [p[0] * Math.cos(t) - p[1] * Math.sin(t), p[0] * Math.sin(t) + p[1] * Math.cos(t)];
  };

  const plan = walls.map((w) => ({
    w,
    a: toPlan(w.start, w.frame),
    b: toPlan(w.end, w.frame),
  }));

  const dist2seg = (p: number[], a: number[], b: number[]): number => {
    const dx = b[0]! - a[0]!;
    const dy = b[1]! - a[1]!;
    const l2 = dx * dx + dy * dy;
    const t =
      l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0]! - a[0]!) * dx + (p[1]! - a[1]!) * dy) / l2));
    return Math.hypot(p[0]! - (a[0]! + t * dx), p[1]! - (a[1]! + t * dy));
  };
  const dangling = (e: number[]): boolean =>
    !plan.some((o) => o.a !== e && o.b !== e && dist2seg(e, o.a, o.b) < 0.35);

  /** Below this the two walls are collinear and `closeGaps` already had it. */
  const MIN_JOG_FT = 0.25;
  /** Above this the "corner" is a room, not a step in the facade. */
  const MAX_JOG_FT = 2;

  const returns: Wall[] = [];

  for (let i = 0; i < plan.length; i++) {
    for (let j = i + 1; j < plan.length; j++) {
      const p1 = plan[i]!;
      const p2 = plan[j]!;
      const l1 = Math.hypot(p1.b[0] - p1.a[0], p1.b[1] - p1.a[1]);
      const l2 = Math.hypot(p2.b[0] - p2.a[0], p2.b[1] - p2.a[1]);
      if (l1 < 1e-6 || l2 < 1e-6) continue;

      const ux = (p1.b[0] - p1.a[0]) / l1;
      const uy = (p1.b[1] - p1.a[1]) / l1;
      // Parallel only, within about 4 degrees.
      if (Math.abs(((p2.b[0] - p2.a[0]) * ux + (p2.b[1] - p2.a[1]) * uy) / l2) < 0.997) continue;

      const perp = (p2.a[0] - p1.a[0]) * -uy + (p2.a[1] - p1.a[1]) * ux;
      if (Math.abs(perp) < MIN_JOG_FT || Math.abs(perp) > MAX_JOG_FT) continue;

      for (const e1 of [p1.a, p1.b]) {
        for (const e2 of [p2.a, p2.b]) {
          const gap = Math.hypot(e1[0] - e2[0], e1[1] - e2[1]);
          if (gap > reachFt || gap < 0.35) continue;

          /*
           * Is the corner already filled?
           *
           * The question is whether anything BRIDGES these two ends — not
           * whether each end touches something, which was the first version and
           * fired on 3 of 31 corners. An end can sit hard against a
           * perpendicular wall and still leave a slot open to the parallel one
           * beside it, and that slot is exactly what is being closed.
           */
          const bridged = plan.some(
            (o) =>
              o !== p1 &&
              o !== p2 &&
              dist2seg(e1, o.a, o.b) < 0.35 &&
              dist2seg(e2, o.a, o.b) < 0.35,
          );
          if (bridged) continue;

          // Square the ends up when both are free, so the return is a true
          // right angle. When one is already attached to something, leave both
          // alone and let the return run between them as they are.
          const far1 = e1 === p1.a ? p1.b : p1.a;
          const far2 = e2 === p2.a ? p2.b : p2.a;
          const a1 = (e1[0] - p1.a[0]) * ux + (e1[1] - p1.a[1]) * uy;
          const a2 = (e2[0] - p1.a[0]) * ux + (e2[1] - p1.a[1]) * uy;
          const f1 = (far1[0] - p1.a[0]) * ux + (far1[1] - p1.a[1]) * uy;
          const f2 = (far2[0] - p1.a[0]) * ux + (far2[1] - p1.a[1]) * uy;
          const mid = (a1 + a2) / 2;
          const forward =
            (Math.abs(a1 - f1) < 1e-6 || Math.sign(mid - f1) === Math.sign(a1 - f1)) &&
            (Math.abs(a2 - f2) < 1e-6 || Math.sign(mid - f2) === Math.sign(a2 - f2));
          if (dangling(e1) && dangling(e2) && forward) {
            e1[0] += ux * (mid - a1);
            e1[1] += uy * (mid - a1);
            e2[0] += ux * (mid - a2);
            e2[1] += uy * (mid - a2);
          }

          returns.push({
            frame: p1.w.frame,
            start: toLocal([e1[0], e1[1]], p1.w.frame),
            end: toLocal([e2[0], e2[1]], p1.w.frame),
            thicknessFt: Math.min(p1.w.thicknessFt, p2.w.thicknessFt),
            lengthFt: Math.hypot(e1[0] - e2[0], e1[1] - e2[1]),
            foundation: p1.w.foundation && p2.w.foundation,
            corner: true,
          });
        }
      }
    }
  }

  /*
   * One return per corner, not one per PAIR.
   *
   * The loop above asks the question of every pair of walls, and a corner where
   * three or more runs step past each other answers yes several times over —
   * 25 of the 28 returns had another within a foot of it, several exactly
   * coincident. Coincident solids fight for the depth buffer, which is a
   * flicker on screen rather than a hole, so it looks like a different bug
   * entirely.
   *
   * Clustered by midpoint and the longest kept, because the longest spans the
   * deepest step and a shorter one at the same corner sits inside it anyway.
   */
  const SAME_CORNER_FT = 1.2;
  const midOf = (r: Wall): [number, number] => {
    const a = toPlan(r.start, r.frame);
    const b = toPlan(r.end, r.frame);
    return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  };
  const kept: Wall[] = [];
  for (const r of [...returns].sort((x, y) => y.lengthFt - x.lengthFt)) {
    const m = midOf(r);
    const near = kept.some((k) => {
      const q = midOf(k);
      return Math.hypot(m[0] - q[0], m[1] - q[1]) < SAME_CORNER_FT;
    });
    if (!near) kept.push(r);
  }

  return {
    walls: plan.map(({ w, a, b }) => {
      const start = toLocal(a, w.frame);
      const end = toLocal(b, w.frame);
      return { ...w, start, end, lengthFt: Math.hypot(end[0] - start[0], end[1] - start[1]) };
    }),
    returns: kept,
  };
}

/**
 * Endpoints not touching any other wall within `tol` feet — the "holes" metric.
 *
 * Measured point-to-SEGMENT, not point-to-endpoint. A correct T-junction has
 * its stem landing mid-span of another wall, with that wall's own endpoints far
 * away; an endpoint-only test scores every such junction as a hole and hides
 * whether corner joining did anything.
 */
export function dangling(walls: Wall[], tol = 0.75): { free: number; total: number } {
  const distToSeg = (p: [number, number], a: [number, number], b: [number, number]): number => {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const l2 = dx * dx + dy * dy;
    if (l2 === 0) return Math.hypot(p[0] - a[0], p[1] - a[1]);
    let t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
  };

  let free = 0;
  let total = 0;
  for (let i = 0; i < walls.length; i++) {
    for (const p of [walls[i]!.start, walls[i]!.end]) {
      total++;
      let touching = false;
      for (let j = 0; j < walls.length && !touching; j++) {
        if (i === j) continue;
        if (walls[j]!.frame !== walls[i]!.frame) continue;
        touching = distToSeg(p, walls[j]!.start, walls[j]!.end) < tol;
      }
      if (!touching) free++;
    }
  }
  return { free, total };
}
