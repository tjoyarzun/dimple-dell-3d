/**
 * The maths behind editing furniture in the 3D view, kept free of React and
 * three.js so it can be tested in node.
 *
 * Everything here works in PLAN feet (X east, Y north). A piece's own axes are
 * its plan axes turned by `rotationDeg`, counter-clockwise, the same rule the
 * mesh follows: `rotation.y = rotationDeg` in world space, where world Z is
 * minus plan Y, comes out as the same turn seen from above.
 */
import type { HouseModel } from "../model/schema";
import type { FurniturePiece } from "../state/scheme";
import { frameToPage } from "../geometry/coords";

type P2 = [number, number];

/** How close a drag must come to a wall bearing before it snaps, degrees. */
const SNAP_WITHIN_DEG = 6;

/** Shortest angular distance between two bearings, 0..180 degrees. */
function angleGap(a: number, b: number): number {
  const d = (((a - b) % 360) + 360) % 360;
  return d > 180 ? 360 - d : d;
}

/** Snap to the nearest wall bearing, or leave the angle alone. */
export function snapRotation(deg: number, targets: number[], withinDeg = SNAP_WITHIN_DEG): number {
  const norm = ((deg % 360) + 360) % 360;
  let best = norm;
  let bestGap = withinDeg;
  for (const t of targets) {
    const tn = ((t % 360) + 360) % 360;
    const gap = angleGap(norm, tn);
    if (gap < bestGap) {
      bestGap = gap;
      best = tn;
    }
  }
  return best;
}

