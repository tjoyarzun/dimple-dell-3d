/**
 * The parts of the backdrop that can be wrong invisibly.
 *
 * Nothing here renders — there is no canvas in node — so what is tested is the
 * shape functions, and specifically the two things whose failure would not look
 * like a bug in the code: a crease down the seam where the panorama wraps, and
 * the mountains being in the wrong compass direction.
 */
import { describe, it, expect } from "vitest";
import { noise, fbm, massifEnvelope } from "./backdrop";

describe("noise wraps", () => {
  it("meets itself at the seam", () => {
    /*
     * The seam is due WEST, since u = 0.5 is east. A discontinuity there would
     * draw a vertical crease from the horizon to the zenith through every ridge
     * — which reads as a rendering artifact, not as a drawing mistake.
     */
    const n = noise(13, 61);
    expect(n(0)).toBeCloseTo(n(1), 10);
    // ...and approaches it continuously from both sides, not just at the point.
    expect(n(0.999)).toBeCloseTo(n(0), 2);
    expect(n(0.001)).toBeCloseTo(n(0), 2);
  });

  it("stays inside 0..1", () => {
    const n = noise(23, 71);
    for (let i = 0; i < 500; i++) {
      const v = n(i / 500);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
  });

  it("is deterministic, so the backdrop is the same every reload", () => {
    const a = noise(17, 97);
    const b = noise(17, 97);
    for (let i = 0; i < 50; i++) expect(a(i / 50)).toBe(b(i / 50));
  });

  it("has no kinks a linear interpolation would leave", () => {
    // Cosine interpolation: the slope goes to zero at each control point. A
    // mountain built from linear segments reads as a sawtooth.
    const n = noise(8, 11);
    const at = 1 / 8; // exactly a control point
    const before = (n(at) - n(at - 0.001)) / 0.001;
    const after = (n(at + 0.001) - n(at)) / 0.001;
    expect(Math.abs(before)).toBeLessThan(0.5);
    expect(Math.abs(after)).toBeLessThan(0.5);
  });
});

describe("fbm", () => {
  it("wraps, like the octaves it is made of", () => {
    const f = fbm([
      { steps: 7, weight: 1, seed: 61 },
      { steps: 41, weight: 0.34, seed: 71 },
    ]);
    expect(f(0)).toBeCloseTo(f(1), 10);
  });

  it("adds detail without leaving the range", () => {
    const f = fbm([
      { steps: 7, weight: 1, seed: 61 },
      { steps: 17, weight: 0.6, seed: 67 },
      { steps: 190, weight: 0.07, seed: 79 },
    ]);
    const vals = Array.from({ length: 800 }, (_, i) => f(i / 800));
    expect(Math.min(...vals)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...vals)).toBeLessThanOrEqual(1);
    // Detail, not a straight line: the high octaves have to actually show.
    const steps = vals.slice(1).map((v, i) => Math.abs(v - vals[i]!));
    expect(Math.max(...steps)).toBeGreaterThan(0.002);
  });
});

describe("massifEnvelope", () => {
  it("puts the range due EAST, where it is", () => {
    /*
     * Three samples an equirectangular background with
     * u = atan2(z, x) / 2π + 0.5, so u = 0.5 is +X — and +X is east in this
     * model's world space, because planToWorldXZ maps plan north to -Z. The
     * Wasatch front is east of Dimple Dell.
     */
    expect(massifEnvelope(0.5)).toBeCloseTo(1, 6);
    // Due west, across the valley, there is nothing. (Not exactly zero:
    // cos(pi/2) leaves 1.2e-9 behind, which is 8 microns of mountain.)
    expect(massifEnvelope(0)).toBeCloseTo(0, 6);
    expect(massifEnvelope(1)).toBeCloseTo(0, 6);
  });

  it("shoulders away north and falls off steeply south", () => {
    // From this lot the range rises abruptly to the east-southeast and its
    // ridges run away north, which is what the photograph shows. A symmetric
    // range would read as scenery rather than as this place.
    const north = massifEnvelope(0.5 + 0.2);
    const south = massifEnvelope(0.5 - 0.2);
    expect(north).toBeGreaterThan(0.4);
    expect(south).toBeCloseTo(0, 6);
  });

  it("has a plateau rather than a peak", () => {
    // Raised to 1.6 this was a bell, and the render was a smooth dome. Near
    // the middle the envelope should barely change.
    expect(massifEnvelope(0.5) - massifEnvelope(0.53)).toBeLessThan(0.05);
  });

  it("is continuous across the seam", () => {
    expect(massifEnvelope(0.001)).toBeCloseTo(massifEnvelope(0.999), 6);
  });
});
