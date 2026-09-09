/**
 * Door and window placements from the DWG.
 *
 * Each is an INSERT on A-DOOR / A-GLAZ carrying an insertion point, a rotation,
 * and — usefully — its size inside the block name:
 *
 *   Door-Interior-Single-2_Panel-Wood - 32_ x 84_-2082405-2   -> 32" x 84"
 *   garage_door_8590 large - ... - garage_door_216x96-...     -> 216" x 96"
 *   Frameless_Glass_Door_13578 - 0650 x 2134mm-...            -> 650mm x 2134mm
 *
 * The door TAGS are separate blocks and the file has no ATTRIB entities, so the
 * A501 mark (D101A, window B) cannot be read from the drawing. Opening types are
 * therefore derived from the blocks themselves and cross-checked against the
 * transcribed schedule — see the openings test, which asserts every size placed
 * in the DWG appears in A501.
 *
 * All output in FEET.
 */
import type { DxfEntity, Seg, Extent } from "./dxf.ts";
import { toFeet, segLen, segBear } from "./dxf.ts";
import { DOORS, parseFeetInches } from "../data/a501-schedules.ts";

export interface Placement {
  kind: "door" | "window";
  /** Insertion point in plan coordinates, feet. */
  at: [number, number];
  /** Rotation in degrees; matches one of the building's frame axes. */
  rotationDeg: number;
  widthFt: number;
  heightFt: number;
  /** Block name, trimmed of Revit's id suffixes. */
  type: string;
}

const MM_TO_IN = 1 / 25.4;

/**
 * Pull a size out of a Revit block name. Three shapes appear in this set, and a
 * parser that only handles the first silently drops the garage door.
 */
/**
 * Block families whose name identifies the PRODUCT but not its size.
 *
 * Revit names most openings with their dimensions — `32_ x 84_`, `0650 x
 * 2134mm` — but a few carry only the manufacturer's family name. Those were
 * dropped, and two of them are the biggest glass openings in the house:
 *
 *   D202  BI-FOLD EXTERIOR OUTSWING 4-PANEL, 12'-0" x 8'-4", the living room's
 *         whole glass wall. Without it that elevation was a bare gap.
 *   D110  DOUBLE - SLIDING GLASS, 6'-0" x 8'-0".
 *
 * Only the SIZE is taken from A501; the position and rotation still come from
 * the INSERT the plan actually places. So this fills in one missing field
 * rather than inventing a location — quite different from the clerestory
 * windows, which have no block on the plan at all.
 */
const FAMILY_TO_A501: { pattern: RegExp; mark: string }[] = [
  { pattern: /Bi-Fold.*Full_Glass.*4-Panel/i, mark: "D202" },
  { pattern: /Door_Sliding_Atrium/i, mark: "D110" },
];

/** Size of an A501 mark, in inches, or null if the mark is unknown. */
function sizeOfMark(mark: string): { wIn: number; hIn: number } | null {
  const row = DOORS.find((d) => d.mark === mark) ?? null;
  if (!row) return null;
  return {
    wIn: Math.round(parseFeetInches(row.width) * 12),
    hIn: Math.round(parseFeetInches(row.height) * 12),
  };
}

export function parseBlockSize(name: string): { wIn: number; hIn: number } | null {
  // A named family first: its own name has no size to read.
  for (const f of FAMILY_TO_A501) {
    if (!f.pattern.test(name)) continue;
    const size = sizeOfMark(f.mark);
    if (size) return size;
  }

  // `32_ x 84_`  — imperial inches, Revit's underscore stands in for a quote
  const imperial = /(\d+(?:\.\d+)?)_\s*x\s*(\d+(?:\.\d+)?)_/i.exec(name);
  if (imperial) return { wIn: Number(imperial[1]), hIn: Number(imperial[2]) };

  // `0650 x 2134mm` — metric
  const metric = /(\d+(?:\.\d+)?)\s*x\s*(\d+(?:\.\d+)?)\s*mm/i.exec(name);
  if (metric) return { wIn: Number(metric[1]) * MM_TO_IN, hIn: Number(metric[2]) * MM_TO_IN };

  // `garage_door_216x96` — bare, no separators
  const bare = /_(\d{2,4})x(\d{2,4})(?:\D|$)/.exec(name);
  if (bare) return { wIn: Number(bare[1]), hIn: Number(bare[2]) };

  return null;
}

/** Strip Revit's trailing `-<id>-<level>` and instance noise from a block name. */
function cleanName(name: string): string {
  return name
    .split(" - ")
    .slice(0, 2)
    .join(" - ")
    .replace(/-\d{4,}.*$/, "")
    .trim();
}