/** A point in the piece's own axes, in plan feet. */
export function localToPlan(piece: FurniturePiece, [x, y]: P2): P2 {
  const rad = (piece.rotationDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return [piece.at[0] + x * cos - y * sin, piece.at[1] + x * sin + y * cos];
}

/** A plan point in the piece's own axes. */
function planToLocal(piece: FurniturePiece, [px, py]: P2): P2 {
  const rad = (piece.rotationDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = px - piece.at[0];
  const dy = py - piece.at[1];
  return [dx * cos + dy * sin, -dx * sin + dy * cos];
}

/** Corners of a rotated piece, in plan feet. */
export function cornersOf(piece: FurniturePiece): P2[] {
  const hw = piece.size[0] / 2;
  const hh = piece.size[1] / 2;
  return (
    [
      [-hw, -hh],
      [hw, -hh],
      [hw, hh],
      [-hw, hh],
    ] as P2[]
  ).map((p) => localToPlan(piece, p));
}

/** Where a ray meets the horizontal plane `y = floorY`, as world [x, z]. */
export function rayToFloor(
  ray: {
    origin: { x: number; y: number; z: number };
    direction: { x: number; y: number; z: number };
  },
  floorY: number,
): P2 | null {
  const { origin: o, direction: d } = ray;
  if (Math.abs(d.y) < 1e-9) return null;
  const t = (floorY - o.y) / d.y;
  if (t < 0) return null;
  return [o.x + t * d.x, o.z + t * d.z];
}

/**
 * A resize handle, as the side of the piece it sits on: -1, 0 or 1 along each
 * of the piece's own axes. `[1, 1]` is a corner; `[1, 0]` is the middle of
 * the +X edge, which changes the width only.
 */
export type Handle = readonly [-1 | 0 | 1, -1 | 0 | 1];

/** The eight handles: four corners, then four edge midpoints. */
export const HANDLES: readonly Handle[] = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];

/**
 * Drag one handle to `pointer` and keep the opposite side where it was.
 *
 * Worked in the piece's own axes, so a piece turned to a wall's 69.7 degrees
 * resizes along its own edges rather than the screen's. Sizes land on whole
 * `stepFt` (an inch), which is what the size boxes show, and stop at `minFt`
 * instead of flipping inside out when the pointer crosses over.
 */
export function resizeFromHandle(
  piece: FurniturePiece,
  handle: Handle,
  pointer: P2,
  minFt = 0.25,
  stepFt = 1 / 12,
): { at: P2; size: P2 } {
  const local = planToLocal(piece, pointer);
  const centre: P2 = [0, 0];
  const size: P2 = [piece.size[0], piece.size[1]];
  for (const axis of [0, 1] as const) {
    const side = handle[axis];
    if (side === 0) continue;
    const fixed = (-side * piece.size[axis]) / 2;
    size[axis] = Math.max(minFt, Math.round((side * (local[axis] - fixed)) / stepFt) * stepFt);
    centre[axis] = fixed + (side * size[axis]) / 2;
  }
  return { at: localToPlan(piece, centre), size };
}

/** One wall on a level, in plan feet: its centreline and its thickness. */
export interface WallSegment {
  a: P2;
  b: P2;
  thickness: number;
}

export function wallSegments(model: HouseModel, level: string): WallSegment[] {
  const byFrame = new Map(model.frames.map((f) => [f.id, f]));
  return model.walls.flatMap((w) => {
    const frame = byFrame.get(w.frame);
    if (w.level !== level || !frame) return [];
    return [
      { a: frameToPage(w.start, frame), b: frameToPage(w.end, frame), thickness: w.thickness },
    ];
  });
}

/** The gap from one side of a piece to the wall face it faces. */
export interface Gap {
  /** Feet, never negative. */
  ft: number;
  /** On the piece's edge, plan feet. */
  from: P2;
  /** On the wall face, plan feet. */
  to: P2;
}

/**
 * Distance along a ray to a wall's near FACE, or null if it misses.
 *
 * The centreline is hit first, then the half thickness is taken off along the
 * ray, which is exact for the face line whatever angle the ray meets it at.
 */
function hitFace(o: P2, d: P2, w: WallSegment): number | null {
  const ex = w.b[0] - w.a[0];
  const ey = w.b[1] - w.a[1];
  const denom = d[0] * ey - d[1] * ex;
  if (Math.abs(denom) < 1e-9) return null;
  const ox = w.a[0] - o[0];
  const oy = w.a[1] - o[1];
  const t = (ox * ey - oy * ex) / denom;
  const u = (ox * d[1] - oy * d[0]) / denom;
  if (u < 0 || u > 1 || t < 0) return null;
  const len = Math.hypot(ex, ey);
  const cos = Math.abs(d[0] * ey - d[1] * ex) / len;
  return Math.max(0, t - w.thickness / 2 / cos);
}

/**
 * Gaps from each side of a piece to the nearest wall face, in the order
 * -Y, +X, +Y, -X of the piece's own axes. A side with no wall within `maxFt`
 * is null.
 *
 * Each side casts three rays, from both corners and the middle, because a
 * wall that ends partway along a sofa is still the wall the sofa would hit.
 */
export function wallGaps(
  piece: FurniturePiece,
  walls: readonly WallSegment[],
  maxFt = 20,
): (Gap | null)[] {
  const hw = piece.size[0] / 2;
  const hh = piece.size[1] / 2;
  const rad = (piece.rotationDeg * Math.PI) / 180;
  const ux: P2 = [Math.cos(rad), Math.sin(rad)];
  const uy: P2 = [-Math.sin(rad), Math.cos(rad)];
  const sides: { dir: P2; starts: P2[] }[] = [
    {
      dir: [-uy[0], -uy[1]],
      starts: [
        [-hw, -hh],
        [0, -hh],
        [hw, -hh],
      ],
    },
    {
      dir: ux,
      starts: [
        [hw, -hh],
        [hw, 0],
        [hw, hh],
      ],
    },
    {
      dir: uy,
      starts: [
        [-hw, hh],
        [0, hh],
        [hw, hh],
      ],
    },
    {
      dir: [-ux[0], -ux[1]],
      starts: [
        [-hw, -hh],
        [-hw, 0],
        [-hw, hh],
      ],
    },
  ];
  return sides.map(({ dir, starts }) => {
    let best: Gap | null = null;
    for (const s of starts) {
      const from = localToPlan(piece, s);
      for (const w of walls) {
        const t = hitFace(from, dir, w);
        if (t === null || t > maxFt || (best && t >= best.ft)) continue;
        best = { ft: t, from, to: [from[0] + dir[0] * t, from[1] + dir[1] * t] };
      }
    }
    return best;
  });
}
