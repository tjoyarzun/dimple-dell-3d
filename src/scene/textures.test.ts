/**
 * The relief maths, which is what makes a finish answer the light.
 *
 * A colour map alone cannot: lap siding gets its character from the shadow each
 * course casts on the one below, and that shadow has to come from the sun, not
 * from a painted line that stays put when the sun moves. These are the three
 * pure steps — luminance to height, height to normals, height to roughness —
 * tested without a canvas, which is also why they are separate functions.
 */
import { describe, it, expect } from "vitest";
import {
  heightFromLuminance,
  normalFromHeight,
  roughnessFromHeight,
  FINISHES,
  FINISH_BY_ID,
  FINISH_FAMILIES,
} from "./textures";

/** RGBA bytes for a w x h image, from a per-pixel grey value. */
function grey(w: number, h: number, value: (x: number, y: number) => number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const v = value(x, y);
      out[i] = v;
      out[i + 1] = v;
      out[i + 2] = v;
      out[i + 3] = 255;
    }
  }
  return out;
}

const decode = (b: number): number => (b / 255) * 2 - 1;

describe("heightFromLuminance", () => {
  it("weights the channels for perceived lightness", () => {
    // Rec. 709: a saturated green reads far lighter than a blue of the same
    // byte value, so a green joint line and a blue one are not the same depth.
    const px = new Uint8ClampedArray([0, 255, 0, 255, 0, 0, 255, 255]);
    const h = heightFromLuminance(px);
    expect(h[0]).toBeCloseTo(0.7152, 3);
    expect(h[1]).toBeCloseTo(0.0722, 3);
  });
});

describe("normalFromHeight", () => {
  it("returns a flat normal for a flat surface", () => {
    const h = heightFromLuminance(grey(8, 8, () => 128));
    const n = normalFromHeight(h, 8, 8, 3.5);
    for (let i = 0; i < n.length; i += 4) {
      // 2 decimal places, not 3: a flat normal encodes to 127.5 and a byte
      // cannot hold the half, so it lands one step off centre.
      expect(decode(n[i]!)).toBeCloseTo(0, 2);
      expect(decode(n[i + 1]!)).toBeCloseTo(0, 2);
      expect(n[i + 2]!).toBeGreaterThan(250); // pointing straight out
    }
  });

  it("tilts away from a ridge, and the two sides tilt opposite ways", () => {
    /*
     * A bright column at x = 4 is a ridge. Just left of it the surface climbs
     * to the right, so its normal leans LEFT — the standard convention,
     * normal = normalize(-dH/dx, -dH/dy, 1). Getting this backwards inverts
     * every shadow, which reads as the siding being embossed the wrong way.
     */
    const h = heightFromLuminance(grey(16, 4, (x) => (x === 4 ? 255 : 0)));
    const n = normalFromHeight(h, 16, 4, 3.5);
    const xAt = (x: number, y = 1): number => decode(n[(y * 16 + x) * 4]!);
    expect(xAt(3), "left of the ridge leans left").toBeLessThan(-0.2);
    expect(xAt(5), "right of the ridge leans right").toBeGreaterThan(0.2);
  });

  it("wraps at the tile edge instead of creasing", () => {
    /*
     * These tiles repeat every few feet, so clamping at the edge would draw a
     * crease down every tile boundary — dozens across one wall. A ridge at
     * x = 0 must be seen from the far column too.
     */
    const h = heightFromLuminance(grey(16, 4, (x) => (x === 0 ? 255 : 0)));
    const n = normalFromHeight(h, 16, 4, 3.5);
    const xAt = (x: number): number => decode(n[(1 * 16 + x) * 4]!);
    // x = 15 is LEFT of the ridge once the tile wraps, so it leans left, the
    // same as x = 3 does beside a ridge at x = 4.
    expect(xAt(15), "the last column sees the ridge at x=0").toBeLessThan(-0.2);
    expect(xAt(1)).toBeGreaterThan(0.2);
  });

  it("is symmetric in Y as well as X", () => {
    const h = heightFromLuminance(grey(4, 16, (_x, y) => (y === 8 ? 255 : 0)));
    const n = normalFromHeight(h, 4, 16, 3.5);
    const yAt = (y: number): number => decode(n[(y * 4 + 1) * 4 + 1]!);
    expect(Math.sign(yAt(7))).not.toBe(Math.sign(yAt(9)));
  });
});

