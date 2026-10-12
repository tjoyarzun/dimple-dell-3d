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
 *   site     the 36" concrete retaining walls A002 calls for. They are
 *            landscape, not building, and giving them the building's own base
 *            material made the terraces read as part of the house.
 *   plinth   the walk-out level, whatever the drawing calls each wall's studs.
 *            It meets the ground and it reads as the base the house sits on.
 *   base     the main storey, less the garage.
 *   garage   the garage and its store: 42% of that storey's wall by length,
 *            an unconditioned volume, and the classic mass to express
 *            separately. Wearing the base material it simply disappeared into
 *            the front elevation.
 *   accent   the walls that carry on well above their own storey. On this
 *            house that is the stair tower, which is the one mass the
 *            elevations already treat as separate.
 *
 * Nothing here touches interior partitions: those are white, and `paintable`
 * is what decides.
 */
import type * as THREE from "three";
import type { HouseModel } from "../model/schema";
import { frameToPage, planOffset } from "../geometry/coords";
import { roofUndersideAt } from "../geometry/roofHeight";
import { stairAlong } from "../geometry/stairHeight";
import { paintableWalls, wallFaces } from "../geometry/buildWalls";
import { materials } from "./Materials";
import { FINISH_BY_ID } from "./textures";
import { defaultScheme } from "../state/scheme";

export type WallRole = "site" | "plinth" | "base" | "garage" | "accent";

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

/** Room numbers whose walls form the garage mass. A501: 217 garage, 218 store. */
const GARAGE_ROOMS = new Set(["217", "218"]);
/** Stations along a wall, and how many must land in a space to belong to it. */
const TOUCH_STATIONS = 9;
const TOUCH_HITS = 3;
/** How far off a face to look for the space beyond it, feet. */
const TOUCH_PROBE_FT = 0.8;

/**
 * Walls that bound the garage, from the room schedule rather than a list of ids.
 *
 * Probed off BOTH faces, because a garage wall may be reached from either side
 * depending on which way the extraction happened to draw it — and wall
 * direction is an artefact of extraction order, never something to rely on.
 */
function garageWalls(model: HouseModel): Set<string> {
  const rects = model.rooms
    .filter((r) => GARAGE_ROOMS.has(r.num) && r.regionIndex !== null)
    .flatMap((r) => model.roomRegions[r.regionIndex!] ?? []);
  const out = new Set<string>();
  if (rects.length === 0) return out;

  const inside = (px: number, py: number): boolean =>
    rects.some(([x, y, w, h]) => px >= x && px <= x + w && py >= y && py <= y + h);

  for (const wall of model.walls) {
    const frame = model.frames.find((f) => f.id === wall.frame);
    if (!frame) continue;
    const a = frameToPage(wall.start, frame);
    const b = frameToPage(wall.end, frame);
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 1e-6) continue;
    const nx = -(b[1] - a[1]) / len;
    const ny = (b[0] - a[0]) / len;
    const reach = wall.thickness / 2 + TOUCH_PROBE_FT;

    let hits = 0;
    for (let i = 1; i <= TOUCH_STATIONS; i++) {
      const t = i / (TOUCH_STATIONS + 1);
      const px = a[0] + (b[0] - a[0]) * t;
      const py = a[1] + (b[1] - a[1]) * t;
      if (inside(px + nx * reach, py + ny * reach)) hits++;
      else if (inside(px - nx * reach, py - ny * reach)) hits++;
    }
    if (hits >= TOUCH_HITS) out.add(wall.id);
  }
  return out;
}

