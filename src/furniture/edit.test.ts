/**
 * The maths behind dragging, resizing and measuring furniture in the 3D view.
 * Wrong here means a piece that creeps when you resize it, or a gap label that
 * says a bed fits when it does not.
 */
import { describe, it, expect } from "vitest";
import { planToWorldXZ, worldToPlan, type PlanOffset } from "../geometry/coords";
import type { FurniturePiece } from "../state/scheme";
import {
  cornersOf,
  localToPlan,
  rayToFloor,
  resizeFromHandle,
  wallGaps,
  wallSegments,
  type WallSegment,
} from "./edit";
import { loadModel } from "../model/loadModel";

const piece = (over: Partial<FurniturePiece> = {}): FurniturePiece => ({
  id: "p",
  kind: "sofa",
  level: "L2",
  at: [10, 20],
  size: [6, 3],
  heightFt: 3,
  rotationDeg: 0,
  ...over,
});

describe("worldToPlan", () => {
  it("inverts planToWorldXZ", () => {
    const off: PlanOffset = { x: -560.3, z: 280.7, y: 11 };
    for (const p of [
      [0, 0],
      [-571.02, 302.25],
      [12.5, -3.25],
    ] as [number, number][]) {
      const [x, z] = planToWorldXZ(p, off);
      const back = worldToPlan(x, z, off);
      expect(back[0]).toBeCloseTo(p[0], 9);
      expect(back[1]).toBeCloseTo(p[1], 9);
    }
  });
});

describe("rayToFloor", () => {
  it("finds where a downward ray meets the floor", () => {
    const s = Math.SQRT1_2;
    const hit = rayToFloor({ origin: { x: 0, y: 21, z: 4 }, direction: { x: s, y: -s, z: 0 } }, 11);
    expect(hit![0]).toBeCloseTo(10, 9);
    expect(hit![1]).toBeCloseTo(4, 9);
  });

  it("misses when the ray points away or runs parallel", () => {
    expect(rayToFloor({ origin: { x: 0, y: 5, z: 0 }, direction: { x: 0, y: 1, z: 0 } }, 0)).toBe(
      null,
    );
    expect(rayToFloor({ origin: { x: 0, y: 5, z: 0 }, direction: { x: 1, y: 0, z: 0 } }, 0)).toBe(
      null,
    );
  });
});

describe("resizeFromHandle", () => {
  for (const rotationDeg of [0, 90, 37]) {
    it(`keeps the opposite corner fixed at ${rotationDeg} degrees`, () => {
      const p = piece({ rotationDeg });
      const before = cornersOf(p);
      // Drag the +X+Y corner (index 2) out by 1 ft and 2 ft in the piece's own axes.
      const pointer = localToPlan(p, [3 + 1, 1.5 + 2]);
      const r = resizeFromHandle(p, [1, 1], pointer);
      expect(r.size[0]).toBeCloseTo(7, 9);
      expect(r.size[1]).toBeCloseTo(5, 9);
      const after = cornersOf({ ...p, ...r });
      expect(after[0]![0]).toBeCloseTo(before[0]![0], 9);
      expect(after[0]![1]).toBeCloseTo(before[0]![1], 9);
      expect(after[2]![0]).toBeCloseTo(pointer[0], 9);
      expect(after[2]![1]).toBeCloseTo(pointer[1], 9);
    });
  }

  it("moves one edge only from an edge handle", () => {
    const p = piece({ rotationDeg: 37 });
    // Pull the -X edge 2 ft further out; anywhere along Y, which must be ignored.
    const r = resizeFromHandle(p, [-1, 0], localToPlan(p, [-5, 9]));
    expect(r.size[0]).toBeCloseTo(8, 9);
    expect(r.size[1]).toBe(3);
    const before = cornersOf(p);
    const after = cornersOf({ ...p, ...r });
    // Corners 1 and 2 are the +X edge, which stays put.
    for (const i of [1, 2]) {
      expect(after[i]![0]).toBeCloseTo(before[i]![0], 9);
      expect(after[i]![1]).toBeCloseTo(before[i]![1], 9);
    }
  });

  it("lands on whole inches", () => {
    const p = piece({ rotationDeg: 37 });
    const r = resizeFromHandle(p, [1, 0], localToPlan(p, [3.05, 0]));
    expect(r.size[0] * 12).toBeCloseTo(73, 9);
  });

  it("stops at the minimum size instead of turning inside out", () => {
    const p = piece({ rotationDeg: 37 });
    const r = resizeFromHandle(p, [1, 1], localToPlan(p, [-10, -10]), 0.5);
    expect(r.size).toEqual([0.5, 0.5]);
    const after = cornersOf({ ...p, ...r });
    const before = cornersOf(p);
    expect(after[0]![0]).toBeCloseTo(before[0]![0], 9);
    expect(after[0]![1]).toBeCloseTo(before[0]![1], 9);
  });
});

describe("wallGaps", () => {
  // A 2 x 2 ft piece at the origin, and a 6" wall whose centreline runs north
  // along x = 5. Its near face is at 4.75, the piece's +X side at 1.
  const wall: WallSegment = { a: [5, -10], b: [5, 10], thickness: 0.5 };
  const sq = piece({ at: [0, 0], size: [2, 2] });

  it("measures to the wall's face, not its centreline", () => {
    const [s, e, n, w] = wallGaps(sq, [wall]);
    expect(e!.ft).toBeCloseTo(3.75, 9);
    expect(e!.to[0]).toBeCloseTo(4.75, 9);
    expect(s).toBe(null);
    expect(n).toBe(null);
    expect(w).toBe(null);
  });

  it("follows the piece round when it is turned", () => {
    // At 90 degrees the piece's -Y side faces east.
    const gaps = wallGaps({ ...sq, rotationDeg: 90 }, [wall]);
    expect(gaps[0]!.ft).toBeCloseTo(3.75, 9);
    expect(gaps[1]).toBe(null);
  });

  it("catches a wall that ends partway along a side", () => {
    // Only the north corner's ray reaches this one; the middle ray misses it.
    const stub: WallSegment = { a: [5, 0.8], b: [5, 10], thickness: 0.5 };
    expect(wallGaps(sq, [stub])[1]!.ft).toBeCloseTo(3.75, 9);
  });

  it("ignores walls further than the limit", () => {
    expect(wallGaps(sq, [wall], 3)[1]).toBe(null);
  });

  it("finds walls round a piece in the real house", () => {
    const model = loadModel();
    const walls = wallSegments(model, "L2");
    expect(walls.length).toBeGreaterThan(20);
    // The middle of the L2 slab is indoors, so something must be in reach.
    const rects = model.levels.find((l) => l.id === "L2")!.slab;
    const r = rects[0]!;
    const inside = piece({ at: [r[0] + r[2] / 2, r[1] + r[3] / 2], size: [1, 1] });
    expect(wallGaps(inside, walls).some((g) => g !== null)).toBe(true);
  });
});
