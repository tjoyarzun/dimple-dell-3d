/**
 * The finish set. Textures are drawn to a canvas, which is not available under
 * the node test environment, so these check the DATA — the part that is easy to
 * get wrong when adding twenty entries by hand.
 */
import { describe, it, expect } from "vitest";
import { FINISHES, FINISH_BY_ID, FINISH_FAMILIES } from "./textures";

describe("exterior finishes", () => {
  it("has unique ids", () => {
    expect(new Set(FINISHES.map((f) => f.id)).size).toBe(FINISHES.length);
  });

  it("has unique labels within each family", () => {
    // Two "Charcoal" entries under Painted timber would be indistinguishable
    // in the picker even though their ids differ.
    for (const family of FINISH_FAMILIES) {
      const labels = FINISHES.filter((f) => f.family === family).map((f) => f.label);
      expect(new Set(labels).size, family).toBe(labels.length);
    }
  });

  it("indexes every finish", () => {
    expect(FINISH_BY_ID.size).toBe(FINISHES.length);
    for (const f of FINISHES) expect(FINISH_BY_ID.get(f.id)).toBe(f);
  });

  it("gives every finish a tile size a wall can actually show", () => {
    for (const f of FINISHES) {
      expect(f.tileFt[0], `${f.id} tile width`).toBeGreaterThan(0.1);
      expect(f.tileFt[1], `${f.id} tile height`).toBeGreaterThan(0.05);
      // A tile larger than the building would never repeat, which defeats the
      // point of specifying it in feet.
      expect(f.tileFt[0], `${f.id} tile width`).toBeLessThan(40);
      expect(f.tileFt[1], `${f.id} tile height`).toBeLessThan(40);
    }
  });

  it("keeps roughness and metalness physical", () => {
    for (const f of FINISHES) {
      expect(f.roughness, f.id).toBeGreaterThanOrEqual(0);
      expect(f.roughness, f.id).toBeLessThanOrEqual(1);
      expect(f.metalness, f.id).toBeGreaterThanOrEqual(0);
      expect(f.metalness, f.id).toBeLessThanOrEqual(1);
      // Only metal should read as metal; a metallic render looks like foil.
      if (f.metalness > 0.3) expect(f.family, f.id).toBe("Metal");
    }
  });

  it("gives every finish a valid hex swatch", () => {
    for (const f of FINISHES) expect(f.swatch, f.id).toMatch(/^#[0-9a-f]{6}$/i);
  });

  it("offers a broad enough range to choose between", () => {
    expect(FINISHES.length).toBeGreaterThanOrEqual(20);
    expect(FINISH_FAMILIES.length).toBeGreaterThanOrEqual(6);
    // And the range is genuinely light-to-dark, not twenty shades of grey:
    // measure the spread of swatch luminance.
    const lum = FINISHES.map((f) => {
      const n = parseInt(f.swatch.slice(1), 16);
      return (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
    });
    expect(Math.min(...lum)).toBeLessThan(0.25);
    expect(Math.max(...lum)).toBeGreaterThan(0.85);
  });
});
