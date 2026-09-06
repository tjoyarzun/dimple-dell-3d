/**
 * The projection is shared by the dimension overlay and the furniture editor,
 * so `toSvg` and `toPlan` must be exact inverses — a piece dragged in the plan
 * has to land where the dimensions say it is. There are two sign flips (plan Y
 * is north, SVG Y grows down) and a frame rotation, and getting either
 * backwards is invisible until furniture drifts.
 */
import { describe, it, expect } from "vitest";
import { planProjection } from "./projection";
import { loadModel } from "../model/loadModel";

const model = loadModel();

describe("planProjection", () => {
  it("round-trips plan -> svg -> plan", () => {
    const proj = planProjection(model);
    const points: [number, number][] = [
      [-540, 300],
      [-575.5, 262.25],
      [-509.375, 320.0],
      [0, 0],
    ];
    for (const p of points) {
      const [x, y] = proj.toSvg(p);
      const back = proj.toPlan(x, y);
      expect(back[0]).toBeCloseTo(p[0], 6);
      expect(back[1]).toBeCloseTo(p[1], 6);
    }
  });

  it("preserves distance — the projection rotates and flips, never scales", () => {
    const proj = planProjection(model);
    const a: [number, number] = [-540, 300];
    const b: [number, number] = [-530, 312];
    const [ax, ay] = proj.toSvg(a);
    const [bx, by] = proj.toSvg(b);
    expect(Math.hypot(bx - ax, by - ay)).toBeCloseTo(Math.hypot(b[0] - a[0], b[1] - a[1]), 6);
  });

  it("puts every drawn point inside the viewBox", () => {
    const proj = planProjection(model);
    for (const d of model.dimensions) {
      for (const p of [d.a, d.b]) {
        const [x, y] = proj.toSvg(p);
        expect(x).toBeGreaterThanOrEqual(0);
        expect(y).toBeGreaterThanOrEqual(0);
        expect(x).toBeLessThanOrEqual(proj.width);
        expect(y).toBeLessThanOrEqual(proj.height);
      }
    }
  });

  it("un-rotates the building so it sits square on the page", () => {
    // The main frame is ~69.7 deg off the page; un-rotating it is what keeps
    // the drawing from running diagonally across the panel.
    const proj = planProjection(model);
    expect(proj.rotationDeg).toBeCloseTo(model.frames[0]!.rotationDeg, 6);
    // A square building drawn square is far tighter than one drawn diagonally.
    expect(proj.width * proj.height).toBeLessThan(200 * 200);
  });
});

/**
 * The projection rotates, so an axis-aligned rectangle in PLAN space is a
 * diamond on the page. Anything drawn from two opposite corners is wrong.
 */
describe("rotated rectangles", () => {
  it("bounds a slab rect by all four corners, not two", () => {
    const proj = planProjection(model);
    const rect = model.levels.flatMap((l) => l.slab)[0]!;
    const [x, y, w, h] = rect;
    const corners: [number, number][] = [
      [x, y],
      [x + w, y],
      [x + w, y + h],
      [x, y + h],
    ];
    const svg = corners.map((c) => proj.toSvg(c));

    // Side lengths survive the rotation, so the true shape has the real size.
    const side = (a: number[], b: number[]): number => Math.hypot(b[0]! - a[0]!, b[1]! - a[1]!);
    expect(side(svg[0]!, svg[1]!)).toBeCloseTo(w, 6);
    expect(side(svg[1]!, svg[2]!)).toBeCloseTo(h, 6);

    // The bounding box of two OPPOSITE corners — what a naive <rect> would draw
    // — has a different area, which is the bug this guards.
    const naive =
      Math.abs(svg[2]![0] - svg[0]![0]) * Math.abs(svg[2]![1] - svg[0]![1]);
    expect(naive).not.toBeCloseTo(w * h, 2);
  });

  it("keeps every wall endpoint inside the viewBox", () => {
    // Site retaining walls stand outside the slab; omitting walls from the
    // bounds let them fall past the panel edge.
    const proj = planProjection(model);
    for (const wall of model.walls) {
      const f = model.frames.find((x) => x.id === wall.frame)!;
      const t = (f.rotationDeg * Math.PI) / 180;
      const c = Math.cos(t);
      const s = Math.sin(t);
      for (const p of [wall.start, wall.end]) {
        const [sx, sy] = proj.toSvg([
          p[0] * c - p[1] * s + f.origin[0],
          p[0] * s + p[1] * c + f.origin[1],
        ]);
        expect(sx).toBeGreaterThanOrEqual(0);
        expect(sy).toBeGreaterThanOrEqual(0);
        expect(sx).toBeLessThanOrEqual(proj.width);
        expect(sy).toBeLessThanOrEqual(proj.height);
      }
    }
  });
});