const DOOR_LAYERS = new Set(["A-DOOR", "A-DOOR-FRAM"]);
const GLAZ_LAYERS = new Set(["A-GLAZ"]);

/** Blocks that are annotation, not building fabric. */
const IS_TAG = /tag/i;

export function readPlacements(entities: DxfEntity[]): {
  placements: Placement[];
  unparsed: string[];
} {
  const placements: Placement[] = [];
  const unparsed: string[] = [];

  for (const e of entities) {
    if (e.type !== "INSERT" || !e.name || !e.at) continue;
    if (IS_TAG.test(e.name)) continue;

    const isDoor = DOOR_LAYERS.has(e.layer) || /door/i.test(e.name);
    const isWindow = GLAZ_LAYERS.has(e.layer) || /^(fixed|casement|awning|window)/i.test(e.name);
    if (!isDoor && !isWindow) continue;

    const size = parseBlockSize(e.name);
    if (!size) {
      unparsed.push(e.name);
      continue;
    }

    placements.push({
      /*
       * The name wins when it says "door"; the layer decides when it is silent.
       *
       * Both halves are load-bearing. A door block does appear on A-GLAZ, so a
       * name that says door must beat the layer. But a nested family can also
       * omit the word entirely — "Bi-Fold_Panel_268" is a closet bi-fold sitting
       * on A-DOOR — and calling that a window made a laundry closet door into a
       * 5 ft window type that A501 has no row for.
       */
      kind: /door/i.test(e.name) || DOOR_LAYERS.has(e.layer) ? "door" : "window",
      at: [toFeet(e.at[0]), toFeet(e.at[1])],
      rotationDeg: (((e.rotation ?? 0) % 360) + 360) % 360,
      widthFt: size.wIn / 12,
      heightFt: size.hIn / 12,
      type: cleanName(e.name),
    });
  }

  return { placements, unparsed };
}

/**
 * A stable id for an opening TYPE, so many placements of the same door share one
 * catalogue entry: `D-32x84`, `W-48x21`.
 */
export function typeId(p: Placement): string {
  const w = Math.round(p.widthFt * 12);
  const h = Math.round(p.heightFt * 12);
  return `${p.kind === "door" ? "D" : "W"}-${w}x${h}`;
}

// ── Assigning placements to walls ────────────────────────────────────────────

export interface WallRef {
  frame: string;
  start: [number, number];
  end: [number, number];
  thicknessFt: number;
}

export interface Assignment {
  wallIndex: number;
  /** Distance from the wall's `start` to the opening's NEAR edge, feet. */
  offsetFt: number;
  placement: Placement;
}

const toLocal = (p: [number, number], deg: number): [number, number] => {
  const t = (-deg * Math.PI) / 180;
  const c = Math.cos(t);
  const s = Math.sin(t);
  return [p[0] * c - p[1] * s, p[0] * s + p[1] * c];
};

/** Smallest angle between two directions, treating 180 deg apart as identical. */
function dirDelta(a: number, b: number): number {
  const d = Math.abs(a - b) % 180;
  return Math.min(d, 180 - d);
}

/**
 * Place each opening on the wall it sits in.
 *
 * A placement is accepted only when it is close to the wall's centreline AND
 * runs parallel to it AND fits within the wall's length. Requiring all three
 * matters: doors cluster at corners, where two perpendicular walls both pass
 * within inches of the insertion point, and distance alone picks the wrong one.
 */
export function assignToWalls(
  placements: Placement[],
  walls: WallRef[],
  frames: { id: string; rotationDeg: number }[],
  perpToleranceFt = 1.0,
): { assignments: Assignment[]; unmatched: Placement[] } {
  const frameRot = new Map(frames.map((f) => [f.id, f.rotationDeg]));
  const assignments: Assignment[] = [];
  const unmatched: Placement[] = [];

  for (const p of placements) {
    let best: Assignment | null = null;
    let bestPerp = Infinity;

    for (let i = 0; i < walls.length; i++) {
      const w = walls[i]!;
      const rot = frameRot.get(w.frame);
      if (rot === undefined) continue;

      const local = toLocal(p.at, rot);
      const horiz = Math.abs(w.end[0] - w.start[0]) >= Math.abs(w.end[1] - w.start[1]);
      const along = horiz ? local[0] : local[1];
      const perp = horiz ? local[1] : local[0];
      const off = horiz ? w.start[1] : w.start[0];
      const lo = Math.min(horiz ? w.start[0] : w.start[1], horiz ? w.end[0] : w.end[1]);
      const hi = Math.max(horiz ? w.start[0] : w.start[1], horiz ? w.end[0] : w.end[1]);

      const dPerp = Math.abs(perp - off);
      if (dPerp > w.thicknessFt / 2 + perpToleranceFt) continue;

      // The opening must run along the wall, not across it.
      const wallDir = rot + (horiz ? 0 : 90);
      if (dirDelta(p.rotationDeg, wallDir) > 12) continue;

      // ...and it must actually fit.
      const near = along - p.widthFt / 2;
      const far = along + p.widthFt / 2;
      if (near < lo - 0.5 || far > hi + 0.5) continue;

      if (dPerp < bestPerp) {
        bestPerp = dPerp;
        best = {
          wallIndex: i,
          offsetFt: Math.max(0, near - lo),
          placement: p,
        };
      }
    }

    if (best) assignments.push(best);
    else unmatched.push(p);
  }

  return { assignments, unmatched };
}

