/**
 * The east site stairs and the landing between them, against the sheets.
 *
 * S2 climbs from the back yard to the landing outside D101A; S5 climbs on from
 * that landing to the L2 deck. A301 Section 1 cuts S2 and draws its treads;
 * A201's east elevation draws the landing at -4.278 ft from the retaining wall
 * to S2's head. The plain reading made S2 two flights up to L2 with a landing
 * the drawing does not have, stopped the D101A landing 4 ft short of it, and
 * stood every retaining wall around them on L2 as a 3 ft stub over nothing.
 */
import { describe, it, expect } from "vitest";
import { loadModel } from "./loadModel";
import { fromWire } from "../state/scheme";
import { nearestTread } from "../geometry/stairHeight";
import { wallTop } from "../geometry/buildWalls";

const model = loadModel();
const L1 = model.levels.find((l) => l.id === "L1")!.elevation;
const L2 = model.levels.find((l) => l.id === "L2")!.elevation;
const s2 = model.stairs.filter((s) => s.stairId === "S2");
const s5 = model.stairs.find((s) => s.stairId === "S5")!;
const pad = model.pads.find((p) => p.id === "PAD-D101A")!;
const padTop = L2 + pad.offsetFt;

/** The stairwell frame the sheets were measured in: inches, s east along the main stair, t north. */
const R = (20.3 * Math.PI) / 180;
const plan = (s: number, t: number): [number, number] => [
  (s * Math.cos(R) + t * Math.sin(R)) / 12 - 531.015,
  (-s * Math.sin(R) + t * Math.cos(R)) / 12 + 280.767,
];
const box = (s0: number, s1: number, t0: number, t1: number): [number, number][] => [
  plan(s0, t0),
  plan(s1, t0),
  plan(s1, t1),
  plan(s0, t1),
];
const inside = (
  p: readonly [number, number],
  poly: readonly (readonly [number, number])[],
): boolean => {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]!;
    const [xj, yj] = poly[j]!;
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
};
const mid = (t: readonly number[]): [number, number] => [(t[0]! + t[2]!) / 2, (t[1]! + t[3]!) / 2];

describe("S2, as A301 Section 1 cuts it", () => {
  it("is one flight of 15 risers from grade to the D101A landing", () => {
    expect(s2).toHaveLength(1);
    const f = s2[0]!;
    expect(f.treads).toHaveLength(14);
    expect(L1 + f.baseOffsetFt, "grade at its foot, 6 in below L1").toBeCloseTo(-11.5, 4);
    expect(f.riseFt * 12).toBeCloseTo(5.77, 2);
    expect(L1 + f.baseOffsetFt + 15 * f.riseFt, "arrives on the landing").toBeCloseTo(padTop, 3);
  });

  it("puts the tread Section 1 cuts where Section 1 draws it", () => {
    // The cut runs across S2 at t = 11.71 ft and draws that tread's top at -5.725.
    const hit = nearestTread(model, plan(97.6, 140.5), 1, "S2");
    expect(hit, "no S2 tread under Section 1's cut").not.toBeNull();
    expect(Math.abs(hit!.topFt - -5.725) * 12, "inches off Section 1").toBeLessThan(0.25);
  });
});

describe("the D101A landing", () => {
  it("runs from S5's foot to S2's head, one surface at the door's sill", () => {
    const f = s2[0]!;
    const [a, b] = [mid(f.treads.at(-2)!), mid(f.treads.at(-1)!)];
    // Half a going past S2's top tread is past its last riser: the landing.
    const past: [number, number] = [b[0] + (b[0] - a[0]), b[1] + (b[1] - a[1])];
    expect(inside(past, pad.outline), "S2's head lands on nothing").toBe(true);
    const [c, d] = [mid(s5.treads[0]!), mid(s5.treads[1]!)];
    const before: [number, number] = [c[0] - (d[0] - c[0]), c[1] - (d[1] - c[1])];
    expect(inside(before, pad.outline), "S5's foot starts from nothing").toBe(true);
    expect(L2 + s5.baseOffsetFt).toBeCloseTo(padTop, 4);
  });
});

describe("the walls beside them", () => {
  /** A wall's top, absolute, at each end. */
  const ends = (id: string): [number, number] => {
    const w = model.walls.find((x) => x.id === id);
    expect(w, `${id} is gone`).toBeTruthy();
    expect(w!.level, `${id} stands on L1, under the stair it retains`).toBe("L1");
    const { profile } = wallTop(model, w!);
    expect(profile, `${id} follows nothing`).not.toBeNull();
    return [L1 + profile![0]![1], L1 + profile!.at(-1)![1]];
  };

  it("stands 3 ft above the landing along it", () => {
    for (const h of ends("W-L1-517x282-070")) expect(h).toBeCloseTo(padTop + 3, 2);
  });

  it("rakes with S2, from 3 ft above its foot toward 3 ft above its head", () => {
    const [lo, hi] = ends("W-L1-516x292-070").sort((p, q) => p - q) as [number, number];
    expect(lo).toBeCloseTo(-11 + 3, 2);
    // Held at the top tread's height past the last riser, 6 in under the landing.
    expect(hi).toBeGreaterThan(padTop + 2.4);
    expect(hi).toBeLessThanOrEqual(padTop + 3.01);
  });

  it("rakes with S5, up to 3 ft above the L2 deck it climbs to", () => {
    const [lo, hi] = ends("W-L1-514x277-160").sort((p, q) => p - q) as [number, number];
    expect(lo).toBeLessThan(padTop + 3.6);
    expect(hi).toBeGreaterThan(L2 + 2.4);
    expect(hi).toBeLessThanOrEqual(L2 + 3.01);
  });

  it("keeps the finishes saved on them before they moved", () => {
    const old = [
      "W-L2-517x282-070",
      "W-L2-518x274-160",
      "W-L2-514x277-160",
      "W-L2-517x286-160",
      "W-L2-517x289-070",
      "W-L1-514x297-070",
      "W-L2-521x291-070",
      "W-L1-518x298-070",
    ];
    const report = { exact: 0, remapped: 0, dropped: 0 };
    const s = fromWire({ fi: { "panel-fibre-cement": old } }, model, report);
    expect(report.dropped).toBe(0);
    expect(Object.keys(s.finishOf).sort()).toEqual([
      "W-L1-514x277-160",
      "W-L1-516x292-070",
      "W-L1-517x282-070",
      "W-L1-517x286-160",
      "W-L1-518x274-160",
      "W-L1-519x294-070",
    ]);
  });
});

describe("the deck around them", () => {
  /** Every 3 in deck cell of a level whose centre falls inside `poly`. */
  const cellsIn = (level: string, poly: [number, number][]): number => {
    let n = 0;
    for (const [x, y, w, h] of model.levels.find((l) => l.id === level)!.deck) {
      for (let i = 0; i < Math.round(w / 0.25); i++) {
        for (let j = 0; j < Math.round(h / 0.25); j++) {
          if (inside([x + i * 0.25 + 0.125, y + j * 0.25 + 0.125], poly)) n++;
        }
      }
    }
    return n;
  };

  it("has none at L2 over S2, S5 or the landing, which are all below it", () => {
    expect(cellsIn("L2", box(79.6, 115.6, 116, 270)), "over S2").toBe(0);
    expect(cellsIn("L2", pad.outline), "over the landing").toBe(0);
    expect(cellsIn("L2", box(151.6, 228.6, -17, 21)), "over S5").toBe(0);
  });

  it("has none at L1 through S2, whose foot is 6 in below L1", () => {
    expect(cellsIn("L1", box(79.6, 115.6, 116, 270))).toBe(0);
  });
});
