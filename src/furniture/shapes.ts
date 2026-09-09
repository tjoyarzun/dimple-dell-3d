/**
 * Furniture as assembled shapes rather than single boxes.
 *
 * Procedural, for the same three reasons the wall finishes are: the app stays
 * self-contained, there is nothing to licence, and — the one that matters —
 * every part is expressed as a FRACTION of the piece's own footprint, so one
 * recipe fits a king bed and a twin, and a resized sofa stays a sofa. A
 * downloaded model would have its proportions baked in and would have to be
 * fought every time a piece is resized, which any piece can be.
 *
 * ## The invariant that matters
 *
 * Nothing may leave the unit box: x and z in [-0.5, 0.5], y in [0, 1]. The
 * point of putting furniture in an unbuilt house is "does a king bed fit in
 * there, with room to walk round it", and that answer is only worth having if
 * the piece occupies exactly the footprint the catalogue declares. A sofa whose
 * arms poked half an inch past its own outline would quietly make the tool lie.
 * `shapes.test.ts` asserts it for every kind in the catalogue.
 *
 * ## Coordinates
 *
 *   x  across the width, -0.5 left to +0.5 right
 *   y  up from the floor, 0 to 1
 *   z  through the depth, -0.5 BACK to +0.5 front
 *
 * The back at -z is a convention worth stating: a bed's headboard, a sofa's
 * back and a toilet's cistern all sit at -z, so a piece dropped at rotation 0
 * has its back to plan north, and rotating it behaves the way you expect.
 */

/** One primitive in a piece, in normalised coordinates. */
export interface Part {
  /** Centre. */
  at: [number, number, number];
  /** Extent. */
  size: [number, number, number];
  /**
   * Tone against the piece's own colour: negative darker, positive lighter.
   *
   * Baked into vertex colours rather than separate materials, so a sofa with
   * a paler cushion and darker legs is still ONE mesh and one draw call. With
   * a material per part, thirty pieces of furniture would have cost more draw
   * calls than the entire rest of the house.
   */
  shade?: number;
  /** A cylinder rather than a box, about this axis. */
  round?: "x" | "y" | "z";
}

/* ── recipe builders ──────────────────────────────────────────────────────
 * Each returns parts for one family. Shared across kinds, so the sofa, the
 * loveseat and the sectional cannot drift apart.
 */

/** Frame, mattress, headboard at the back, and pillows on it. */
function bed(pillows: number): Part[] {
  const out: Part[] = [
    { at: [0, 0.18, 0.02], size: [0.98, 0.36, 0.94], shade: -0.15 },
    { at: [0, 0.55, 0.04], size: [0.94, 0.42, 0.9], shade: 0.3 },
    { at: [0, 0.7, -0.47], size: [1, 0.6, 0.06], shade: -0.25 },
  ];
  for (let i = 0; i < pillows; i++) {
    const x = pillows === 1 ? 0 : -0.24 + i * 0.48;
    out.push({ at: [x, 0.83, -0.3], size: [0.42, 0.14, 0.24], shade: 0.5 });
  }
  return out;
}

/** Plinth, seat cushions, a back at -z, and optional arms. */
function seating(arms: boolean, backFraction = 0.78): Part[] {
  const out: Part[] = [
    { at: [0, 0.13, 0.06], size: [0.98, 0.26, 0.86], shade: -0.12 },
    { at: [0, 0.38, 0.1], size: [0.9, 0.24, 0.74], shade: 0.22 },
    { at: [0, 1 - backFraction / 2, -0.42], size: [1, backFraction, 0.16] },
  ];
  if (arms) {
    for (const x of [-0.45, 0.45]) {
      out.push({ at: [x, 0.46, 0.02], size: [0.1, 0.52, 0.94], shade: -0.08 });
    }
  }
  return out;
}

/** A top on four legs. `apron` adds a rail under the top, as a dining table has. */
function table(topFraction = 0.1, legFraction = 0.05, apron = false): Part[] {
  const out: Part[] = [{ at: [0, 1 - topFraction / 2, 0], size: [1, topFraction, 1], shade: 0.1 }];
  const legH = 1 - topFraction;
  const inset = 0.5 - legFraction;
  for (const x of [-inset, inset]) {
    for (const z of [-inset, inset]) {
      out.push({
        at: [x, legH / 2, z],
        size: [legFraction * 2, legH, legFraction * 2],
        shade: -0.25,
      });
    }
  }
  if (apron) {
    out.push({ at: [0, 1 - topFraction - 0.06, 0], size: [0.9, 0.08, 0.9], shade: -0.15 });
  }
  return out;
}

