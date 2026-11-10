/**
 * Coordinate conversions between the model and the 3D scene.
 *
 * Three spaces are in play:
 *
 *   frame-local  what the model stores. Feet, axis-aligned to one of the
 *                building's rotated blocks.
 *   plan         the DWG's model space. Feet. X is EAST, Y is NORTH.
 *                Obtained by rotating frame-local by the frame's rotation.
 *   world        three.js. The plan lies in XZ, height is Y.
 *
 * The mapping is `world = (planX, height, -planY)`, and the negation matters.
 *
 * CAD is Y-up: +Y is north. three.js is Y-up too, but the ground plane is XZ,
 * and looking down at it from above puts +Z at the BOTTOM of the screen. So
 * north must become -Z. Mapping planY straight to worldZ mirrors the building
 * north-to-south: it put the garage and front door on the north side when the
 * drawing has them south, and the deck south when it should be north.
 *
 * (An earlier version of this file inherited the rule from the SVG pipeline,
 * where page Y really did increase downward. The DWG is the opposite.)
 */
import type { Frame, HouseModel, Point } from "../model/schema";

export interface PlanOffset {
  /** Subtracted from page coordinates so the building sits near the origin. */
  x: number;
  z: number;
  /** Added to elevations so the lowest floor sits at y=0. */
  y: number;
}

/** frame-local -> page. Inverse of the rotation applied during extraction. */
export function frameToPage(p: Point, frame: Frame): [number, number] {
  const t = (frame.rotationDeg * Math.PI) / 180;
  const c = Math.cos(t);
  const s = Math.sin(t);
  return [p[0] * c - p[1] * s + frame.origin[0], p[0] * s + p[1] * c + frame.origin[1]];
}

/** Centre the plan and lift the lowest floor to y=0. */
export function planOffset(model: HouseModel): PlanOffset {
  const pts: [number, number][] = [];
  for (const w of model.walls) {
    const frame = model.frames.find((f) => f.id === w.frame);
    if (!frame) continue;
    pts.push(frameToPage(w.start, frame), frameToPage(w.end, frame));
  }
  if (pts.length === 0) return { x: 0, z: 0, y: 0 };

  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  return {
    x: (Math.min(...xs) + Math.max(...xs)) / 2,
    z: (Math.min(...ys) + Math.max(...ys)) / 2,
    y: -Math.min(...model.levels.map((l) => l.elevation)),
  };
}

/**
 * frame-local -> world XZ, centred.
 *
 * Note the negated Y: north (+planY) becomes -Z so the model is not mirrored.
 * See the header.
 */
export function frameToWorldXZ(p: Point, frame: Frame, off: PlanOffset): [number, number] {
  const [px, py] = frameToPage(p, frame);
  return [px - off.x, -(py - off.z)];
}

/**
 * Plan coordinates -> world XZ. For things stored in plan space rather than a
 * frame: floor slabs and room label anchors.
 */
export function planToWorldXZ(p: Point, off: PlanOffset): [number, number] {
  return [p[0] - off.x, -(p[1] - off.z)];
}

/** World XZ -> plan coordinates. The inverse of `planToWorldXZ`. */
export function worldToPlan(x: number, z: number, off: PlanOffset): [number, number] {
  return [x + off.x, -z + off.z];
}

/** Overall plan extent in feet, for framing the default camera. */
export function planExtent(model: HouseModel): { width: number; depth: number } {
  const pts: [number, number][] = [];
  for (const w of model.walls) {
    const frame = model.frames.find((f) => f.id === w.frame);
    if (!frame) continue;
    pts.push(frameToPage(w.start, frame), frameToPage(w.end, frame));
  }
  if (pts.length === 0) return { width: 1, depth: 1 };
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  return { width: Math.max(...xs) - Math.min(...xs), depth: Math.max(...ys) - Math.min(...ys) };
}
