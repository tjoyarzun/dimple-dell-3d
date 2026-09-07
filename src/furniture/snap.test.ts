/**
 * Rotation snapping. Lining a piece up with a wall by eye is the fiddliest part
 * of laying out a room, and this house makes it worse — three blocks at 69.7,
 * 80 and 10.2 degrees, so a wall-parallel angle is never a round number.
 */
import { describe, it, expect } from "vitest";
import { snapRotation } from "./FurnitureLayer";
import { loadModel } from "../model/loadModel";

/** Every bearing a wall of this building runs at. */
const wallAngles = (): number[] => {
  const model = loadModel();
  return model.frames.flatMap((f) => [0, 90, 180, 270].map((q) => (f.rotationDeg + q) % 360));
};

describe("snapRotation", () => {
  it("leaves an exact wall bearing alone", () => {
    // The first version computed an exact match as 180 degrees away and so
    // refused to snap at all.
    for (const a of wallAngles()) {
      expect(snapRotation(a, wallAngles())).toBeCloseTo(((a % 360) + 360) % 360, 6);
    }
  });

  it("pulls a near miss onto the wall", () => {
    const targets = wallAngles();
    for (const a of targets) {
      expect(snapRotation(a + 3, targets)).toBeCloseTo(((a % 360) + 360) % 360, 6);
      expect(snapRotation(a - 3, targets)).toBeCloseTo(((a % 360) + 360) % 360, 6);
    }
  });

  it("leaves a deliberate angle alone", () => {
    // Snapping everything would make a piece set at 45 degrees impossible.
    const targets = [0, 90, 180, 270];
    expect(snapRotation(45, targets)).toBe(45);
    expect(snapRotation(30, targets)).toBe(30);
  });

  it("wraps around zero", () => {
    // 359 and 1 are two degrees apart, not 358.
    expect(snapRotation(359, [0])).toBe(0);
    expect(snapRotation(2, [0])).toBe(0);
    expect(snapRotation(358, [0], 1)).toBe(358);
  });

  it("normalises whatever it returns", () => {
    for (const a of [-720, -45, 0, 45, 400, 1000]) {
      const r = snapRotation(a, wallAngles());
      expect(r).toBeGreaterThanOrEqual(0);
      expect(r).toBeLessThan(360);
    }
  });

  it("offers a snap for every wall of the building", () => {
    // Three frames, four quadrants each: any wall can be lined up with.
    const model = loadModel();
    expect(model.frames.length).toBeGreaterThan(1);
    expect(new Set(wallAngles().map((a) => a.toFixed(2))).size).toBeGreaterThanOrEqual(
      model.frames.length * 4 - 2,
    );
  });
});
