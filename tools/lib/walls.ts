/**
 * Turn raw line segments into draft wall centerlines.
 *
 * A wall on these sheets is drawn as two parallel lines a few inches apart. That
 * pairing — not stroke width — is what actually identifies a wall. Stroke width
 * separates flattened text glyphs from real linework, but among linework the
 * weights are mixed, so pairing does the real work.
 *
 * Output is a DRAFT. It is reviewed and corrected by hand into
 * src/model/house.model.json. See agent-docs/adr-001-model-as-boundary.md.
 */
import { segBearing, segLength, bearingDelta, type Segment } from "./svg-segments.ts";

/**
 * SVG user units per foot.
 *
 * Exact, not fitted: pdftocairo emits PDF points as SVG user units (72 per
 * inch), the plan sheets are ARCH D 36x24 in, and the floor plans are drawn at
 * 1/4" = 1'-0". So 72 / 4 = 18.
 *
 * Verified three ways — see agent-docs/extraction.md:
 *   - the 2-car garage measures 477 SF against a stated 490 SF
 *   - A103's 57'-2 1/2" roof frontage is bracketed by segments at 57.43 / 56.74 ft
 *   - detected wall thicknesses land on whole inches
 */
export const UNITS_PER_FOOT = 18;

export const unitsToFeet = (u: number): number => u / UNITS_PER_FOOT;
export const unitsToInches = (u: number): number => (u / UNITS_PER_FOOT) * 12;

/** A rectilinear coordinate frame — one of the building's rotated blocks. */
export interface Frame {
  id: string;
  /** Bearing in degrees of the frame's local X axis, in page space. */
  rotationDeg: number;
  /** Total segment length that aligns to this frame — a confidence signal. */
  alignedLength: number;
}

export interface DraftWall {
  frame: string;
  /** Endpoints of the centerline, in feet, in the frame's local coordinates. */
  start: [number, number];
  end: [number, number];
  /** Wall thickness in inches, as measured between the two drawn lines. */
  thicknessIn: number;
  /** Length of the overlap the pair was derived from, in feet. */
  lengthFt: number;
}

/** Angular tolerance when deciding a segment belongs to a frame. */
const FRAME_TOL_DEG = 1.0;
/** Segments shorter than this are glyph strokes or hatch ticks, not linework. */
const MIN_SEGMENT_UNITS = 12; // 8 inches
/**
 * Plausible wall thickness: 3.5" (a bare 2x4) to 10" (a furred concrete wall).
 * Anything outside this is cabinetry, hatch spacing, or a dimension line.
 */
const MIN_THICKNESS_UNITS = 5.25; // 3.5"
const MAX_THICKNESS_UNITS = 15; // 10"
/** A pair must run alongside itself for at least this far to be a wall. */
const MIN_OVERLAP_UNITS = 36; // 2 feet
/** Lines closer together than this are the same drawn line, duplicated. */
const SAME_LINE_UNITS = 0.75; // 0.5"

/**
 * Page-aligned linework is sheet furniture — border, title block, schedule
 * rules, note boxes. The building is rotated on the sheet, so nothing of it is
 * page-aligned. This is what keeps the 2518-unit sheet border out of the data.
 */
function isPageAligned(bearing: number): boolean {
  // Both axes. bearingDelta(90, 0) is 90, not 0, so testing against 0 alone
  // lets every VERTICAL sheet-border and title-block rule through.
  return bearingDelta(bearing, 0) < 1.5 || bearingDelta(bearing, 90) < 1.5;
}

export function detectFrames(segments: Segment[]): Frame[] {
  const hist = new Map<number, number>();
  for (const s of segments) {
    const L = segLength(s);
    if (L < MIN_SEGMENT_UNITS * 2) continue;
    const b = segBearing(s);
    if (isPageAligned(b)) continue;
    const k = Math.floor(b % 90);
    hist.set(k, (hist.get(k) ?? 0) + L);
  }

  const ranked = [...hist].sort((a, b) => b[1] - a[1]);
  const frames: Frame[] = [];

  for (const [bin] of ranked) {
    const centre = bin + 0.5;
    // Don't emit two frames that are really the same one split across bins.
    if (frames.some((f) => bearingDelta(f.rotationDeg, centre) < 4)) continue;

    // Refine by length-weighted mean of everything near this bin.
    let wsum = 0;
    let lsum = 0;
    for (const s of segments) {
      const L = segLength(s);
      if (L < MIN_SEGMENT_UNITS * 2) continue;
      let b = segBearing(s) % 90;
      if (bearingDelta(b, centre) >= 2) continue;
      if (b - centre > 45) b -= 90;
      if (b - centre < -45) b += 90;
      wsum += b * L;
      lsum += L;
    }
    if (lsum === 0) continue;
    frames.push({
      id: frames.length === 0 ? "main" : "wing",
      rotationDeg: wsum / lsum,
      alignedLength: lsum,
    });
    if (frames.length === 2) break;
  }

  return frames;
}