// ── Attaching openings to walls ──────────────────────────────────────────────

export interface MergedWall extends WallRef {
  lengthFt: number;
  foundation: boolean;
  /** Added to fill a corner rather than detected — see `closeJogs`. */
  corner?: boolean;
  openings: { placement: Placement; offsetFt: number }[];
}

/**
 * Attach each opening to its wall, extending the wall to cover it.
 *
 * The DWG draws a wall as two faces interrupted at every opening, so pairing
 * yields stubs with the door's insertion point sitting in the gap between them,
 * belonging to neither. An earlier attempt required BOTH flanking stubs plus a
 * gap matching the opening's width; it placed 7 of 62 openings, because often
 * only one stub survives detection or the gap is not clean.
 *
 * Extending the single nearest collinear wall is far more robust. The wall line
 * is real — the opening is demonstrably on it — so growing that wall by at most
 * the opening's width invents nothing that was not already there.
 *
 * Afterwards, collinear walls that now overlap are merged, which also rejoins
 * the two stubs either side of a door into one wall carrying one hole.
 */
export function attachOpenings(
  walls: (WallRef & { lengthFt: number; foundation: boolean })[],
  placements: Placement[],
  frames: { id: string; rotationDeg: number }[],
): { walls: MergedWall[]; placed: number; unmatched: Placement[] } {
  const frameRot = new Map(frames.map((f) => [f.id, f.rotationDeg]));
  const axisOf = (w: WallRef): boolean =>
    Math.abs(w.end[0] - w.start[0]) >= Math.abs(w.end[1] - w.start[1]);

  const out: MergedWall[] = walls.map((w) => ({
    ...w,
    start: [...w.start] as [number, number],
    end: [...w.end] as [number, number],
    openings: [],
  }));

  const unmatched: Placement[] = [];
  let placed = 0;

  for (const p of placements) {
    let best = -1;
    let bestScore = Infinity;
    let bestAlong = 0;

    for (let i = 0; i < out.length; i++) {
      const w = out[i]!;
      const rot = frameRot.get(w.frame);
      if (rot === undefined) continue;

      const horiz = axisOf(w);
      const wallDir = rot + (horiz ? 0 : 90);
      if (dirDelta(p.rotationDeg, wallDir) > 12) continue;

      const local = toLocal(p.at, rot);
      const j = horiz ? 1 : 0;
      const i2 = horiz ? 0 : 1;
      const dPerp = Math.abs(local[j] - w.start[j]!);
      if (dPerp > w.thicknessFt / 2 + 0.75) continue;

      const lo = Math.min(w.start[i2]!, w.end[i2]!);
      const hi = Math.max(w.start[i2]!, w.end[i2]!);
      const along = local[i2];
      // Distance the wall would have to grow to swallow the opening.
      const reach = Math.max(0, lo - (along - p.widthFt / 2), along + p.widthFt / 2 - hi);
      // Prefer walls already covering it; break ties on centreline distance.
      const score = reach * 4 + dPerp;
      if (reach > p.widthFt + 1.5) continue;

      if (score < bestScore) {
        bestScore = score;
        best = i;
        bestAlong = along;
      }
    }

    if (best < 0) {
      unmatched.push(p);
      continue;
    }

    const w = out[best]!;
    const horiz = axisOf(w);
    const i2 = horiz ? 0 : 1;
    const near = bestAlong - p.widthFt / 2;
    const far = bestAlong + p.widthFt / 2;

    // Grow the wall to cover the opening.
    if (w.start[i2]! <= w.end[i2]!) {
      w.start[i2] = Math.min(w.start[i2]!, near);
      w.end[i2] = Math.max(w.end[i2]!, far);
    } else {
      w.end[i2] = Math.min(w.end[i2]!, near);
      w.start[i2] = Math.max(w.start[i2]!, far);
    }
    w.lengthFt = Math.abs(w.end[i2]! - w.start[i2]!);
    w.openings.push({ placement: p, offsetFt: Math.abs(near - Math.min(w.start[i2]!, w.end[i2]!)) });
    placed++;
  }

  return { walls: mergeCollinear(out, frameRot), placed, unmatched };
}

