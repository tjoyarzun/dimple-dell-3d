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

/** Endpoints with no neighbour within `tol` feet — the "holes" metric. */
export function dangling(walls: Wall[], tol = 1.0): { free: number; total: number } {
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