/** Each paintable wall's role. Walls that take no finish are absent. */
export function wallRoles(model: HouseModel): Map<string, WallRole> {
  const paintable = paintableWalls(model);
  const off = planOffset(model);
  const faces = wallFaces(model, off);
  const garage = garageWalls(model);
  const out = new Map<string, WallRole>();
  const lowest = model.levels.reduce((a, b) => (a.elevation <= b.elevation ? a : b));

  for (const wall of model.walls) {
    if (!paintable.has(wall.id)) continue;

    const frame = model.frames.find((f) => f.id === wall.frame);
    const level = model.levels.find((l) => l.id === wall.level);

    // Site work first: a short foundation wall is a retaining wall, on any
    // level. See SITE_WALL_FT.
    if (wall.kind === "foundation" && wall.height !== null && wall.height <= SITE_WALL_FT) {
      out.set(wall.id, "site");
      continue;
    }
    /*
     * And so is a stairwell wall that retains no level-spanning stair: the east
     * site stairs' walls, raked 3 ft above S2, S5 and the D101A landing, are
     * the same concrete they were as 3 ft stubs. The ADU well's walls retain a
     * stair inside the building and stay with the walk-out level below.
     */
    if (wall.stairwell && frame) {
      const id = stairAlong(
        model,
        frameToPage(wall.start, frame),
        frameToPage(wall.end, frame),
        4,
        0.15,
        wall.level,
      );
      if (!model.stairs.some((st) => st.stairId === id && st.spansLevels)) {
        out.set(wall.id, "site");
        continue;
      }
    }

    /*
     * Then the whole walk-out level, by LEVEL rather than by kind.
     *
     * Four of the ADU's outer walls are drawn `interior-2x4`; keying off kind
     * gave them the main storey's material and left the lower level looking
     * like two different buildings. What makes a wall part of the base is
     * being on the level that meets the ground.
     */
    if (wall.level === lowest.id) {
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
    if (tallest > storey + ACCENT_ABOVE_FT) {
      out.set(wall.id, "accent");
      continue;
    }

    /*
     * The garage mass — but not the wall it shares with the house.
     *
     * A wall with rooms pressed against both faces takes its finish on BOTH,
     * so giving the garage/house party wall the garage material would put it
     * inside the house as well. It stays part of the base.
     */
    out.set(
      wall.id,
      garage.has(wall.id) && faces.get(wall.id)?.internal !== true ? "garage" : "base",
    );
  }

  return out;
}

export interface Theme {
  id: string;
  label: string;
  /** One line on what it is, shown under the name. */
  note: string;
  site: string;
  plinth: string;
  base: string;
  garage: string;
  accent: string;
  /**
   * The roof covering.
   *
   * A theme replaces every wall finish wholesale, so it replaces the roof too
   * — a theme is "the whole exterior in one click", and a graphite facade under
   * a light zinc roof is not a scheme anyone chose. It is still an independent
   * control in the palette, so a roof picked afterwards survives.
   */
  roof: string;
}

/**
 * Six, each SIX finishes and each a combination that is actually built.
 *
 * `site` is the odd one out — it is the only role that is not the building.
 * It was added because the terraces and the house were
 * wearing the same material, so the retaining walls read as part of the
 * building rather than as the ground it stands on — which on a walk-out lot
 * with 36" walls all round the driveway is most of what you see first.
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
    note: "Warm larch over a board-formed base, dark stone tower",
    site: "concrete-smooth",
    plinth: "concrete-board-formed",
    base: "timber-larch",
    garage: "render-greige",
    accent: "stone-basalt",
    roof: "roof-charcoal",
  },
  {
    id: "wasatch",
    label: "Wasatch stone",
    note: "Split-face ledgestone, dark timber tower, basalt terraces",
    site: "stone-basalt",
    plinth: "concrete-board-formed",
    base: "stone-ledge",
    garage: "render-greige",
    accent: "timber-walnut",
    roof: "roof-black",
  },
  {
    id: "desert",
    label: "High desert",
    note: "Sand stucco on a sandstone base, dark timber tower",
    site: "concrete-smooth",
    plinth: "stone-sandstone",
    base: "render-sand",
    garage: "panel-warm-grey",
    accent: "timber-ash",
    roof: "roof-bronze",
  },
  {
    id: "nordic",
    label: "Nordic white",
    note: "Off-white boards, lime-stucco base, charred timber tower",
    site: "concrete-smooth",
    plinth: "render-white",
    base: "paint-offwhite",
    garage: "paint-fog",
    accent: "timber-charred",
    roof: "roof-zinc",
  },
  {
    id: "corten",
    label: "Corten & oak",
    note: "Weathering steel against pale oak, board-formed base",
    site: "concrete-smooth",
    plinth: "concrete-board-formed",
    base: "timber-bleached-oak",
    garage: "render-taupe",
    accent: "metal-corten",
    roof: "roof-bronze",
  },
  {
    id: "graphite",
    label: "Graphite",
    note: "Silver ribbed metal rising out of charcoal stucco",
    site: "concrete-board-formed",
    plinth: "stone-basalt",
    base: "render-charcoal",
    garage: "panel-graphite",
    accent: "metal-ribbed-silver",
    roof: "roof-black",
  },
  /*
   * After Walton Architecture's Fallen Leaf house at Martis Camp, Truckee —
   * photographs by Paul Dyer. Tommy asked for its exterior; this is the
   * composition read off the daylight frames, not a Tahoe mood board.
   *
   * That house grounds itself in pale sawn ashlar, puts its upper volumes in
   * near-black vertical boards, and lines the one tall element — the tower over
   * the entry — in warm cedar, with the same cedar running out as soffits under
   * very deep flat overhangs. The roles here map onto it almost directly: the
   * walk-out level is the ground-meeting mass, the main storey is the dark
   * volume, and the stair tower is the warm one.
   *
   * Two finishes are new — `stone-ashlar-sawn` and `metal-bronze-panel`.
   * Everything else was already in the library, and the dark cladding is
   * `timber-charred` because its #26262a sits within seven points of the
   * #2d2d34 measured off the real siding. A third near-duplicate would have
   * been padding.
   *
   * The garage wears the bronze. It first took thermo ash, chosen only because
   * it satisfied the garage-quieter-than-accent rule — a material that appears
   * nowhere in the source. Fallen Leaf does put a second volume in a different
   * metal, cladding the entry mass in patinated steel plate beside the stone,
   * so the garage is where that belongs here: still a relative of the base, so
   * the tower stays the one thing shouting, but now an actual quotation rather
   * than a number that passed a test.
   */
  {
    id: "tahoe",
    label: "Tahoe ashlar",
    note: "Sawn limestone and steel plate under near-black cedar",
    site: "concrete-smooth",
    plinth: "stone-ashlar-sawn",
    base: "timber-charred",
    garage: "metal-bronze-panel",
    accent: "wood-vertical",
    roof: "roof-black",
  },
];