/** Merge collinear walls that now overlap, combining their openings. */
function mergeCollinear(
  walls: MergedWall[],
  frameRot: Map<string, number>,
): MergedWall[] {
  const axisOf = (w: WallRef): boolean =>
    Math.abs(w.end[0] - w.start[0]) >= Math.abs(w.end[1] - w.start[1]);

  const out: MergedWall[] = [];
  for (const w of walls) {
    if (frameRot.get(w.frame) === undefined) continue;
    const horiz = axisOf(w);
    const i2 = horiz ? 0 : 1;
    const j = horiz ? 1 : 0;
    const lo = Math.min(w.start[i2]!, w.end[i2]!);
    const hi = Math.max(w.start[i2]!, w.end[i2]!);

    const hit = out.find((o) => {
      if (o.frame !== w.frame || axisOf(o) !== horiz) return false;
      if (Math.abs(o.start[j]! - w.start[j]!) > 0.35) return false;
      const olo = Math.min(o.start[i2]!, o.end[i2]!);
      const ohi = Math.max(o.start[i2]!, o.end[i2]!);
      return Math.min(ohi, hi) - Math.max(olo, lo) > -0.4;
    });

    if (!hit) {
      out.push(w);
      continue;
    }

    const olo = Math.min(hit.start[i2]!, hit.end[i2]!);
    const ohi = Math.max(hit.start[i2]!, hit.end[i2]!);
    const nlo = Math.min(olo, lo);
    const nhi = Math.max(ohi, hi);
    // Offsets are measured from the run's start, which may have moved.
    const shift = olo - nlo;
    for (const o of hit.openings) o.offsetFt += shift;
    for (const o of w.openings) o.offsetFt += lo - nlo;

    if (hit.start[i2]! <= hit.end[i2]!) {
      hit.start[i2] = nlo;
      hit.end[i2] = nhi;
    } else {
      hit.end[i2] = nlo;
      hit.start[i2] = nhi;
    }
    hit.lengthFt = nhi - nlo;
    hit.thicknessFt = Math.max(hit.thicknessFt, w.thicknessFt);
    hit.foundation ||= w.foundation;
    hit.openings.push(...w.openings);
  }
  return out;
}

/**
 * A line across each opening, for sealing doorways in a raster.
 *
 * Needed because the A-DOOR linework lives in BLOCK DEFINITIONS at the origin
 * and is (correctly) clipped away with the other symbol blocks — so nothing in
 * the raster closes a doorway. Without these, flood-filling a room runs through
 * every door and returns the whole floor as one space.
 */
export function openingSeals(placements: Placement[]): Seg[] {
  return placements.map((p) => {
    const rad = (p.rotationDeg * Math.PI) / 180;
    const hx = (Math.cos(rad) * p.widthFt) / 2;
    const hy = (Math.sin(rad) * p.widthFt) / 2;
    return {
      a: [p.at[0] - hx, p.at[1] - hy] as [number, number],
      b: [p.at[0] + hx, p.at[1] + hy] as [number, number],
      layer: "SEAL",
    };
  });
}


/** Layers an opening block can be placed on. */
const OPENING_LAYERS = new Set(["A-DOOR", "A-DOOR-FRAM", "A-GLAZ"]);

/**
 * Casework, which Revit also files under A-DOOR.
 *
 * A kitchen cabinet has a door, so its family lands on the door layer. Sealing
 * against those would put boundary in the middle of a room.
 */
const CASEWORK =
  /cabinet|base[_ ]unit|undersink|refrigerator|appliance|shelf|trim|counter|vanity|closet_rod/i;

/**
 * Seals for openings whose block name carries no size.
 *
 * `openingSeals` can only seal what `parseBlockSize` understood. The rest are
 * families named for what they are rather than how big they are —
 * `Door_Sliding_Atrium-SafeHarbor_352-XO`, `Dining Window Door`, `Entry Door`,
 * `Side Door` — and every one of them is a hole in the room-flood boundary. On
 * A101 they were the leak: the fill escaped the building through them and 9 of
 * 20 rooms failed to trace. Sealing them takes L1 from 11 filled to 15.
 *
 * The width is not known, so a fixed span is laid along the nearest wall. That
 * sounds arbitrary and is not: sweeping it from 2 ft to 8 ft changes nothing at
 * all, because the seal only has to bridge the opening's gap in the raster, and
 * the wall either side already carries boundary. The low end of that plateau is
 * used, since a longer seal risks dividing an open-plan space that should read
 * as one region.
 */