/** A round top on a pedestal. */
function pedestal(topFraction = 0.09): Part[] {
  const legH = 1 - topFraction;
  return [
    { at: [0, 1 - topFraction / 2, 0], size: [1, topFraction, 1], shade: 0.1, round: "y" },
    { at: [0, legH / 2, 0], size: [0.16, legH, 0.16], shade: -0.25, round: "y" },
    { at: [0, 0.025, 0], size: [0.55, 0.05, 0.55], shade: -0.25, round: "y" },
  ];
}

/** A carcass with `fronts` drawer or door faces proud of it. */
function caseGoods(fronts: number, plinth = true): Part[] {
  const out: Part[] = [{ at: [0, 0.5, -0.02], size: [1, 1, 0.96], shade: -0.1 }];
  const top = plinth ? 0.94 : 1;
  const bottom = plinth ? 0.08 : 0;
  const each = (top - bottom) / fronts;
  for (let i = 0; i < fronts; i++) {
    out.push({
      at: [0, bottom + each * (i + 0.5), 0.47],
      size: [0.9, each * 0.84, 0.06],
      shade: 0.16,
    });
  }
  if (plinth) out.push({ at: [0, 0.04, 0], size: [0.92, 0.08, 0.92], shade: -0.3 });
  return out;
}

/** Open shelves: a carcass with recessed shelf lines. */
function shelving(shelves: number): Part[] {
  const out: Part[] = [
    { at: [0, 0.5, -0.1], size: [1, 1, 0.8], shade: -0.15 },
    { at: [-0.47, 0.5, 0], size: [0.06, 1, 1] },
    { at: [0.47, 0.5, 0], size: [0.06, 1, 1] },
  ];
  for (let i = 0; i <= shelves; i++) {
    out.push({ at: [0, (i / shelves) * 0.96 + 0.02, 0.02], size: [0.94, 0.04, 0.96], shade: 0.12 });
  }
  return out;
}

/** A cabinet with a door face and a handle. `split` gives it two doors. */
function appliance(split: 1 | 2, handle: "bar" | "port" = "bar"): Part[] {
  const out: Part[] = [{ at: [0, 0.5, -0.03], size: [1, 1, 0.94], shade: -0.18 }];
  for (let i = 0; i < split; i++) {
    const h = 1 / split;
    // Every front feature is placed so its FAR face lands exactly on z = 0.5.
    // Written as centre = 0.5 - depth/2 rather than eyeballed, because a
    // handle 0.04 past the front is a handle through the wall behind it.
    out.push({ at: [0, h * (i + 0.5), 0.5 - 0.05], size: [0.96, h * 0.94, 0.1], shade: 0.12 });
    if (handle === "bar") {
      out.push({
        at: [0.36, h * (i + 0.5), 0.5 - 0.0225],
        size: [0.05, h * 0.7, 0.045],
        shade: -0.4,
      });
    } else {
      out.push({
        at: [0, h * (i + 0.5), 0.5 - 0.02],
        size: [0.62, 0.62 * h, 0.04],
        shade: -0.45,
        round: "z",
      });
    }
  }
  return out;
}

/** A worktop overhanging a base, as an island does. */
function counter(): Part[] {
  return [
    { at: [0, 0.46, 0], size: [0.92, 0.92, 0.9], shade: -0.12 },
    { at: [0, 0.96, 0], size: [1, 0.08, 1], shade: 0.28 },
    { at: [0, 0.04, 0], size: [0.86, 0.08, 0.84], shade: -0.35 },
  ];
}

/** Cabinet, worktop, and a basin sunk into it. */
function vanity(basins: number): Part[] {
  const out: Part[] = [
    { at: [0, 0.44, -0.02], size: [1, 0.88, 0.96], shade: -0.12 },
    { at: [0, 0.92, 0], size: [1, 0.08, 1], shade: 0.3 },
  ];
  for (let i = 0; i < basins; i++) {
    const x = basins === 1 ? 0 : -0.25 + i * 0.5;
    out.push({ at: [x, 0.94, 0.02], size: [0.34, 0.06, 0.5], shade: 0.5, round: "y" });
  }
  out.push({ at: [0, 0.04, 0], size: [0.9, 0.08, 0.9], shade: -0.3 });
  return out;
}

