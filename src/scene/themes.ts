/**
 * Pre-painted schemes: one click for a whole exterior.
 *
 * Painting 93 walls one at a time is the honest way to explore a facade and a
 * poor way to start. These are starting points — pick one, then keep painting.
 *
 * ## Why three roles and not one finish
 *
 * A single material over the whole building reads as a massing study, not a
 * house. The A902 renderings do what real houses do: a heavier base at the
 * ground, a light field over most of the wall, and one or two masses picked
 * out in something else. So a theme is three finishes against three roles,
 * and the roles come from the geometry rather than from a hand-written list of
 * wall ids — a list would go stale the moment the extraction renumbers a wall,
 * which it does whenever the wall detection changes.
 *
 *   plinth   the walk-out level's own walls and the site retaining walls.
 *            They meet the ground, they are concrete in fact, and they read
 *            as the base. NOT every foundation wall — see SITE_WALL_FT.
 *   accent   the walls that carry on well above their own storey. On this
 *            house that is the stair tower, which is the one mass the
 *            elevations already treat as separate.
 *   base     everything else, which is most of the envelope.
 *
 * Nothing here touches interior partitions: those are white, and `paintable`
 * is what decides.
 */
import type { HouseModel } from "../model/schema";
import { frameToPage } from "../geometry/coords";
import { roofUndersideAt } from "../geometry/roofHeight";
import { paintableWalls } from "../geometry/buildWalls";

export type WallRole = "plinth" | "accent" | "base";

/**
 * How far above its own storey a wall must reach to be an accent, feet.
 *
 * Eight, read off the model rather than chosen: sorting every envelope wall by
 * the roof height above it leaves a clear gap. Five walls carry on to 19-22 ft
 * over an 11 ft storey — the stair tower — and the next tallest stops at 18.6,
 * with a long tail at 11 to 17. At +3 the accent caught nineteen walls,
 * including everything under a slightly raised plane, and picked out most of
 * the house instead of one mass.
 */
const ACCENT_ABOVE_FT = 8;
/** Samples along a wall when looking for the roof above it. */
const ROLE_SAMPLES = 7;
/**
 * Stated height at or under which a foundation wall is site work, feet.
 *
 * A foundation wall is not automatically the base. On the main level six of
 * them are full-storey facade — the surround to the garage door and the wall
 * carrying the front door — and giving those the plinth material put the
 * heavy base material across the most prominent part of the front. The other
 * ten carry a stated height of exactly 3 ft, which is A002's "36" MIN. HEIGHT
 * CONCRETE RETAINING WALL": site work, and the base.
 */
const SITE_WALL_FT = 4;

/** Each paintable wall's role. Walls that take no finish are absent. */
export function wallRoles(model: HouseModel): Map<string, WallRole> {
  const paintable = paintableWalls(model);
  const out = new Map<string, WallRole>();
  const lowest = model.levels.reduce((a, b) => (a.elevation <= b.elevation ? a : b));

  for (const wall of model.walls) {
    if (!paintable.has(wall.id)) continue;

    const frame = model.frames.find((f) => f.id === wall.frame);
    const level = model.levels.find((l) => l.id === wall.level);

    // The base: the walk-out level's own walls, and the site retaining walls
    // wherever they are. Not every foundation wall — see SITE_WALL_FT.
    if (
      wall.kind === "foundation" &&
      (wall.level === lowest.id || (wall.height !== null && wall.height <= SITE_WALL_FT))
    ) {
      out.set(wall.id, "plinth");
      continue;
    }

    if (!frame || !level) {
      out.set(wall.id, "base");
      continue;
    }
    const storey = level.defaultCeilingHeight ?? 0;
    const a = frameToPage(wall.start, frame);
    const b = frameToPage(wall.end, frame);

    let tallest = 0;
    for (let i = 0; i <= ROLE_SAMPLES; i++) {
      const t = i / ROLE_SAMPLES;
      const at: [number, number] = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      const soffit = roofUndersideAt(model, wall.level, at);
      if (soffit !== null && soffit > tallest) tallest = soffit;
    }
    out.set(wall.id, tallest > storey + ACCENT_ABOVE_FT ? "accent" : "base");
  }

  return out;
}

export interface Theme {
  id: string;
  label: string;
  /** One line on what it is, shown under the name. */
  note: string;
  base: string;
  accent: string;
  plinth: string;
}

/**
 * Six, each a combination that is actually built rather than a colour wheel.
 *
 * Two things are enforced by tests rather than left to taste. Every finish id
 * must exist, so a renamed finish breaks the build instead of quietly leaving
 * a hole in the facade. And the accent must differ from the base in VALUE, not
 * only in material: the first cut of "Graphite" put charcoal render against
 * dark ribbed metal on a basalt base, all three within three per cent
 * lightness of each other, and the tower simply disappeared. Hue is not enough
 * — a facade reads by light and dark first.
 */
export const THEMES: Theme[] = [
  {
    id: "mountain",
    label: "Mountain modern",
    note: "Warm larch, dark stone tower, board-formed base",
    base: "timber-larch",
    accent: "stone-basalt",
    plinth: "concrete-board-formed",
  },
  {
    id: "wasatch",
    label: "Wasatch stone",
    note: "Split-face ledgestone with a dark timber tower",
    base: "stone-ledge",
    accent: "timber-walnut",
    plinth: "concrete-board-formed",
  },
  {
    id: "desert",
    label: "High desert",
    note: "Sand render, dark timber, sandstone base",
    base: "render-sand",
    accent: "timber-ash",
    plinth: "stone-sandstone",
  },
  {
    id: "nordic",
    label: "Nordic white",
    note: "Off-white boards against charred timber",
    base: "paint-offwhite",
    accent: "timber-charred",
    plinth: "render-white",
  },
  {
    id: "corten",
    label: "Corten & oak",
    note: "Weathering steel against pale oak",
    base: "timber-bleached-oak",
    accent: "metal-corten",
    plinth: "concrete-board-formed",
  },
  {
    id: "graphite",
    label: "Graphite",
    note: "Silver ribbed metal rising out of charcoal render",
    base: "render-charcoal",
    accent: "metal-ribbed-silver",
    plinth: "stone-basalt",
  },
];

/** The `finishOf` map a theme produces for this model. */
export function themeFinishes(model: HouseModel, theme: Theme): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [id, role] of wallRoles(model)) out[id] = theme[role];
  return out;
}
