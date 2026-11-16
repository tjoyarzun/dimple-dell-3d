/**
 * The catalogue's whole value is that the sizes are real. A wrong number here
 * produces a confident, plausible answer to "does a king bed fit" — the worst
 * kind of wrong for a tool you make decisions with.
 */
import { describe, it, expect } from "vitest";
import { CATALOGUE, CATALOGUE_BY_KIND } from "./catalogue";
import { cornersOf } from "./edit";

describe("furniture catalogue", () => {
  it("has unique kinds", () => {
    expect(new Set(CATALOGUE.map((c) => c.kind)).size).toBe(CATALOGUE.length);
  });

  it("matches US standard mattress sizes", () => {
    const inches = (kind: string): [number, number] => {
      const c = CATALOGUE_BY_KIND.get(kind)!;
      return [Math.round(c.size[0] * 12), Math.round(c.size[1] * 12)];
    };
    expect(inches("bed-king")).toEqual([76, 80]);
    expect(inches("bed-cal-king")).toEqual([72, 84]);
    expect(inches("bed-queen")).toEqual([60, 80]);
    expect(inches("bed-full")).toEqual([54, 75]);
    expect(inches("bed-twin")).toEqual([38, 75]);
  });

  it("gives every piece a positive footprint and height", () => {
    for (const c of CATALOGUE) {
      expect(c.size[0]).toBeGreaterThan(0);
      expect(c.size[1]).toBeGreaterThan(0);
      expect(c.heightFt).toBeGreaterThan(0);
      // A piece taller than a wall would poke through the ceiling. Trees are
      // the exception: they stand outdoors, where there is no ceiling.
      expect(c.heightFt).toBeLessThan(c.category === "Trees & shrubs" ? 30 : 9);
    }
  });
});

describe("cornersOf", () => {
  const piece = {
    id: "x",
    kind: "bed-king",
    level: "L2",
    at: [10, 20] as [number, number],
    size: [6, 4] as [number, number],
    heightFt: 2,
    rotationDeg: 0,
  };

  it("puts the footprint around the centre", () => {
    const c = cornersOf(piece);
    expect(Math.min(...c.map((p) => p[0]))).toBeCloseTo(7);
    expect(Math.max(...c.map((p) => p[0]))).toBeCloseTo(13);
    expect(Math.min(...c.map((p) => p[1]))).toBeCloseTo(18);
    expect(Math.max(...c.map((p) => p[1]))).toBeCloseTo(22);
  });

  it("swaps the extents at 90 degrees", () => {
    const c = cornersOf({ ...piece, rotationDeg: 90 });
    expect(Math.max(...c.map((p) => p[0])) - Math.min(...c.map((p) => p[0]))).toBeCloseTo(4);
    expect(Math.max(...c.map((p) => p[1])) - Math.min(...c.map((p) => p[1]))).toBeCloseTo(6);
  });

  it("keeps the area under any rotation", () => {
    for (const deg of [0, 15, 33, 90, 217, 359]) {
      const c = cornersOf({ ...piece, rotationDeg: deg });
      // Shoelace formula.
      let a = 0;
      for (let i = 0; i < c.length; i++) {
        const j = (i + 1) % c.length;
        a += c[i]![0] * c[j]![1] - c[j]![0] * c[i]![1];
      }
      expect(Math.abs(a / 2)).toBeCloseTo(24, 6);
    }
  });
});

describe("catalogue breadth", () => {
  it("covers enough to lay out a whole house", () => {
    expect(CATALOGUE.length).toBeGreaterThanOrEqual(60);
    expect(new Set(CATALOGUE.map((c) => c.category)).size).toBeGreaterThanOrEqual(7);
  });

  it("has unique labels, so the picker is not ambiguous", () => {
    const labels = CATALOGUE.map((c) => c.label);
    expect(new Set(labels).size).toBe(labels.length);
  });

  it("keeps rugs flat", () => {
    // A rug is for reading a seating zone in plan; given real height it would
    // become a plinth in the 3D view.
    for (const r of CATALOGUE.filter((c) => c.category === "Rugs")) {
      expect(r.heightFt, r.label).toBeLessThan(0.2);
    }
  });

  it("gives every piece a valid hex colour", () => {
    for (const c of CATALOGUE) expect(c.color, c.kind).toMatch(/^#[0-9a-f]{6}$/i);
  });
});

describe("vehicles", () => {
  const by = (kind: string) => CATALOGUE_BY_KIND.get(kind)!;
  /** A piece's footprint is [width, length]; report in inches. */
  const inches = (kind: string): { w: number; l: number; h: number } => {
    const c = by(kind);
    return {
      w: Math.round(c.size[0] * 12 * 10) / 10,
      l: Math.round(c.size[1] * 12 * 10) / 10,
      h: Math.round(c.heightFt * 12 * 10) / 10,
    };
  };

  it("matches published dimensions", () => {
    /*
     * These exist to answer "does my car fit the garage", so a wrong number
     * gives a confident wrong answer — the worst failure mode here.
     */
    expect(inches("car-model-y")).toEqual({ w: 75.6, l: 187, h: 63.9 });
    expect(inches("car-pilot-2008")).toEqual({ w: 77.3, l: 188, h: 70.6 });
    expect(inches("car-4runner-2018")).toEqual({ w: 75.8, l: 190.2, h: 71.5 });
  });

  it("puts length along the piece's own Y, so rotation lines it up with a wall", () => {
    // A car is longer than it is wide. If the footprint were [length, width] it
    // would sit broadside to the garage and the snap would face it wrongly.
    for (const c of CATALOGUE.filter((x) => x.category === "Vehicles")) {
      expect(c.size[1], `${c.label} should be longer than wide`).toBeGreaterThan(c.size[0]);
    }
  });

  it("gives vehicles a car-paint surface rather than the matte default", () => {
    // Keyed by colour alone, a grey appliance would have handed its matte
    // finish to every grey car.
    for (const c of CATALOGUE.filter((x) => x.category === "Vehicles")) {
      expect(c.metalness ?? 0, c.label).toBeGreaterThan(0.3);
      expect(c.roughness ?? 0.8, c.label).toBeLessThan(0.5);
    }
  });

  it("fits two of them side by side in the garage", () => {
    /*
     * The garage's tightest oriented box is 22.9 x 22.8 ft (measured in the
     * wing frame, which is the block it belongs to), and A102 states 490 SF.
     * Two of the widest pair should clear it with room for doors.
     *
     * Widths here are BODY. Mirror-to-mirror is 8-9" wider a side and is the
     * number that really binds when parking two abreast — the Model Y is
     * 83.8" across its mirrors against a 75.6" body.
     */
    const GARAGE_WIDTH_FT = 22.9;
    const pair = by("car-pilot-2008").size[0] + by("car-4runner-2018").size[0];
    expect(pair).toBeLessThan(GARAGE_WIDTH_FT);
    // And with mirrors out, allowing 9" a side on each car.
    expect(pair + 4 * (9 / 12)).toBeLessThan(GARAGE_WIDTH_FT);
  });

  it("keeps every vehicle under the garage ceiling", () => {
    // The garage is on L2, whose flat ceiling A402 states as 11'-0".
    for (const c of CATALOGUE.filter((x) => x.category === "Vehicles")) {
      expect(c.heightFt, c.label).toBeLessThan(11);
    }
  });
});