/**
 * The unpainted building, offered in the same list as the six painted schemes.
 *
 * It is deliberately NOT a `Theme`. A theme is five finish ids, and the
 * default is the absence of them: with nothing painted, `buildWalls` picks a
 * material from each wall's own geometry — concrete where the drawing says
 * foundation, light panel where a face is on the weather, white indoors. Six
 * finish ids chosen to imitate that would diverge the moment either side
 * changed, and would also paint the walls, so "clear all" and "Default" would
 * then give two different buildings.
 *
 * So this clears instead, and its swatches are read from the materials
 * themselves rather than copied, which is what keeps the strip honest.
 */
/**
 * A list entry that replays an exact set of wall finishes rather than deriving
 * them from roles.
 *
 * Two of them exist and neither can be a `Theme`. A theme is five finish ids
 * spread over the building by geometry, which is the right shape for "give me
 * a facade" and the wrong shape for both of these: the shipped scheme is 88
 * individual decisions that no five-role rule reproduces, and the unpainted
 * model has no finishes at all — `buildWalls` picks a material from each
 * wall's own geometry instead. Imitating either with five ids would diverge
 * the moment either side moved.
 */
export interface FixedScheme {
  id: string;
  label: string;
  note: string;
  /** Shown in place of a theme's five role swatches. */
  swatches: string[];
  /** Exact wall finishes. Empty strips the building back to its materials. */
  finishOf: Readonly<Record<string, string>>;
  /** Roof finish, or undefined for the model's own light zinc. */
  roofFinish?: string;
}

export type SchemeChoice = Theme | FixedScheme;

/** Narrow a list entry to one that replays finishes rather than deriving them. */
export function isFixedScheme(choice: SchemeChoice): choice is FixedScheme {
  return "finishOf" in choice;
}

const hex = (m: { color: THREE.Color }): string => `#${m.color.getHexString()}`;

/** The bare model: no finishes, so every wall falls back to its material. */
export const UNPAINTED: FixedScheme = {
  id: "unpainted",
  label: "Unpainted",
  note: "No finishes — light panel over concrete, zinc roof",
  /*
   * Two colours, not five, and that is the point: unpainted, the building is
   * concrete below and light panel above. Read from `materials` rather than
   * copied, so the strip cannot stop describing what it renders. The roles are
   * still listed in order so the strip lines up with the themes beside it.
   */
  swatches: [
    hex(materials.foundation), // site — the 36" retaining walls
    hex(materials.foundation), // plinth — the walk-out level
    hex(materials.exterior), // base — the main storey
    hex(materials.exterior), // garage
    hex(materials.exterior), // accent — the stair tower
  ],
  finishOf: {},
};

/** Swatches for the finishes a scheme uses, the most-painted first. */
function swatchesOf(finishOf: Readonly<Record<string, string>>, take = 5): string[] {
  const count = new Map<string, number>();
  for (const id of Object.values(finishOf)) count.set(id, (count.get(id) ?? 0) + 1);
  return [...count.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, take)
    .map(([id]) => FINISH_BY_ID.get(id)?.swatch ?? "#ccc");
}

/**
 * The scheme the model ships with — the one a first-time visitor sees.
 *
 * It already existed as the fallback in `loadScheme`, which meant the only way
 * back to it was to clear this browser's autosave. Now it is an entry like any
 * other. Its finishes are read from `defaultScheme` rather than duplicated, so
 * the list and the opening frame cannot disagree.
 *
 * FINISHES AND ROOF ONLY. `defaultScheme` also carries furniture (57 pieces),
 * and every other entry in this list leaves furniture alone — a scheme button
 * that quietly rearranged the rooms would be the one destructive control in
 * the panel.
 */
export function shippedScheme(model: HouseModel): FixedScheme {
  const scheme = defaultScheme(model);
  return {
    id: "shipped",
    label: "Original",
    note: "Fiber cement and white stucco, charcoal, teak and steel — the scheme this model opens with",
    swatches: swatchesOf(scheme.finishOf),
    finishOf: scheme.finishOf,
    roofFinish: scheme.roofFinish,
  };
}

/** The `finishOf` map a theme produces for this model. */
export function themeFinishes(model: HouseModel, theme: Theme): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [id, role] of wallRoles(model)) out[id] = theme[role];
  return out;
}