/** Four rims round a sunken floor. */
function tub(): Part[] {
  const wall = 0.08;
  return [
    { at: [0, 0.5, -0.5 + wall / 2], size: [1, 1, wall], shade: 0.1 },
    { at: [0, 0.5, 0.5 - wall / 2], size: [1, 1, wall], shade: 0.1 },
    { at: [-0.5 + wall / 2, 0.5, 0], size: [wall, 1, 1], shade: 0.1 },
    { at: [0.5 - wall / 2, 0.5, 0], size: [wall, 1, 1], shade: 0.1 },
    { at: [0, 0.09, 0], size: [1 - wall * 2, 0.18, 1 - wall * 2], shade: -0.12 },
  ];
}

/** A tray with glass on two sides. */
function shower(): Part[] {
  return [
    { at: [0, 0.03, 0], size: [1, 0.06, 1], shade: -0.15 },
    { at: [0, 0.53, 0.48], size: [1, 0.94, 0.04], shade: 0.55 },
    { at: [0.48, 0.53, 0], size: [0.04, 0.94, 1], shade: 0.55 },
    { at: [0, 0.98, 0], size: [1, 0.04, 1], shade: -0.2 },
  ];
}

/** Bowl, seat and cistern. */
function toilet(): Part[] {
  return [
    { at: [0, 0.22, 0.12], size: [0.62, 0.44, 0.66], shade: -0.05, round: "y" },
    { at: [0, 0.48, 0.12], size: [0.68, 0.08, 0.72], shade: 0.2, round: "y" },
    { at: [0, 0.68, -0.36], size: [0.64, 0.64, 0.26], shade: 0.05 },
  ];
}

/** A screen on a stand. */
function television(): Part[] {
  return [
    { at: [0, 0.72, 0.1], size: [1, 0.54, 0.05], shade: -0.75 },
    { at: [0, 0.3, 0.1], size: [0.1, 0.34, 0.06], shade: -0.5 },
    { at: [0, 0.03, 0.1], size: [0.44, 0.06, 0.6], shade: -0.5 },
  ];
}

/** Base, stem and shade. */
function lamp(): Part[] {
  return [
    { at: [0, 0.02, 0], size: [0.7, 0.04, 0.7], shade: -0.35, round: "y" },
    { at: [0, 0.42, 0], size: [0.09, 0.8, 0.09], shade: -0.35, round: "y" },
    { at: [0, 0.9, 0], size: [1, 0.2, 1], shade: 0.55, round: "y" },
  ];
}

/**
 * Body, cabin and four wheels.
 *
 * The catalogue's `size` is [width, LENGTH], so a car is long in z and the
 * wheels sit fore and aft of centre rather than left and right.
 */
function car(pickup = false): Part[] {
  // A pickup's cabin is short and set forward, with an open bed behind it.
  const cabinDepth = pickup ? 0.34 : 0.52;
  const cabinAt = pickup ? -0.2 : -0.04;
  const out: Part[] = [
    { at: [0, 0.36, 0], size: [1, 0.32, 0.98], shade: 0 },
    { at: [0, 0.62, cabinAt], size: [0.9, 0.26, cabinDepth], shade: 0.22 },
    { at: [0, 0.16, 0], size: [0.92, 0.16, 0.9], shade: -0.3 },
  ];
  if (pickup) {
    // Bed sides, so the tray reads as open rather than as more cabin.
    for (const x of [-0.46, 0.46]) {
      out.push({ at: [x, 0.58, 0.24], size: [0.08, 0.18, 0.48], shade: -0.1 });
    }
    out.push({ at: [0, 0.58, 0.47], size: [0.96, 0.18, 0.06], shade: -0.1 });
  }
  for (const z of [-0.3, 0.3]) {
    for (const x of [-0.47, 0.47]) {
      out.push({ at: [x, 0.15, z], size: [0.06, 0.3, 0.3], shade: -0.75, round: "x" });
    }
  }
  return out;
}

/** An upright piano: body, keybed, lid. */
function pianoUpright(): Part[] {
  return [
    { at: [0, 0.55, -0.12], size: [1, 0.9, 0.76], shade: -0.1 },
    { at: [0, 0.42, 0.3], size: [0.96, 0.08, 0.4], shade: 0.55 },
    { at: [0, 0.98, -0.1], size: [1, 0.04, 0.8], shade: 0.15 },
  ];
}

/** A grand: body, raised lid, three legs. */
function pianoGrand(): Part[] {
  const out: Part[] = [
    { at: [0, 0.62, -0.05], size: [0.96, 0.24, 0.9], shade: -0.1 },
    { at: [0, 0.78, -0.05], size: [0.9, 0.06, 0.84], shade: 0.15 },
    { at: [0, 0.52, 0.44], size: [0.96, 0.08, 0.12], shade: 0.55 },
  ];
  for (const [x, z] of [
    [-0.4, 0.4],
    [0.4, 0.4],
    [0, -0.42],
  ] as [number, number][]) {
    out.push({ at: [x, 0.25, z], size: [0.07, 0.5, 0.07], shade: -0.3 });
  }
  return out;
}