interface LocalSpan {
  /** Perpendicular offset of the line, in the frame's local coords. */
  off: number;
  /** Extent along the line's own direction. */
  a: number;
  b: number;
}

/**
 * Merge spans that lie on the same drawn line: identical offset (within half an
 * inch) and touching or overlapping extents. Turns thousands of redrawn
 * fragments into the handful of actual lines on the sheet.
 */
function consolidate(spans: LocalSpan[]): LocalSpan[] {
  const sorted = [...spans].sort((p, q) => p.off - q.off || p.a - q.a);
  const out: LocalSpan[] = [];

  let group: LocalSpan[] = [];
  const flush = (): void => {
    if (group.length === 0) return;
    const off = group.reduce((s, g) => s + g.off, 0) / group.length;
    const byStart = [...group].sort((p, q) => p.a - q.a);
    let cur = { off, a: byStart[0]!.a, b: byStart[0]!.b };
    for (const g of byStart.slice(1)) {
      // Small gaps are door openings and jamb breaks; keep them separate.
      if (g.a <= cur.b + 1) cur.b = Math.max(cur.b, g.b);
      else {
        out.push(cur);
        cur = { off, a: g.a, b: g.b };
      }
    }
    out.push(cur);
    group = [];
  };

  for (const s of sorted) {
    if (group.length > 0 && s.off - group[group.length - 1]!.off > SAME_LINE_UNITS) flush();
    group.push(s);
  }
  flush();

  return out.sort((p, q) => p.off - q.off);
}

/**
 * Is there a third line strictly between lines i and j that also covers the
 * region they share? If so, i and j are not the two faces of one wall.
 */
function hasLineBetween(lines: LocalSpan[], i: number, j: number, lo: number, hi: number): boolean {
  for (let k = i + 1; k < j; k++) {
    const m = lines[k]!;
    if (m.off - lines[i]!.off < SAME_LINE_UNITS) continue;
    if (lines[j]!.off - m.off < SAME_LINE_UNITS) continue;
    const ov = Math.min(m.b, hi) - Math.max(m.a, lo);
    // Only a line that runs most of the shared region disqualifies the pair;
    // a short stub crossing it is a partition tee, not a wall face.
    if (ov > (hi - lo) * 0.5) return true;
  }
  return false;
}

/**
 * Would this pair be the third rung of a ladder? If the line just outside
 * either face sits at roughly the same spacing and covers the same run, these
 * are evenly spaced lines — hatch, tile, treads, shelving — not a wall.
 */
function isPartOfStack(
  lines: LocalSpan[],
  i: number,
  j: number,
  gap: number,
  lo: number,
  hi: number,
): boolean {
  const similar = (g: number): boolean => Math.abs(g - gap) < gap * 0.3;
  const covers = (m: LocalSpan): boolean =>
    Math.min(m.b, hi) - Math.max(m.a, lo) > (hi - lo) * 0.5;

  const before = lines[i - 1];
  if (before && similar(lines[i]!.off - before.off) && covers(before)) return true;

  const after = lines[j + 1];
  if (after && similar(after.off - lines[j]!.off) && covers(after)) return true;

  return false;
}

/**
 * Collapse walls that describe the same physical wall. One wall face can be
 * drawn several times at slightly different offsets, so the pairing emits a
 * cluster of near-identical centrelines.
 */
