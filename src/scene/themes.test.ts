/**
 * That a theme paints the whole exterior, with finishes that exist.
 *
 * A theme naming a finish id that has been renamed would leave a hole in the
 * facade and nothing would say so — the wall would simply fall back to its
 * group material and look like a wall nobody had got to yet.
 */
import { describe, it, expect } from "vitest";
import type * as THREE from "three";
import { defaultScheme } from "../state/scheme";
import {
  THEMES,
  shippedScheme,
  UNPAINTED,
  isFixedScheme,
  themeFinishes,
  wallRoles,
} from "./themes";
import { materials } from "./Materials";
import { FINISH_BY_ID, ROOF_FINISH_IDS} from "./textures";
import { paintableWalls } from "../geometry/buildWalls";
import { loadModel } from "../model/loadModel";

const model = loadModel();

describe("themes", () => {
  it("names only finishes the library actually has", () => {
    const missing: string[] = [];
    for (const t of THEMES) {
      for (const [role, id] of [
        ["site", t.site],
        ["plinth", t.plinth],
        ["base", t.base],
        ["garage", t.garage],
        ["accent", t.accent],
      ] as const) {
        if (!FINISH_BY_ID.has(id)) missing.push(`${t.id}.${role} = ${id}`);
      }
    }
    expect(missing, "themes referencing finishes that do not exist").toEqual([]);
  });

  it("gives every theme five distinct finishes", () => {
    // A theme that repeats a finish across roles paints a flatter building,
    // which is exactly what having roles is meant to avoid.
    for (const t of THEMES) {
      expect(
        new Set([t.site, t.plinth, t.base, t.garage, t.accent]).size,
        `${t.id} repeats a finish`,
      ).toBe(5);
    }
  });

  it("keeps the garage quieter than the accent", () => {
    /*
     * Five materials is the most this house can carry, and it only works if
     * the garage is a relative of the base rather than a fifth loud choice.
     * The accent is the one mass allowed to shout; if the garage competes with
     * it the elevation has two focal points and reads as patchwork.
     */
    const lum = (hex: string): number => {
      const n = parseInt(hex.slice(1), 16);
      return (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
    };
    for (const t of THEMES) {
      const base = lum(FINISH_BY_ID.get(t.base)!.swatch);
      const garage = lum(FINISH_BY_ID.get(t.garage)!.swatch);
      const accent = lum(FINISH_BY_ID.get(t.accent)!.swatch);
      expect(
        Math.abs(base - garage),
        `${t.id}: the garage is as loud against the base as the accent is`,
      ).toBeLessThan(Math.abs(base - accent));
    }
  });

  it("gives the accent real contrast against the base", () => {
    /*
     * Value, not hue.
     *
     * The first cut of "Graphite" was charcoal render, dark ribbed metal and a
     * basalt base — three different materials within three per cent lightness
     * of one another, and the tower vanished into the wall behind it. A facade
     * reads by light and dark before it reads by material.
     */
    const lum = (hex: string): number => {
      const n = parseInt(hex.slice(1), 16);
      return (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
    };
    for (const t of THEMES) {
      const base = lum(FINISH_BY_ID.get(t.base)!.swatch);
      const accent = lum(FINISH_BY_ID.get(t.accent)!.swatch);
      expect(
        Math.abs(base - accent),
        `${t.id}: accent and base are the same value, so the accent disappears`,
      ).toBeGreaterThan(0.18);
    }
  });

  it("paints every paintable wall and nothing else", () => {
    const paintable = paintableWalls(model);
    for (const t of THEMES) {
      const painted = themeFinishes(model, t);
      expect(Object.keys(painted).length, `${t.id} missed walls`).toBe(paintable.size);
      for (const id of Object.keys(painted)) {
        expect(paintable.has(id), `${t.id} painted ${id}, which is not paintable`).toBe(true);
      }
    }
  });

  it("keeps the accent to the tower rather than most of the house", () => {
    const roles = [...wallRoles(model).values()];
    const accent = roles.filter((r) => r === "accent").length;
    /*
     * A handful, not a third of the envelope.
     *
     * The threshold is 8 ft above the storey, read off a real gap in the
     * model: five walls reach 19-22 ft over an 11 ft storey and the next
     * stops at 18.6. At 3 ft it caught nineteen walls and the "accent"
     * became the building.
     */
    expect(accent).toBeGreaterThan(0);
    expect(accent).toBeLessThan(10);
    // And the other two roles are both substantial, or the composition has
    // collapsed into one material.
    expect(roles.filter((r) => r === "base").length).toBeGreaterThan(10);
    expect(roles.filter((r) => r === "plinth").length).toBeGreaterThan(10);
    // The site walls are few but they are the terraces, and they must not be
    // folded back into the building's own base.
    expect(roles.filter((r) => r === "site").length).toBeGreaterThan(5);
    // The garage is a real mass — 42% of the main storey by wall length — and
    // must not collapse back into the base.
    expect(roles.filter((r) => r === "garage").length).toBeGreaterThan(4);
  });
});

describe("every theme's roof", () => {
  it("names a finish that exists, and one meant for a roof", () => {
    /*
     * The same guard the wall roles get. A renamed finish must break the build
     * rather than leave the roof falling back to the default while the palette
     * shows the theme as applied — and it must be ROOFING: five of the six
     * planes fall at 1:12, so a wall finish there would not shed water.
     */
    for (const theme of THEMES) {
      expect(FINISH_BY_ID.has(theme.roof), `${theme.id}: ${theme.roof} is not a finish`).toBe(true);
      expect(ROOF_FINISH_IDS.has(theme.roof), `${theme.id}: ${theme.roof} is not roofing`).toBe(
        true,
      );
    }
  });

  it("keeps the roof out of the wall roles, so a theme cannot paint a wall with it", () => {
    const model = loadModel();
    const painted = new Set(Object.values(themeFinishes(model, THEMES[0]!)));
    for (const id of painted) expect(ROOF_FINISH_IDS.has(id)).toBe(false);
  });
});

/**
 * The unpainted building, as a list entry.
 *
 * It clears rather than paints, so none of the checks above apply to it — and
 * that is exactly why it needs its own. The risk it carries is different: its
 * swatches describe materials it does not own, so they can silently stop
 * describing them.
 */
describe("the default scheme", () => {
  it("shows the colours the unpainted model actually renders", () => {
    // Read from `materials`, never copied — this asserts the reading is right
    // and that the strip still matches after a material is retuned.
    const hex = (m: { color: THREE.Color }): string => `#${m.color.getHexString()}`;
    expect(UNPAINTED.swatches).toEqual([
      hex(materials.foundation),
      hex(materials.foundation),
      hex(materials.exterior),
      hex(materials.exterior),
      hex(materials.exterior),
    ]);
    // One swatch per role, like every theme beside it.
    expect(UNPAINTED.swatches).toHaveLength(5);
  });

  it("names no finish, because the default is the absence of one", () => {
    // If it ever grows finish ids it has become a theme, and belongs in THEMES
    // where the contrast and roof checks above will hold it to account.
    for (const key of ["site", "plinth", "base", "garage", "accent", "roof"]) {
      expect(UNPAINTED, key).not.toHaveProperty(key);
    }
  });

  it("is told apart from a theme by more than its label", () => {
    expect(isFixedScheme(UNPAINTED)).toBe(true);
    for (const t of THEMES) {
      expect(isFixedScheme(t), t.id).toBe(false);
      // The discriminator is the id, so no theme may take it.
      expect(t.id).not.toBe("default");
    }
  });
});

/**
 * The scheme the model ships with, listed alongside the themes.
 *
 * It was already the fallback in `loadScheme`, so the risk it carries is
 * drift: the list could offer one thing while the app opened with another.
 * These tests tie the entry to `defaultScheme` rather than to a copy of it.
 */
describe("the shipped scheme", () => {
  const shipped = shippedScheme(model);

  it("is exactly what a first-time visitor gets", () => {
    const opening = defaultScheme(model);
    expect(shipped.finishOf).toEqual(opening.finishOf);
    expect(shipped.roofFinish).toBe(opening.roofFinish);
    // And it is a real scheme, not an empty one that would pass by vacuity.
    expect(Object.keys(shipped.finishOf).length).toBeGreaterThan(50);
  });

  it("paints only walls the model has, in finishes the library has", () => {
    const walls = new Set(model.walls.map((w) => w.id));
    const paintable = paintableWalls(model);
    for (const [wallId, finishId] of Object.entries(shipped.finishOf)) {
      expect(walls.has(wallId), `unknown wall ${wallId}`).toBe(true);
      expect(paintable.has(wallId), `${wallId} takes no finish`).toBe(true);
      expect(FINISH_BY_ID.has(finishId), `unknown finish ${finishId}`).toBe(true);
    }
  });

  it("shows the swatches of the finishes it actually uses, most-painted first", () => {
    const count = new Map<string, number>();
    for (const id of Object.values(shipped.finishOf)) count.set(id, (count.get(id) ?? 0) + 1);
    const expected = [...count.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([id]) => FINISH_BY_ID.get(id)!.swatch);
    expect(shipped.swatches).toEqual(expected);
    expect(shipped.swatches).toHaveLength(5);
  });

  it("carries no furniture, because a scheme button must not rearrange rooms", () => {
    // `defaultScheme` has 57 pieces; a FixedScheme deliberately has no way to
    // express them, so the type is what stops this rather than a convention.
    expect(defaultScheme(model).furniture.length).toBeGreaterThan(0);
    expect(shipped).not.toHaveProperty("furniture");
  });

  it("is told apart from a theme, and from the unpainted entry", () => {
    expect(isFixedScheme(shipped)).toBe(true);
    expect(shipped.id).not.toBe(UNPAINTED.id);
    for (const t of THEMES) expect(t.id).not.toBe(shipped.id);
  });
});