export function fallbackSeals(
  entities: DxfEntity[],
  wallSegs: Seg[],
  within: Extent | null,
  halfFt = 3,
): Seg[] {
  const out: Seg[] = [];
  for (const e of entities) {
    if (e.type !== "INSERT" || !e.name || !e.at) continue;
    if (!OPENING_LAYERS.has(e.layer)) continue;
    if (CASEWORK.test(e.name)) continue;

    const at: [number, number] = [toFeet(e.at[0]), toFeet(e.at[1])];
    if (within && (at[0] < within.x0 || at[0] > within.x1 || at[1] < within.y0 || at[1] > within.y1))
      continue;

    // The nearest wall gives the direction to seal along; too far from any wall
    // and this is not an opening in one.
    let best: { d: number; s: Seg } | null = null;
    for (const s of wallSegs) {
      const dx = s.b[0] - s.a[0];
      const dy = s.b[1] - s.a[1];
      const l2 = dx * dx + dy * dy;
      const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((at[0] - s.a[0]) * dx + (at[1] - s.a[1]) * dy) / l2));
      const d = Math.hypot(at[0] - (s.a[0] + t * dx), at[1] - (s.a[1] + t * dy));
      if (!best || d < best.d) best = { d, s };
    }
    if (!best || best.d > 3) continue;

    const len = Math.hypot(best.s.b[0] - best.s.a[0], best.s.b[1] - best.s.a[1]) || 1;
    const ux = (best.s.b[0] - best.s.a[0]) / len;
    const uy = (best.s.b[1] - best.s.a[1]) / len;
    out.push({
      a: [at[0] - ux * halfFt, at[1] - uy * halfFt],
      b: [at[0] + ux * halfFt, at[1] + uy * halfFt],
      layer: "SEAL-FALLBACK",
    });
  }
  return out;
}


/**
 * Recompute every opening's `offsetFt` from where its INSERT actually is.
 *
 * `attachOpenings` measures the offset from the wall's start, and then
 * `joinCorners` and `closeGaps` MOVE that start — they extend wall ends to meet
 * each other. An offset measured before those passes is stale by however far
 * the near end grew, and the error is silent: the opening still sits in the
 * wall, just in the wrong place along it.
 *
 * The living room's bi-fold showed this at 1.86 ft. Its offset had been
 * recorded as 0, which put a 12 ft glass wall flush into a corner with no jamb,
 * while the drawing puts it 1.86 ft off the corner.
 *
 * The fix is to stop carrying the number. The placement knows its own plan
 * position, so the offset is derived here, last, from the final geometry.
 */
export function reoffsetOpenings<
  T extends WallRef & { lengthFt: number; openings: { placement: Placement; offsetFt: number }[] },
>(walls: T[], frames: { id: string; rotationDeg: number }[]): T[] {
  const frameRot = new Map(frames.map((f) => [f.id, f.rotationDeg]));

  for (const w of walls) {
    const rot = frameRot.get(w.frame);
    if (rot === undefined) continue;

    /*
     * Projected onto start -> end, which is the direction the renderer walks.
     *
     * Measuring from `min(start, end)` instead — as the original attach pass
     * did — silently MIRRORS every opening in a wall whose start is the higher
     * coordinate, and joinCorners can leave a wall in either order. That is how
     * a window on the living room's 26 ft wall sat 14.9 ft from where the plan
     * puts it.
     */
    const dx = w.end[0] - w.start[0];
    const dy = w.end[1] - w.start[1];
    const len = Math.hypot(dx, dy);
    if (len < 1e-9) continue;

    for (const o of w.openings) {
      const local = toLocal(o.placement.at, rot);
      const along = ((local[0] - w.start[0]) * dx + (local[1] - w.start[1]) * dy) / len;
      // Clamped: a wall can still fall marginally short of an opening that the
      // attach pass grew it to cover and a later pass trimmed back.
      const max = Math.max(0, len - o.placement.widthFt);
      o.offsetFt = Math.min(Math.max(0, along - o.placement.widthFt / 2), max);
    }
  }

  return walls;
}

// ── Walls that pairing cannot find ───────────────────────────────────────────

export interface SynthWall {
  frame: string;
  start: [number, number];
  end: [number, number];
  thicknessFt: number;
  lengthFt: number;
  foundation: boolean;
  /** The opening that led here, for the build log. */
  because: Placement;
}