/**
 * A deck, uprights, a console, and the two handrails that make it legible.
 *
 * Without the rails it read as an empty rectangular frame: the deck is under a
 * foot tall against an overall height of nearly five, so the uprights and the
 * console alone enclose mostly air. The rails are what the eye recognises.
 */
function treadmill(): Part[] {
  return [
    { at: [0, 0.09, 0.06], size: [0.8, 0.18, 0.88], shade: -0.2 },
    { at: [0, 0.14, 0.06], size: [0.56, 0.06, 0.8], shade: -0.6 },
    { at: [-0.38, 0.5, -0.3], size: [0.1, 0.9, 0.1], shade: -0.15 },
    { at: [0.38, 0.5, -0.3], size: [0.1, 0.9, 0.1], shade: -0.15 },
    { at: [-0.38, 0.62, 0.02], size: [0.09, 0.08, 0.54], shade: -0.05 },
    { at: [0.38, 0.62, 0.02], size: [0.09, 0.08, 0.54], shade: -0.05 },
    { at: [0, 0.9, -0.3], size: [0.86, 0.2, 0.14], shade: 0.2 },
  ];
}

/** An exercise bike: base, post, saddle, bars. */
function bike(): Part[] {
  return [
    { at: [0, 0.05, 0], size: [0.5, 0.1, 0.96], shade: -0.25 },
    { at: [0, 0.42, 0.08], size: [0.12, 0.74, 0.12], shade: -0.1 },
    { at: [0, 0.82, 0.14], size: [0.3, 0.1, 0.4], shade: 0.2 },
    { at: [0, 0.7, -0.28], size: [0.14, 0.6, 0.14], shade: -0.1 },
    { at: [0, 0.97, -0.28], size: [0.7, 0.06, 0.1], shade: 0.15 },
    { at: [0, 0.3, -0.25], size: [0.08, 0.5, 0.5], shade: -0.55, round: "x" },
  ];
}

/** Two bunks with posts. */
function bunk(): Part[] {
  const out: Part[] = [];
  for (const y of [0.16, 0.62]) {
    out.push({ at: [0, y, 0], size: [0.94, 0.1, 0.94], shade: -0.15 });
    out.push({ at: [0, y + 0.1, 0.02], size: [0.9, 0.12, 0.88], shade: 0.3 });
  }
  for (const x of [-0.46, 0.46]) {
    for (const z of [-0.46, 0.46]) {
      out.push({ at: [x, 0.5, z], size: [0.08, 1, 0.08], shade: -0.25 });
    }
  }
  out.push({ at: [0.42, 0.86, 0], size: [0.1, 0.28, 0.9], shade: -0.05 });
  return out;
}

/** A cot: mattress low, slatted rails all round. */
function crib(): Part[] {
  const out: Part[] = [{ at: [0, 0.34, 0], size: [0.9, 0.1, 0.9], shade: 0.3 }];
  for (const z of [-0.47, 0.47]) {
    out.push({ at: [0, 0.62, z], size: [1, 0.72, 0.06], shade: -0.05 });
  }
  for (const x of [-0.47, 0.47]) {
    out.push({ at: [x, 0.62, 0], size: [0.06, 0.72, 1], shade: -0.05 });
  }
  for (const x of [-0.46, 0.46]) {
    for (const z of [-0.46, 0.46]) {
      out.push({ at: [x, 0.5, z], size: [0.08, 1, 0.08], shade: -0.25 });
    }
  }
  return out;
}

/** A bench with a back panel and a shelf over it. */
function hallTree(): Part[] {
  return [
    { at: [0, 0.55, -0.44], size: [1, 0.9, 0.12], shade: -0.1 },
    { at: [0, 0.24, 0.06], size: [1, 0.08, 0.8], shade: 0.15 },
    { at: [-0.46, 0.12, 0.06], size: [0.08, 0.24, 0.8], shade: -0.2 },
    { at: [0.46, 0.12, 0.06], size: [0.08, 0.24, 0.8], shade: -0.2 },
    { at: [0, 0.96, -0.3], size: [1, 0.06, 0.4], shade: 0.15 },
  ];
}

