/**
 * Coordinate conversions between the model and the 3D scene.
 *
 * Three spaces are in play:
 *
 *   frame-local  what the model stores. Feet, axis-aligned to one of the
 *                building's two rotated blocks.
 *   page         the plan sheet's space. Feet. Obtained by rotating
 *                frame-local by the frame's rotation.
 *   world        three.js. The plan lies in XZ, height is Y.
 *
 * Page Y increases downward (it comes from SVG), and mapping it straight to
 * world Z means that looking down the -Y axis shows the plan the same way up as
 * the sheet. That is worth preserving: it makes the dollhouse view directly
 * comparable to A101/A102.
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

/** frame-local -> world XZ, with the plan offset applied. */
export function frameToWorldXZ(p: Point, frame: Frame, off: PlanOffset): [number, number] {
  const [px, py] = frameToPage(p, frame);
  return [px - off.x, py - off.z];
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
