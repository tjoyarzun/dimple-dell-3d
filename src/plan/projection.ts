/**
 * Plan coordinates to SVG coordinates.
 *
 * Shared by the dimension overlay and the furniture editor, which both need to
 * agree exactly — a piece dragged in the plan has to land where the dimensions
 * say it is.
 *
 * Two flips to keep straight. Plan Y is NORTH and SVG Y grows DOWNWARD, so the
 * vertical axis is negated; that is the same correction `coords.ts` makes when
 * it maps plan to world Z. And the building is not axis-aligned to the page, so
 * the plan is drawn rotated by the main frame's angle, which is what makes the
 * house read square in the panel instead of skewed across it.
 */
import type { HouseModel, Point } from "../model/schema";

export interface PlanProjection {
  /** Plan feet -> SVG units. */
  toSvg: (p: Point) => [number, number];
  /** SVG units -> plan feet. The inverse, for dragging. */
  toPlan: (x: number, y: number) => Point;
  /** SVG viewBox covering the whole building plus margin. */
  viewBox: string;
  width: number;
  height: number;
  /** Rotation applied, degrees. */
  rotationDeg: number;
}

/**
 * Points that must all be inside the drawing.
 *
 * Walls are included even though slabs mostly cover them: the site retaining
 * walls stand outside the slab entirely, and leaving them out let them fall
 * past the panel edge. All four corners of each rectangle are used, not two —
 * the projection rotates, so opposite corners do not bound the shape.
 */
function planPoints(model: HouseModel): Point[] {
  const pts: Point[] = [];
  for (const level of model.levels) {
    for (const [x, y, w, h] of [...level.slab, ...level.deck]) {
      pts.push([x, y], [x + w, y], [x + w, y + h], [x, y + h]);
    }
  }
  for (const [x, y, w, h] of model.driveway.rects) {
    pts.push([x, y], [x + w, y], [x + w, y + h], [x, y + h]);
  }
  for (const d of model.dimensions) pts.push(d.a, d.b);
  for (const wall of model.walls) {
    const frame = model.frames.find((f) => f.id === wall.frame);
    if (!frame) continue;
    const t = (frame.rotationDeg * Math.PI) / 180;
    const c = Math.cos(t);
    const s = Math.sin(t);
    for (const p of [wall.start, wall.end]) {
      pts.push([p[0] * c - p[1] * s + frame.origin[0], p[0] * s + p[1] * c + frame.origin[1]]);
    }
  }
  return pts;
}

/**
 * Build the projection.
 *
 * `marginFt` leaves room for the dimension strings, which are drawn OUTSIDE the
 * building — without it the outermost run is clipped by the panel edge.
 */
export function planProjection(model: HouseModel, marginFt = 6): PlanProjection {
  // Un-rotate by the dominant frame so the building sits square on the page.
  const rotationDeg = model.frames[0]?.rotationDeg ?? 0;
  const rad = (-rotationDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  // Rotate about the origin, then flip Y for SVG.
  const rotate = (p: Point): [number, number] => [
    p[0] * cos - p[1] * sin,
    -(p[0] * sin + p[1] * cos),
  ];

  const pts = planPoints(model).map(rotate);
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const x0 = (xs.length ? Math.min(...xs) : 0) - marginFt;
  const y0 = (ys.length ? Math.min(...ys) : 0) - marginFt;
  const x1 = (xs.length ? Math.max(...xs) : 1) + marginFt;
  const y1 = (ys.length ? Math.max(...ys) : 1) + marginFt;

  const width = x1 - x0;
  const height = y1 - y0;

  const toSvg = (p: Point): [number, number] => {
    const [rx, ry] = rotate(p);
    return [rx - x0, ry - y0];
  };

  const toPlan = (x: number, y: number): Point => {
    // Undo the translate, the Y flip, then the rotation.
    const rx = x + x0;
    const ry = -(y + y0);
    return [rx * cos + ry * sin, -rx * sin + ry * cos];
  };

  return { toSvg, toPlan, viewBox: `0 0 ${width} ${height}`, width, height, rotationDeg };
}
