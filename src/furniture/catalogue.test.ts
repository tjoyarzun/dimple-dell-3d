/**
 * The catalogue's whole value is that the sizes are real. A wrong number here
 * produces a confident, plausible answer to "does a king bed fit" — the worst
 * kind of wrong for a tool you make decisions with.
 */
import { describe, it, expect } from "vitest";
import { CATALOGUE, CATALOGUE_BY_KIND } from "./catalogue";
import { cornersOf } from "./FurnitureLayer";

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
      // A piece taller than a wall would poke through the ceiling.
      expect(c.heightFt).toBeLessThan(9);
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
