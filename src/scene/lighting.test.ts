import { describe, expect, it } from "vitest";
import { sunVector } from "./Lighting";

/**
 * The compass-to-scene mapping, which was mirrored north to south.
 *
 * `Lighting.tsx` documented "180 is due south" and placed azimuth 180 in the
 * NORTH, because the Z term carried the wrong sign. The east-west axis was
 * correct, so the sun still rose and set on the right sides and only the
 * seasonal half of its motion was inverted — invisible until you ask it a
 * seasonal question, which is exactly what a solar study is.
 *
 * North is -Z in this scene; see `geometry/coords.ts`.
 */
describe("sunVector", () => {
  const D = 100;

  it("puts a southern sun in -north, which is +Z", () => {
    const [x, , z] = sunVector(180, 45, D);
    expect(x).toBeCloseTo(0, 6);
    expect(z).toBeGreaterThan(0);
  });

  it("puts a northern sun at -Z", () => {
    const [x, , z] = sunVector(0, 45, D);
    expect(x).toBeCloseTo(0, 6);
    expect(z).toBeLessThan(0);
  });

  it("puts the morning sun east, at +X", () => {
    const [x, , z] = sunVector(90, 30, D);
    expect(x).toBeGreaterThan(0);
    expect(z).toBeCloseTo(0, 6);
  });

  it("puts the evening sun west, at -X", () => {
    const [x, , z] = sunVector(270, 30, D);
    expect(x).toBeLessThan(0);
    expect(z).toBeCloseTo(0, 6);
  });

  it("agrees with the compass in every quadrant", () => {
    // south-east: east and south, so +X and +Z.
    const se = sunVector(135, 40, D);
    expect(se[0]).toBeGreaterThan(0);
    expect(se[2]).toBeGreaterThan(0);
    // north-west: west and north, so -X and -Z.
    const nw = sunVector(315, 40, D);
    expect(nw[0]).toBeLessThan(0);
    expect(nw[2]).toBeLessThan(0);
  });

  it("raises the sun with elevation and keeps the distance", () => {
    const low = sunVector(180, 5, D);
    const high = sunVector(180, 80, D);
    expect(high[1]).toBeGreaterThan(low[1]);
    for (const v of [low, high]) {
      expect(Math.hypot(v[0], v[1], v[2])).toBeCloseTo(D, 6);
    }
  });

  it("reproduces the old default's light at the corrected bearing", () => {
    /*
     * The pre-fix default was azimuth 35, which under the broken sign rendered
     * as a SOUTH-EAST sun. Corrected, that is bearing 145 — and 145 is what
     * `App.tsx` used to note "put the sun behind it", because 145 rendered as
     * north-east. So the two are each other's mirror, which is the signature
     * of exactly this bug and nothing else.
     */
    const corrected = sunVector(145, 46, D);
    expect(corrected[0]).toBeGreaterThan(0); // east
    expect(corrected[2]).toBeGreaterThan(0); // south
  });
});