/** A slatted bench. */
function slatBench(slats: number): Part[] {
  const out: Part[] = [];
  const depth = 0.84 / slats - 0.04;
  // Spaced across the range the slats can occupy without their own half-depth
  // hanging off either end.
  const reach = 0.5 - depth / 2;
  for (let i = 0; i < slats; i++) {
    const z = -reach + (i / (slats - 1)) * reach * 2;
    out.push({ at: [0, 0.94, z], size: [1, 0.12, depth], shade: 0.15 });
  }
  for (const x of [-0.42, 0.42]) {
    out.push({ at: [x, 0.44, 0], size: [0.1, 0.88, 0.9], shade: -0.2 });
  }
  return out;
}

/** A games table: bed, rails, six legs. */
function gamesTable(): Part[] {
  const out: Part[] = [
    { at: [0, 0.86, 0], size: [0.9, 0.12, 0.9], shade: -0.55 },
    { at: [0, 0.92, 0], size: [1, 0.1, 1], shade: -0.1 },
  ];
  for (const x of [-0.42, 0, 0.42]) {
    for (const z of [-0.4, 0.4]) {
      out.push({ at: [x, 0.43, z], size: [0.1, 0.86, 0.12], shade: -0.3 });
    }
  }
  return out;
}

/** A single round mass, for a pouf. */
function drum(): Part[] {
  return [{ at: [0, 0.5, 0], size: [1, 1, 1], shade: 0.1, round: "y" }];
}

/**
 * Which recipe each kind uses.
 *
 * Grouped deliberately: the sofa and the loveseat differ only in the size the
 * catalogue gives them, so they share a recipe and cannot drift. A kind absent
 * from this table falls back to a plain box, which is the right answer for a
 * rug and an honest placeholder for anything new.
 */
const RECIPES: Record<string, () => Part[]> = {
  "bed-king": () => bed(2),
  "bed-cal-king": () => bed(2),
  "bed-queen": () => bed(2),
  "bed-full": () => bed(2),
  "bed-twin": () => bed(1),
  bunk,
  crib,
  nightstand: () => caseGoods(2),
  dresser: () => caseGoods(3),
  chest: () => caseGoods(5),
  "changing-table": () => caseGoods(2),
  wardrobe: () => caseGoods(2),
  sideboard: () => caseGoods(3),
  "media-console": () => caseGoods(2),
  console: () => table(0.1, 0.05, true),
  bookcase: () => shelving(5),

  sofa: () => seating(true),
  "sofa-96": () => seating(true),
  loveseat: () => seating(true),
  sectional: () => seating(true),
  "sectional-r": () => seating(true),
  chaise: () => seating(true, 0.6),
  armchair: () => seating(true),
  "accent-chair": () => seating(true, 0.86),
  "dining-chair": () => seating(false, 0.62),
  "bar-stool": pedestal,
  pouf: drum,

  "coffee-table": () => table(0.09),
  "side-table": () => table(0.1, 0.06),
  "dining-4": () => table(0.08, 0.05, true),
  "dining-6": () => table(0.08, 0.05, true),
  "dining-8": () => table(0.08, 0.05, true),
  "dining-10": () => table(0.08, 0.05, true),
  desk: () => table(0.08, 0.05, true),
  bench: () => table(0.14, 0.07),
  "dining-bench": () => table(0.14, 0.07),
  "dining-round": pedestal,
  "sauna-bench": () => slatBench(4),
  "hall-tree": hallTree,

  fridge: () => appliance(2),
  "wine-fridge": () => appliance(1),
  dishwasher: () => appliance(1),
  range: () => appliance(1),
  "double-oven": () => appliance(2),
  washer: () => appliance(1, "port"),
  dryer: () => appliance(1, "port"),
  "stacked-wd": () => appliance(2, "port"),
  island: counter,
  peninsula: counter,

  "vanity-48": () => vanity(1),
  "vanity-72": () => vanity(2),
  tub,
  shower,
  toilet,

  "tv-65": television,
  "floor-lamp": lamp,
  "piano-upright": pianoUpright,
  "piano-grand": pianoGrand,
  treadmill,
  bike,
  "pool-table": gamesTable,
  "ping-pong": gamesTable,

  "car-model-y": () => car(),
  "car-sedan": () => car(),
  "car-pilot-2008": () => car(),
  "car-4runner-2018": () => car(),
  "car-pickup": () => car(true),
};

/** The unit box, for anything without a recipe. */
export const PLAIN_BOX: Part[] = [{ at: [0, 0.5, 0], size: [1, 1, 1] }];

/** Parts for a kind, or a plain box if it has no recipe. */
export function partsFor(kind: string): Part[] {
  const recipe = RECIPES[kind];
  return recipe ? recipe() : PLAIN_BOX;
}

/** Kinds with a recipe of their own, for the tests and the catalogue audit. */
export const SHAPED_KINDS = Object.keys(RECIPES);
