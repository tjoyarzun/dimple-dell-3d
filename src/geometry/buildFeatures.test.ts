/**
 * Paving seams and the foundation.
 *
 * Both exist because of things that were plain on screen and invisible in the
 * code: a score joint arriving as a hole in the driveway, and the house
 * standing on stilts once footings went under walls that begin at their own
 * floor.
 */
import { describe, it, expect } from "vitest";
import {
  buildFeatures,
  closeSeams,
  enclosedHoles,
  withoutStairs,
  PAD_BELOW_FLOOR_FT,
} from "./buildFeatures";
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

describe("enclosedHoles", () => {
  it("finds a hole ringed by hard surface", () => {
    // A 9x9 court with a 3x3 bite missing out of the middle, which is what the
    // driveway and the terrace decking beside it left between them.
    const ring: [number, number, number, number][] = [
      [0, 0, 9, 3],
      [0, 6, 9, 3],
      [0, 3, 3, 3],
      [6, 3, 3, 3],
    ];
    const holes = enclosedHoles(ring);
    expect(area(holes)).toBeCloseTo(9, 1);
    expect(covers(holes, 4.5, 4.5), "the middle was not filled").toBe(true);
  });

  it("returns nothing for a solid surface", () => {
    expect(enclosedHoles([[0, 0, 10, 10]])).toEqual([]);
  });

  it("leaves a notch open to the edge alone", () => {
    /*
     * The safety property. A hole with hard surface all the way round cannot
     * be somewhere paving should not go — a notch open to the outside can, and
     * filling one would push the outline out into mid air.
     */
    const notched: [number, number, number, number][] = [
      [0, 0, 9, 3],
      [0, 3, 3, 6],
      [6, 3, 3, 6],
    ];
    const holes = enclosedHoles(notched);
    expect(covers(holes, 4.5, 7), "a notch open to the edge was filled").toBe(false);
  });

  it("is safe on nothing", () => {
    expect(enclosedHoles([])).toEqual([]);
  });
});

describe("withoutStairs", () => {
  const model = loadModel();

  it("opens the deck where a stair descends through it", () => {
    /*
     * The rear deck was laid straight over the north stair, so its treads came
     * out from underneath a surface you could apparently walk across, with the
     * handrails hanging in space below.
     */
    for (const level of model.levels) {
      const deck = closeSeams(level.deck);
      const cut = withoutStairs(deck, model, level.elevation);
      const descends = model.stairs.some(
        (r) =>
          r.level === level.id &&
          r.treads.some(
            (_, i) => level.elevation + r.baseOffsetFt + (i + 1) * r.riseFt <= level.elevation - 0.1,
          ),
      );
      if (descends) expect(area(cut), `${level.id} deck was not opened`).toBeLessThan(area(deck));
      else expect(area(cut)).toBeCloseTo(area(deck), 1);
    }
  });

  it("leaves the landings of stairs that go UP alone", () => {
    /*
     * Four stairs touch the lower level and three of them go up from it. An
     * earlier cut took every footprint and removed 153 SF — a quarter of that
     * deck — because their landings and bottom steps ARE deck. That traded a
     * deck over a stair for a stair with no deck to arrive at.
     */
    const l1 = model.levels.find((l) => l.id === "L1")!;
    const opening = area(closeSeams(l1.deck)) - area(withoutStairs(closeSeams(l1.deck), model, l1.elevation));
    expect(opening).toBeGreaterThan(5);
    expect(opening, "more than one stair is being cut out").toBeLessThan(80);
  });
});

describe("floors are opened for the stairs beneath them", () => {
  const model = loadModel();

  it("cuts a floor for a stair recorded on a DIFFERENT level", () => {
    /*
     * The generalisation that makes floors work at all.
     *
     * The main stair is recorded on L1 — it climbs from there — but the floor
     * it needs a hole in is L2's. Selecting stairs by `run.level === levelId`,
     * which is what the deck version did, would never find it. What matters is
     * only whether a tread passes BELOW the surface in question.
     */
    const l2 = model.levels.find((l) => l.id === "L2")!;
    const open = withoutStairs(l2.slab, model, l2.elevation);
    const opening = area(l2.slab) - area(open);
    expect(opening, "the upper floor was not opened for the stairwell").toBeGreaterThan(20);
    // And not so much that it has eaten the floor.
    expect(opening).toBeLessThan(150);

    const onL1 = model.stairs.filter((r) => r.level === "L1");
    expect(onL1.length, "the main stair is not recorded on L1 any more").toBeGreaterThan(0);
  });

  it("includes the landing, not just the treads", () => {
    /*
     * The main stair turns on a landing. Cutting only tread footprints left a
     * tongue of floor across the middle of the opening, right where you step
     * off one flight onto the next.
     */
    const l2 = model.levels.find((l) => l.id === "L2")!;
    const open = withoutStairs(l2.slab, model, l2.elevation);

    // The landing between the main stair's two flights, from the model's own
    // tread lines: the midpoint between the lower flight's last tread and the
    // upper flight's first.
    const flights = model.stairs
      .filter((r) => r.stairId === "S1" && r.level === "L1")
      .sort((a, b) => a.baseOffsetFt - b.baseOffsetFt);
    expect(flights.length).toBe(2);
    const last = flights[0]!.treads[flights[0]!.treads.length - 1]!;
    const first = flights[1]!.treads[0]!;
    const cx = (last[0] + last[2] + first[0] + first[2]) / 4;
    const cy = (last[1] + last[3] + first[1] + first[3]) / 4;

    expect(covers(l2.slab, cx, cy), "the landing was not under the floor to begin with").toBe(true);
    expect(covers(open, cx, cy), "floor still covers the landing").toBe(false);
  });

  it("leaves the lowest floor alone", () => {
    // Nothing descends through the walk-out slab: the north stair is out on
    // the deck, not over it. A change here means the gate has drifted.
    const l1 = model.levels.find((l) => l.id === "L1")!;
    expect(area(withoutStairs(l1.slab, model, l1.elevation))).toBeCloseTo(area(l1.slab), 1);
  });
});