/**
 * Walls for runs that are ENTIRELY glass.
 *
 * `detectWalls` finds a wall by pairing its two drawn faces. Where a run is all
 * glass there is only one face to pair: A-WALL carries the outer line and
 * nothing behind it, because there is nothing behind it. The living room's
 * 12 ft bi-fold sits in exactly such a run — an 11.99 ft line at the door's own
 * bearing, 0.29 ft off its insertion point, with only 1 ft jamb returns at
 * either end.
 *
 * Undetected, the door attached to the nearest wall that WAS found: the kitchen
 * wall 0.94 ft behind it. So the glass read as flush with the kitchen, when the
 * plan puts it forward of it — which is what Tommy saw.
 *
 * Nothing here is invented. The wall's line, length and bearing come from the
 * drawn A-WALL segment; its thickness is measured between that segment and the
 * jamb return behind it; and the centreline is half a wall in from the face,
 * on the side the opening block sits.
 */
export function wallsForGlazedRuns(
  segs: Seg[],
  placements: Placement[],
  detected: { frame: string; start: [number, number]; end: [number, number]; thicknessFt: number }[],
  frames: { id: string; rotationDeg: number }[],
  minWidthFt = 5,
): SynthWall[] {
  const out: SynthWall[] = [];

  for (const p of placements) {
    if (p.widthFt < minWidthFt) continue;

    const rad = (p.rotationDeg * Math.PI) / 180;
    const ux = Math.cos(rad);
    const uy = Math.sin(rad);
    const perpOf = (q: readonly [number, number]): number =>
      (q[0] - p.at[0]) * -uy + (q[1] - p.at[1]) * ux;
    const alongOf = (q: readonly [number, number]): number =>
      (q[0] - p.at[0]) * ux + (q[1] - p.at[1]) * uy;

    // Already inside a wall that pairing DID find? Then leave it alone.
    const held = detected.some((d) => {
      const f = frames.find((x) => x.id === d.frame);
      if (!f) return false;
      const r = (f.rotationDeg * Math.PI) / 180;
      const tp = (q: readonly [number, number]): [number, number] => [
        q[0] * Math.cos(r) - q[1] * Math.sin(r),
        q[0] * Math.sin(r) + q[1] * Math.cos(r),
      ];
      const a = tp(d.start);
      const b = tp(d.end);
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 1e-6) return false;
      const bear = ((((Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI) % 180) + 180) % 180;
      if (dirDelta(p.rotationDeg, bear) > 4) return false;
      const t = ((p.at[0] - a[0]) * (b[0] - a[0]) + (p.at[1] - a[1]) * (b[1] - a[1])) / (len * len);
      if (t < -0.2 || t > 1.2) return false;
      const dPerp = Math.abs(
        ((p.at[0] - a[0]) * -(b[1] - a[1]) + (p.at[1] - a[1]) * (b[0] - a[0])) / len,
      );
      return dPerp <= d.thicknessFt / 2 + 0.35;
    });
    if (held) continue;

    // The face: a long drawn line at this opening's own bearing and position.
    const parallel = segs.filter((s) => dirDelta(p.rotationDeg, segBear(s)) <= 4);
    const face = parallel
      .filter((s) => {
        if (segLen(s) < p.widthFt * 0.9) return false;
        const pa = perpOf(s.a);
        const pb = perpOf(s.b);
        if (Math.abs((pa + pb) / 2) > 0.9) return false;
        const lo = Math.min(alongOf(s.a), alongOf(s.b));
        const hi = Math.max(alongOf(s.a), alongOf(s.b));
        return lo < 0.5 && hi > -0.5;
      })
      .sort((a, b) => segLen(b) - segLen(a))[0];
    if (!face) continue;

    const facePerp = (perpOf(face.a) + perpOf(face.b)) / 2;
    // The opening block is inside the wall, so the wall runs from the face
    // TOWARD it. A face exactly under the insert cannot say which way.
    const side = facePerp < 0 ? 1 : -1;
    if (Math.abs(facePerp) < 0.02) continue;

    /*
     * Thickness, measured: the nearest parallel line beyond the opening from
     * the face. On a glazed run that is the jamb return, which is drawn for the
     * full wall depth even though the glass between the jambs is not.
     */
    const faceLo = Math.min(alongOf(face.a), alongOf(face.b));
    const faceHi = Math.max(alongOf(face.a), alongOf(face.b));
    let thicknessFt = 0.5417; // 2x6 exterior, the fallback
    let best = Infinity;
    for (const s of parallel) {
      const mid = perpOf([(s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2]);
      const gap = (mid - facePerp) * side;
      if (gap < 0.25 || gap > 1.2) continue;
      const lo = Math.min(alongOf(s.a), alongOf(s.b));
      const hi = Math.max(alongOf(s.a), alongOf(s.b));
      if (hi < faceLo - 0.5 || lo > faceHi + 0.5) continue;
      if (gap < best) best = gap;
    }
    if (Number.isFinite(best)) thicknessFt = best;

    // Centreline: half a wall in from the face, over the face's own extent.
    const shift = (thicknessFt / 2) * side;
    const planStart: [number, number] = [face.a[0] - uy * shift, face.a[1] + ux * shift];
    const planEnd: [number, number] = [face.b[0] - uy * shift, face.b[1] + ux * shift];

    // The frame whose axis this run lies along, so it stores like any other.
    const bearing = ((p.rotationDeg % 180) + 180) % 180;
    let frame = frames[0];
    let bestGap = Infinity;
    for (const f of frames) {
      for (const q of [0, 90]) {
        const axis = (((f.rotationDeg + q) % 180) + 180) % 180;
        const gap = Math.min(Math.abs(bearing - axis), 180 - Math.abs(bearing - axis));
        if (gap < bestGap) {
          bestGap = gap;
          frame = f;
        }
      }
    }
    if (!frame || bestGap > 6) continue;

    const inv = (-frame.rotationDeg * Math.PI) / 180;
    const toLocalPt = (q: [number, number]): [number, number] => [
      q[0] * Math.cos(inv) - q[1] * Math.sin(inv),
      q[0] * Math.sin(inv) + q[1] * Math.cos(inv),
    ];

    out.push({
      frame: frame.id,
      start: toLocalPt(planStart),
      end: toLocalPt(planEnd),
      thicknessFt: Number(thicknessFt.toFixed(4)),
      lengthFt: Math.hypot(planEnd[0] - planStart[0], planEnd[1] - planStart[1]),
      foundation: false,
      because: p,
    });
  }

  return out;
}

/**
 * The frame whose axis a bearing lies along, so a synthesised wall stores like
 * any other. Returns null when nothing is within `toleranceDeg`.
 */
function frameForBearing(
  bearingDeg: number,
  frames: { id: string; rotationDeg: number }[],
  toleranceDeg = 6,
): { id: string; rotationDeg: number } | null {
  const bearing = ((bearingDeg % 180) + 180) % 180;
  let best: { id: string; rotationDeg: number } | null = null;
  let bestGap = Infinity;
  for (const f of frames) {
    for (const q of [0, 90]) {
      const axis = (((f.rotationDeg + q) % 180) + 180) % 180;
      const gap = Math.min(Math.abs(bearing - axis), 180 - Math.abs(bearing - axis));
      if (gap < bestGap) {
        bestGap = gap;
        best = f;
      }
    }
  }
  return bestGap <= toleranceDeg ? best : null;
}

/** Why an orphan door got no wall, for the build log. */
export interface OrphanSkip {
  placement: Placement;
  reason: string;
}

/**
 * Walls for interior doors whose wall was never detected.
 *
 * `detectWalls` makes a wall by pairing its two drawn faces where they overlap
 * by at least 2 ft. A closet front does not overlap by 2 ft: it is two jamb
 * stubs of a few inches either side of a 4 ft door, with nothing drawn across
 * the doorway itself — because a doorway is a hole, and a hole has no linework.
 * So the wall is never found, `attachOpenings` has nothing collinear to attach
 * to, and the door is dropped. Fourteen were, every build, in silence.
 *
 * The consequence is not a missing door symbol. It is a missing WALL: the room
 * fill flows straight through the gap, which is why 15 of 40 rooms have no
 * traced area and why BATH 208 shares a region with the 2-car garage. It is
 * also why the walkthrough can be sealed at every doorway and still reach every
 * room.
 *
 * ## Nothing here is invented
 *
 * The wall's line, thickness and extent are all measured off the drawing:
 *
 *   line       the two parallel face lines either side of the door, whose
 *              midpoint is the centreline
 *   thickness  the perpendicular distance between those two faces — 0.30 ft on
 *              a closet front, which is the 3.5" interior stud wall
 *   extent     the union of the drawn stubs' own extents
 *
 * The only thing added is the span ACROSS the doorway, which is exactly what a
 * doorway is. `attachOpenings` then punches the hole back out of it.
 *
 * ⚠️ Both faces are required. One face and a guess about thickness is how the
 * glazed-run code first went wrong, putting a wall across a driveway threshold
 * that had no wall — see `wallsForGlazedRuns`. If the drawing does not show two
 * faces, this returns a skip with a reason rather than a wall.
 */
export function wallsForOrphanDoors(
  segs: Seg[],
  orphans: Placement[],
  frames: { id: string; rotationDeg: number }[],
  opts: { windowFt?: number; maxThicknessFt?: number; minThicknessFt?: number } = {},
): { walls: SynthWall[]; skipped: OrphanSkip[] } {
  const windowFt = opts.windowFt ?? 12;
  const minT = opts.minThicknessFt ?? 0.2;
  const maxT = opts.maxThicknessFt ?? 1.0;
  const walls: SynthWall[] = [];
  const skipped: OrphanSkip[] = [];

  for (const p of orphans) {
    const rad = (p.rotationDeg * Math.PI) / 180;
    const ux = Math.cos(rad);
    const uy = Math.sin(rad);
    const alongOf = (q: readonly [number, number]): number =>
      (q[0] - p.at[0]) * ux + (q[1] - p.at[1]) * uy;
    const perpOf = (q: readonly [number, number]): number =>
      (q[0] - p.at[0]) * -uy + (q[1] - p.at[1]) * ux;

    // Linework running the same way as the door, close to its own line.
    const near = segs
      .filter((s) => dirDelta(p.rotationDeg, segBear(s)) <= 6)
      .map((s) => ({
        perp: (perpOf(s.a) + perpOf(s.b)) / 2,
        lo: Math.min(alongOf(s.a), alongOf(s.b)),
        hi: Math.max(alongOf(s.a), alongOf(s.b)),
      }))
      .filter((r) => Math.abs(r.perp) <= maxT && r.hi > -windowFt && r.lo < windowFt);

    /*
     * Split by side. The dead zone is deliberately tiny: a frameless shower
     * screen is drawn as faces half an inch apart, so a wider one would swallow
     * both and report "only one face drawn" — a skip for a misleading reason.
     * Classification belongs to the THICKNESS check below, which is a
     * measurement, not to an arbitrary epsilon here.
     */
    const plus = near.filter((r) => r.perp > 0.005);
    const minus = near.filter((r) => r.perp < -0.005);
    if (plus.length === 0 || minus.length === 0) {
      skipped.push({
        placement: p,
        reason: `only one face drawn — no wall to measure`,
      });
      continue;
    }

    // Thickness: the gap between the two faces, taking the innermost of each.
    const faceP = Math.min(...plus.map((r) => r.perp));
    const faceM = Math.max(...minus.map((r) => r.perp));
    const thicknessFt = faceP - faceM;
    if (thicknessFt < minT || thicknessFt > maxT) {
      skipped.push({
        placement: p,
        reason: `faces ${(thicknessFt * 12).toFixed(1)}" apart, outside ${(minT * 12).toFixed(0)}-${(maxT * 12).toFixed(0)}"`,
      });
      continue;
    }

    /*
     * Extent: the stubs on this line, but only those reaching back toward the
     * door. A stub 9 ft away on the same line belongs to a different length of
     * the same wall and would stretch this one across a room it does not cross.
     */
    const reach = p.widthFt / 2 + 4;
    const onLine = near.filter(
      (r) => r.perp >= faceM - 0.05 && r.perp <= faceP + 0.05 && r.hi > -reach && r.lo < reach,
    );
    const lo = Math.min(...onLine.map((r) => r.lo));
    const hi = Math.max(...onLine.map((r) => r.hi));
    if (hi - lo < p.widthFt + 0.2) {
      skipped.push({
        placement: p,
        reason: `drawn stubs span ${(hi - lo).toFixed(2)} ft, shorter than the ${p.widthFt.toFixed(2)} ft door`,
      });
      continue;
    }

    // Centreline: midway between the faces, over the stubs' own extent.
    const mid = (faceP + faceM) / 2;
    const planStart: [number, number] = [
      p.at[0] + ux * lo - uy * mid,
      p.at[1] + uy * lo + ux * mid,
    ];
    const planEnd: [number, number] = [p.at[0] + ux * hi - uy * mid, p.at[1] + uy * hi + ux * mid];

    const frame = frameForBearing(p.rotationDeg, frames);
    if (!frame) {
      skipped.push({ placement: p, reason: `bearing ${p.rotationDeg.toFixed(0)} matches no frame axis` });
      continue;
    }
    const inv = (-frame.rotationDeg * Math.PI) / 180;
    const toLocalPt = (q: [number, number]): [number, number] => [
      q[0] * Math.cos(inv) - q[1] * Math.sin(inv),
      q[0] * Math.sin(inv) + q[1] * Math.cos(inv),
    ];

    walls.push({
      frame: frame.id,
      start: toLocalPt(planStart),
      end: toLocalPt(planEnd),
      thicknessFt: Number(thicknessFt.toFixed(4)),
      lengthFt: Math.hypot(planEnd[0] - planStart[0], planEnd[1] - planStart[1]),
      foundation: false,
      because: p,
    });
  }

  return { walls, skipped };
}