export function dedupeWalls(walls: DraftWall[]): DraftWall[] {
  const axisOf = (w: DraftWall): "x" | "y" =>
    Math.abs(w.end[0] - w.start[0]) > Math.abs(w.end[1] - w.start[1]) ? "x" : "y";

  const out: DraftWall[] = [];
  for (const w of walls) {
    const ax = axisOf(w);
    const off = ax === "x" ? w.start[1] : w.start[0];
    const a = ax === "x" ? w.start[0] : w.start[1];
    const b = ax === "x" ? w.end[0] : w.end[1];

    const hit = out.find((o) => {
      if (o.frame !== w.frame || axisOf(o) !== ax) return false;
      const ooff = ax === "x" ? o.start[1] : o.start[0];
      if (Math.abs(ooff - off) > 0.4) return false; // within ~5 inches
      const oa = ax === "x" ? o.start[0] : o.start[1];
      const ob = ax === "x" ? o.end[0] : o.end[1];
      return Math.min(ob, b) - Math.max(oa, a) > 0; // extents overlap at all
    });

    if (!hit) {
      out.push({ ...w });
      continue;
    }
    // Keep the longer run, and the thicker reading — a thin duplicate is
    // usually one face paired with a trim or furring line.
    if (w.lengthFt > hit.lengthFt) {
      hit.start = w.start;
      hit.end = w.end;
      hit.lengthFt = w.lengthFt;
    }
    hit.thicknessIn = Math.max(hit.thicknessIn, w.thicknessIn);
  }
  return out;
}

/** Rotate a point into a frame's local coordinates. */
function toLocal(x: number, y: number, rotDeg: number): [number, number] {
  const t = (-rotDeg * Math.PI) / 180;
  const c = Math.cos(t);
  const s = Math.sin(t);
  return [x * c - y * s, x * s + y * c];
}

export function detectWalls(segments: Segment[], frames: Frame[]): DraftWall[] {
  const walls: DraftWall[] = [];

  for (const frame of frames) {
    const aligned = segments.filter((s) => {
      if (segLength(s) < MIN_SEGMENT_UNITS) return false;
      const b = segBearing(s);
      if (isPageAligned(b)) return false;
      return bearingDelta(b % 90, frame.rotationDeg) < FRAME_TOL_DEG;
    });

    // Split into the frame's two axes.
    const axes: { horiz: boolean; spans: LocalSpan[] }[] = [
      { horiz: true, spans: [] },
      { horiz: false, spans: [] },
    ];
    for (const s of aligned) {
      const [ax, ay] = toLocal(s.x1, s.y1, frame.rotationDeg);
      const [bx, by] = toLocal(s.x2, s.y2, frame.rotationDeg);
      const horiz = Math.abs(bx - ax) > Math.abs(by - ay);
      const span: LocalSpan = horiz
        ? { off: (ay + by) / 2, a: Math.min(ax, bx), b: Math.max(ax, bx) }
        : { off: (ax + bx) / 2, a: Math.min(ay, by), b: Math.max(ay, by) };
      axes[horiz ? 0 : 1]!.spans.push(span);
    }

    for (const axis of axes) {
      // The sheet redraws the same line several times, and a long wall face
      // arrives as many short collinear pieces. Consolidate both before pairing,
      // otherwise "is anything between these two faces?" cannot be answered.
      const lines = consolidate(axis.spans);

      for (let i = 0; i < lines.length; i++) {
        for (let j = i + 1; j < lines.length; j++) {
          const gap = lines[j]!.off - lines[i]!.off;
          if (gap < MIN_THICKNESS_UNITS) continue;
          if (gap > MAX_THICKNESS_UNITS) break; // sorted, so nothing further qualifies
          const lo = Math.max(lines[i]!.a, lines[j]!.a);
          const hi = Math.min(lines[i]!.b, lines[j]!.b);
          if (hi - lo < MIN_OVERLAP_UNITS) continue;

          // The wall test: two faces with nothing drawn between them.
          if (hasLineBetween(lines, i, j, lo, hi)) continue;

          // ...but an evenly spaced STACK of lines also passes that test, since
          // each adjacent pair has nothing between it. Hatch fill, tile, stair
          // treads and cabinet runs all look like this. A real wall's two faces
          // are isolated: the next line out is a room away, not another 4".
          if (isPartOfStack(lines, i, j, gap, lo, hi)) continue;

          const mid = (lines[i]!.off + lines[j]!.off) / 2;
          const start: [number, number] = axis.horiz
            ? [unitsToFeet(lo), unitsToFeet(mid)]
            : [unitsToFeet(mid), unitsToFeet(lo)];
          const end: [number, number] = axis.horiz
            ? [unitsToFeet(hi), unitsToFeet(mid)]
            : [unitsToFeet(mid), unitsToFeet(hi)];

          walls.push({
            frame: frame.id,
            start,
            end,
            thicknessIn: unitsToInches(gap),
            lengthFt: unitsToFeet(hi - lo),
          });
        }
      }
    }
  }

  return walls;
}
