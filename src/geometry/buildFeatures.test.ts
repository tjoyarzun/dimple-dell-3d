/**
 * Paving seams and the foundation.
 *
 * Both exist because of things that were plain on screen and invisible in the
 * code: a score joint arriving as a hole in the driveway, and the house
 * standing on stilts once footings went under walls that begin at their own
 * floor.
 */
import { describe, it, expect } from "vitest";
import { buildFeatures, closeSeams, PAD_BELOW_FLOOR_FT } from "./buildFeatures";
import { planOffset } from "./coords";
import { loadModel } from "../model/loadModel";

const area = (rects: readonly (readonly [number, number, number, number])[]): number =>
  rects.reduce((s, r) => s + r[2] * r[3], 0);

const covers = (
  rects: readonly (readonly [number, number, number, number])[],
  x: number,
  y: number,
): boolean => rects.some((r) => x >= r[0] && x <= r[0] + r[2] && y >= r[1] && y <= r[1] + r[3]);

describe("closeSeams", () => {
  it("bridges a score joint between two slabs", () => {
    // Two 5 ft squares with a 6" seam, as the flood fill leaves them wherever
    // A002 draws a joint across the paving.
    const left: [number, number, number, number] = [0, 0, 5, 5];
    const right: [number, number, number, number] = [5.5, 0, 5, 5];
    const closed = closeSeams([left, right]);
    expect(covers(closed, 5.25, 2.5), "the seam is still open").toBe(true);
    expect(area(closed)).toBeGreaterThan(area([left, right]) + 2);
  });

  it("leaves a real gap between two slabs alone", () => {
    // 4 ft apart is a gap, not a joint. Bridging it would invent paving, which
    // is the failure this has to be trusted not to commit.
    const closed = closeSeams([
      [0, 0, 5, 5],
      [9, 0, 5, 5],
    ]);
    expect(covers(closed, 7, 2.5), "a 4 ft gap was bridged").toBe(false);
  });

  it("does not run away with the outline", () => {
    const closed = closeSeams([[0, 0, 10, 10]]);
    expect(area(closed)).toBeGreaterThan(99);
    expect(area(closed)).toBeLessThan(102);
  });

  it("is safe on nothing", () => {
    expect(closeSeams([])).toEqual([]);
  });
});

describe("the foundation", () => {
  const model = loadModel();
  const off = planOffset(model);
  const built = buildFeatures(model);
  const lowest = model.levels.reduce((a, b) => (a.elevation <= b.elevation ? a : b));

  it("puts concrete under the lowest level", () => {
    expect(built.footings, "no footings were built").not.toBeNull();
    expect(built.footingLevel).toBe(lowest.id);
  });

  it("reaches from the floor down to the ground pad, with no gap", () => {
    /*
     * The check that matters.
     *
     * The walls are built from their own floor UPWARD, so a pad on its own
     * left 1.8 ft of daylight between the underside of the slab and the top of
     * the footing — the house stood on stilts. Top of the concrete at the
     * floor, bottom of it at the pad, and nothing in between.
     */
    const geo = built.footings!;
    geo.computeBoundingBox();
    const box = geo.boundingBox!;
    const floorY = lowest.elevation + off.y;
    expect(box.max.y, "the concrete stops short of the floor").toBeCloseTo(floorY, 2);
    expect(box.min.y, "the footing does not reach the pad").toBeCloseTo(
      floorY - PAD_BELOW_FLOOR_FT,
      2,
    );
  });

  it("stands the house on the drawing's own dimensions", () => {
    // A301 STATES T.O. FOOTING at 2.29 ft below the first floor; the 10" pad
    // is measured off the same section. Neither is invented, which is the
    // whole reason this number is allowed to set the ground level.
    expect(PAD_BELOW_FLOOR_FT).toBeCloseTo(2.29 + 0.83, 3);
  });
});