describe("roughnessFromHeight", () => {
  it("makes recesses rougher than faces", () => {
    const h = heightFromLuminance(grey(4, 1, (x) => (x < 2 ? 0 : 255)));
    const r = roughnessFromHeight(h, 0.5, 0.2);
    expect(r[0]! / 255).toBeCloseTo(0.7, 2); // recessed
    expect(r[2 * 4]! / 255).toBeCloseTo(0.5, 2); // the face
  });

  it("reads relative recess, not absolute darkness", () => {
    /*
     * The height field usually comes from the albedo, so an absolute reading
     * would make soft black paint uniformly rougher than off-white. Dark is not
     * rough. Two tiles with the same PATTERN at different lightness must give
     * the same roughness map.
     */
    const dark = roughnessFromHeight(
      heightFromLuminance(grey(4, 1, (x) => (x < 2 ? 10 : 40))),
      0.5,
      0.2,
    );
    const light = roughnessFromHeight(
      heightFromLuminance(grey(4, 1, (x) => (x < 2 ? 200 : 230))),
      0.5,
      0.2,
    );
    expect([...dark]).toEqual([...light]);
  });

  it("leaves an untextured surface at its base roughness", () => {
    // Stucco is almost uniform; rescaling its noise to 0..1 would invent a
    // pattern that is not there.
    const flat = roughnessFromHeight(heightFromLuminance(grey(8, 8, () => 128)), 0.95, 0.2);
    for (let i = 0; i < flat.length; i += 4) expect(flat[i]! / 255).toBeCloseTo(0.95, 2);
  });
});

describe("the finish library", () => {
  it("gives every finish a real tile size, so the pattern lands at true scale", () => {
    for (const f of FINISHES) {
      expect(f.tileFt[0], f.id).toBeGreaterThan(0);
      expect(f.tileFt[1], f.id).toBeGreaterThan(0);
      // A tile bigger than a storey cannot repeat believably on a wall.
      expect(Math.max(...f.tileFt), f.id).toBeLessThanOrEqual(16);
    }
  });

  it("keeps relief within range where it is stated", () => {
    for (const f of FINISHES) {
      if (f.relief === undefined) continue;
      expect(f.relief, f.id).toBeGreaterThan(0);
      expect(f.relief, f.id).toBeLessThanOrEqual(1);
    }
  });

  it("draws a separate height field wherever colour and depth disagree", () => {
    // Stone and brick vary in tone at a constant plane, so luminance would
    // dent every dark unit; the metal roof's sheen gradient is not depth
    // either. Those three state their own relief.
    const withBump = FINISHES.filter((f) => f.bump).map((f) => f.id);
    expect(withBump).toContain("stone-veneer");
    expect(withBump).toContain("brick");
    expect(withBump).toContain("metal-standing-seam");
  });
});

describe("the finish library", () => {
  it("has no duplicate ids", () => {
    // 48 entries built by six factories: a copy-pasted seed is harmless, a
    // copy-pasted id silently shadows another finish in FINISH_BY_ID.
    const seen = new Map<string, number>();
    for (const f of FINISHES) seen.set(f.id, (seen.get(f.id) ?? 0) + 1);
    expect([...seen].filter(([, n]) => n > 1).map(([id]) => id)).toEqual([]);
    expect(FINISH_BY_ID.size).toBe(FINISHES.length);
  });

  it("gives every finish a swatch that is a real colour", () => {
    for (const f of FINISHES) {
      expect(f.swatch, f.id).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });

  it("keeps roughness and metalness physical", () => {
    for (const f of FINISHES) {
      expect(f.roughness, f.id).toBeGreaterThanOrEqual(0);
      expect(f.roughness, f.id).toBeLessThanOrEqual(1);
      expect(f.metalness, f.id).toBeGreaterThanOrEqual(0);
      expect(f.metalness, f.id).toBeLessThanOrEqual(1);
    }
  });

  it("offers a usable spread of families", () => {
    // The palette groups by family; one family with everything in it is a
    // grid of 48 swatches, which is what the grouping exists to avoid.
    for (const family of FINISH_FAMILIES) {
      const n = FINISHES.filter((f) => f.family === family).length;
      expect(n, `${family} is empty`).toBeGreaterThan(0);
      expect(n, `${family} has ${n} finishes, too many to scan`).toBeLessThanOrEqual(16);
    }
    expect(FINISH_FAMILIES.length).toBeGreaterThanOrEqual(8);
  });
});
