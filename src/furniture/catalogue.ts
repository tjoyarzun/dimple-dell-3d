/**
 * Furniture at real dimensions.
 *
 * The point of placing furniture in an unbuilt house is to answer "does a king
 * bed actually fit in there, with room to walk round it" — which is only worth
 * anything if the king bed is the size a king bed is. Every entry here is a US
 * standard size in inches, converted once, with a source in the comment where
 * the number is not obvious.
 *
 * Sizes are the DEFAULT, not a constraint: any placed piece can be resized,
 * because the sectional you already own is not a catalogue sectional.
 *
 * `heightFt` does not affect the plan, but it decides whether a piece blocks a
 * sightline in the 3D view — a 6 ft bookcase and a 2 ft bench occupy the same
 * footprint and read completely differently from the sofa.
 */

const IN = 1 / 12;

export interface CatalogueItem {
  kind: string;
  label: string;
  category: string;
  /** [width, depth] in feet, as placed with rotation 0. */
  size: [number, number];
  heightFt: number;
  /** Plan fill, so a room reads at a glance. */
  color: string;
  /**
   * Surface, for the 3D view. Defaults to matte, which suits upholstery and
   * timber; a car needs to read as painted metal or it looks like a sofa the
   * shape of a car.
   */
  roughness?: number;
  metalness?: number;
}

/** Inches to feet, for legibility in the table below. */
const ft = (inches: number): number => Number((inches * IN).toFixed(4));

/**
 * Light Scandinavian oak, shared by every piece of kitchen cabinetry so the
 * room reads as one fitted job rather than as furniture that happens to touch.
 * The worktops are stone and are set on the parts themselves — see `QUARTZITE`
 * in `shapes.ts`, which is why the island is this color too and not a taupe.
 */
const OAK = "#d9c8a6";

export const CATALOGUE: CatalogueItem[] = [
  // ── Beds ────────────────────────────────────────────────────────────────
  {
    kind: "bed-king",
    label: "King bed",
    category: "Beds",
    size: [ft(76), ft(80)],
    heightFt: 2,
    color: "#b8c4d4",
  },
  {
    kind: "bed-cal-king",
    label: "Cal king bed",
    category: "Beds",
    size: [ft(72), ft(84)],
    heightFt: 2,
    color: "#b8c4d4",
  },
  {
    kind: "bed-queen",
    label: "Queen bed",
    category: "Beds",
    size: [ft(60), ft(80)],
    heightFt: 2,
    color: "#b8c4d4",
  },
  {
    kind: "bed-full",
    label: "Full bed",
    category: "Beds",
    size: [ft(54), ft(75)],
    heightFt: 2,
    color: "#b8c4d4",
  },
  {
    kind: "bed-twin",
    label: "Twin bed",
    category: "Beds",
    size: [ft(38), ft(75)],
    heightFt: 2,
    color: "#b8c4d4",
  },
  {
    kind: "nightstand",
    label: "Nightstand",
    category: "Beds",
    size: [ft(22), ft(18)],
    heightFt: ft(26),
    color: "#c9bda8",
  },
  {
    kind: "dresser",
    label: "Dresser",
    category: "Beds",
    size: [ft(60), ft(20)],
    heightFt: ft(34),
    color: "#c9bda8",
  },

  // ── Seating ─────────────────────────────────────────────────────────────
  {
    kind: "sofa",
    label: 'Sofa 84"',
    category: "Seating",
    size: [ft(84), ft(38)],
    heightFt: ft(33),
    color: "#a9b5a0",
  },
  {
    kind: "sofa-96",
    label: 'Sofa 96"',
    category: "Seating",
    size: [ft(96), ft(38)],
    heightFt: ft(33),
    color: "#a9b5a0",
  },
  {
    kind: "loveseat",
    label: "Loveseat",
    category: "Seating",
    size: [ft(60), ft(38)],
    heightFt: ft(33),
    color: "#a9b5a0",
  },
  // An L-sectional's bounding box; rotate it to face the other way.
  {
    kind: "sectional",
    label: "L sectional",
    category: "Seating",
    size: [ft(105), ft(85)],
    heightFt: ft(33),
    color: "#a9b5a0",
  },
  {
    kind: "armchair",
    label: "Armchair",
    category: "Seating",
    size: [ft(35), ft(35)],
    heightFt: ft(33),
    color: "#a9b5a0",
  },
  {
    kind: "coffee-table",
    label: "Coffee table",
    category: "Seating",
    size: [ft(48), ft(24)],
    heightFt: ft(18),
    color: "#c9bda8",
  },
  {
    kind: "tv-65",
    label: 'TV 65" + stand',
    category: "Seating",
    size: [ft(58), ft(16)],
    heightFt: ft(50),
    color: "#5b6067",
  },

  // ── Dining ──────────────────────────────────────────────────────────────
  {
    kind: "dining-6",
    label: "Dining, 6",
    category: "Dining",
    size: [ft(72), ft(38)],
    heightFt: ft(30),
    color: "#c9bda8",
  },
  {
    kind: "dining-8",
    label: "Dining, 8",
    category: "Dining",
    size: [ft(96), ft(42)],
    heightFt: ft(30),
    color: "#c9bda8",
  },
  {
    kind: "dining-round",
    label: 'Round 60"',
    category: "Dining",
    size: [ft(60), ft(60)],
    heightFt: ft(30),
    color: "#c9bda8",
  },
  {
    kind: "bar-stool",
    label: "Bar stool",
    category: "Dining",
    size: [ft(17), ft(17)],
    heightFt: ft(42),
    color: "#c9bda8",
  },

  // ── Kitchen & utility ───────────────────────────────────────────────────
  {
    kind: "fridge",
    label: "Refrigerator",
    category: "Kitchen",
    size: [ft(36), ft(30)],
    heightFt: ft(70),
    color: "#cfd4d8",
  },
  {
    kind: "range",
    label: "Range",
    category: "Kitchen",
    size: [ft(30), ft(26)],
    heightFt: ft(36),
    color: "#cfd4d8",
  },
  {
    kind: "dishwasher",
    label: "Dishwasher",
    category: "Kitchen",
    size: [ft(24), ft(24)],
    heightFt: ft(34),
    color: "#cfd4d8",
  },
  {
    kind: "island",
    label: "Island",
    category: "Kitchen",
    size: [ft(84), ft(42)],
    heightFt: ft(36),
    color: OAK,
  },
  {
    kind: "washer",
    label: "Washer",
    category: "Kitchen",
    size: [ft(27), ft(30)],
    heightFt: ft(38),
    color: "#cfd4d8",
  },
  {
    kind: "dryer",
    label: "Dryer",
    category: "Kitchen",
    size: [ft(27), ft(30)],
    heightFt: ft(38),
    color: "#cfd4d8",
  },

  // ── Bath ────────────────────────────────────────────────────────────────
  {
    kind: "vanity-48",
    label: 'Vanity 48"',
    category: "Bath",
    size: [ft(48), ft(22)],
    heightFt: ft(32),
    color: "#c9bda8",
  },
  {
    kind: "vanity-72",
    label: "Double vanity",
    category: "Bath",
    size: [ft(72), ft(22)],
    heightFt: ft(32),
    color: "#c9bda8",
  },
  {
    kind: "tub",
    label: "Tub",
    category: "Bath",
    size: [ft(60), ft(30)],
    heightFt: ft(22),
    color: "#cfd4d8",
  },
  {
    kind: "shower",
    label: "Shower",
    category: "Bath",
    size: [ft(48), ft(36)],
    heightFt: ft(84),
    color: "#cfd4d8",
  },
  {
    kind: "toilet",
    label: "Toilet",
    category: "Bath",
    size: [ft(28), ft(20)],
    heightFt: ft(30),
    color: "#cfd4d8",
  },

  // ── Work & storage ──────────────────────────────────────────────────────
  {
    kind: "desk",
    label: "Desk",
    category: "Other",
    size: [ft(60), ft(30)],
    heightFt: ft(30),
    color: "#c9bda8",
  },
  {
    kind: "bookcase",
    label: "Bookcase",
    category: "Other",
    size: [ft(36), ft(12)],
    heightFt: ft(72),
    color: "#c9bda8",
  },
  {
    kind: "piano-upright",
    label: "Upright piano",
    category: "Other",
    size: [ft(58), ft(25)],
    heightFt: ft(50),
    color: "#6b5b4c",
  },
  { kind: "console", label: "Console table", category: "Other", size: [ft(48), ft(16)], heightFt: ft(30), color: "#c9bda8" },
  { kind: "sideboard", label: "Sideboard", category: "Other", size: [ft(70), ft(18)], heightFt: ft(32), color: "#c9bda8" },
  { kind: "bench", label: "Bench", category: "Other", size: [ft(48), ft(16)], heightFt: ft(18), color: "#c9bda8" },
  { kind: "hall-tree", label: "Hall tree", category: "Other", size: [ft(40), ft(18)], heightFt: ft(72), color: "#c9bda8" },
  { kind: "wardrobe", label: "Wardrobe", category: "Other", size: [ft(60), ft(24)], heightFt: ft(80), color: "#c9bda8" },
  { kind: "sauna-bench", label: "Sauna bench", category: "Other", size: [ft(72), ft(20)], heightFt: ft(18), color: "#d8c39a" },

  // ── Seating, extended ───────────────────────────────────────────────────
  { kind: "sectional-r", label: "L sectional, mirrored", category: "Seating", size: [ft(85), ft(105)], heightFt: ft(33), color: "#a9b5a0" },
  { kind: "chaise", label: "Chaise", category: "Seating", size: [ft(64), ft(34)], heightFt: ft(33), color: "#a9b5a0" },
  // Large bean bag, Yogibo Max / Big Joe XXL class — 54" across when slumped.
  { kind: "beanbag", label: "Beanbag, large", category: "Seating", size: [ft(54), ft(54)], heightFt: ft(32), color: "#9aa79c" },
  // Freestanding double hammock + stand, Vivere 9 ft class: 106" x 46" x 43".
  // Freestanding matters — a rope-and-hook hammock has no footprint to place.
  { kind: "hammock", label: "Hammock, freestanding", category: "Seating", size: [ft(106), ft(46)], heightFt: ft(43), color: "#bfae90" },
  { kind: "accent-chair", label: "Accent chair", category: "Seating", size: [ft(30), ft(31)], heightFt: ft(30), color: "#a9b5a0" },
  { kind: "pouf", label: "Pouf / ottoman", category: "Seating", size: [ft(26), ft(26)], heightFt: ft(17), color: "#a9b5a0" },
  { kind: "side-table", label: "Side table", category: "Seating", size: [ft(22), ft(22)], heightFt: ft(24), color: "#c9bda8" },
  { kind: "media-console", label: "Media console", category: "Seating", size: [ft(72), ft(18)], heightFt: ft(24), color: "#5b6067" },
  { kind: "floor-lamp", label: "Floor lamp", category: "Seating", size: [ft(16), ft(16)], heightFt: ft(62), color: "#cfcac2" },

  /*
   * Rugs. Flat, at real carpet sizes, and unexpectedly among the most useful
   * entries here: a rug is how a seating zone gets defined, and whether an 8x10
   * still leaves a walkway is exactly the question this app exists to answer.
   */
  { kind: "rug-5x8", label: "Rug 5x8", category: "Rugs", size: [5, 8], heightFt: 0.06, color: "#ded5c4" },
  { kind: "rug-8x10", label: "Rug 8x10", category: "Rugs", size: [8, 10], heightFt: 0.06, color: "#ded5c4" },
  { kind: "rug-9x12", label: "Rug 9x12", category: "Rugs", size: [9, 12], heightFt: 0.06, color: "#ded5c4" },
  { kind: "runner", label: "Runner 2.5x8", category: "Rugs", size: [2.5, 8], heightFt: 0.06, color: "#ded5c4" },

  // ── Dining, extended ────────────────────────────────────────────────────
  { kind: "dining-4", label: "Dining, 4", category: "Dining", size: [ft(48), ft(36)], heightFt: ft(30), color: "#c9bda8" },
  { kind: "dining-10", label: "Dining, 10", category: "Dining", size: [ft(120), ft(42)], heightFt: ft(30), color: "#c9bda8" },
  { kind: "dining-bench", label: "Dining bench", category: "Dining", size: [ft(60), ft(14)], heightFt: ft(18), color: "#c9bda8" },
  { kind: "dining-chair", label: "Dining chair", category: "Dining", size: [ft(19), ft(21)], heightFt: ft(34), color: "#c9bda8" },

  // ── Kitchen, extended ───────────────────────────────────────────────────
  { kind: "peninsula", label: "Peninsula", category: "Kitchen", size: [ft(60), ft(30)], heightFt: ft(36), color: OAK },
  { kind: "cabinet-base", label: "Base cabinets", category: "Kitchen", size: [ft(96), ft(25)], heightFt: ft(36), color: OAK },
  { kind: "cabinet-wall", label: "Wall cabinets", category: "Kitchen", size: [ft(96), ft(13)], heightFt: ft(84), color: OAK },
  { kind: "cabinet-tall", label: "Tall pantry cabinets", category: "Kitchen", size: [ft(36), ft(25)], heightFt: ft(90), color: OAK },
  { kind: "wine-fridge", label: "Wine fridge", category: "Kitchen", size: [ft(24), ft(24)], heightFt: ft(34), color: "#cfd4d8" },
  { kind: "double-oven", label: "Double oven", category: "Kitchen", size: [ft(30), ft(26)], heightFt: ft(50), color: "#cfd4d8" },
  { kind: "stacked-wd", label: "Washer/dryer stacked", category: "Kitchen", size: [ft(27), ft(31)], heightFt: ft(76), color: "#cfd4d8" },

  // ── Beds, extended ──────────────────────────────────────────────────────
  { kind: "bunk", label: "Bunk bed", category: "Beds", size: [ft(42), ft(80)], heightFt: ft(68), color: "#b8c4d4" },
  { kind: "crib", label: "Crib", category: "Beds", size: [ft(30), ft(54)], heightFt: ft(36), color: "#b8c4d4" },
  { kind: "changing-table", label: "Changing table", category: "Beds", size: [ft(36), ft(20)], heightFt: ft(36), color: "#c9bda8" },
  { kind: "chest", label: "Tall chest", category: "Beds", size: [ft(36), ft(20)], heightFt: ft(54), color: "#c9bda8" },

  // ── Play & fitness ──────────────────────────────────────────────────────
  { kind: "pool-table", label: "Pool table 8ft", category: "Play", size: [ft(102), ft(56)], heightFt: ft(32), color: "#7d8271" },
  { kind: "ping-pong", label: "Ping pong", category: "Play", size: [ft(108), ft(60)], heightFt: ft(30), color: "#7d8271" },
  { kind: "treadmill", label: "Treadmill", category: "Play", size: [ft(72), ft(35)], heightFt: ft(58), color: "#5b6067" },
  { kind: "bike", label: "Exercise bike", category: "Play", size: [ft(48), ft(24)], heightFt: ft(60), color: "#5b6067" },
  { kind: "piano-grand", label: "Baby grand", category: "Play", size: [ft(58), ft(60)], heightFt: ft(40), color: "#6b5b4c" },

  /*
   * ── Vehicles ───────────────────────────────────────────────────────────
   *
   * Manufacturer published dimensions, in inches, as [length, width, height].
   * The footprint below is [width, length] because a piece's local X is its
   * width — a car placed at rotation 0 faces along its own Y, so rotating it
   * to line up with the garage wall works the same way as everything else.
   *
   * Width here is the BODY, which is what a plan draws. Mirror-to-mirror is
   * the number that actually decides whether two cars fit side by side, and it
   * is 8 or 9 inches wider a side, so it is noted per entry. Folding mirrors is
   * why the body figure is the more useful default.
   *
   * The 3 ft clearance ring is about right for a car too: a door needs roughly
   * 30 inches to open enough to get out of.
   */
  {
    // 187.0 x 75.6 x 63.9 in. 83.8 in across the mirrors.
    kind: "car-model-y",
    label: "Tesla Model Y",
    category: "Vehicles",
    size: [ft(75.6), ft(187)],
    heightFt: ft(63.9),
    color: "#8e9499",
    roughness: 0.32,
    metalness: 0.55,
  },
  {
    // 2008, the last of the first generation. 188.0 x 77.3 x 70.6 in.
    kind: "car-pilot-2008",
    label: "'08 Honda Pilot",
    category: "Vehicles",
    size: [ft(77.3), ft(188)],
    heightFt: ft(70.6),
    color: "#6f7a83",
    roughness: 0.35,
    metalness: 0.5,
  },
  {
    // 2018, fifth generation SR5. 190.2 x 75.8 x 71.5 in.
    kind: "car-4runner-2018",
    label: "'18 Toyota 4Runner",
    category: "Vehicles",
    size: [ft(75.8), ft(190.2)],
    heightFt: ft(71.5),
    color: "#5c6670",
    roughness: 0.35,
    metalness: 0.5,
  },
  {
    // A mid-size sedan, for testing a third car or a visitor.
    kind: "car-sedan",
    label: "Sedan (mid-size)",
    category: "Vehicles",
    size: [ft(73), ft(192)],
    heightFt: ft(57),
    color: "#9aa2a8",
    roughness: 0.32,
    metalness: 0.55,
  },
  {
    // Crew-cab half-ton, the largest thing likely to want the garage.
    kind: "car-pickup",
    label: "Full-size pickup",
    category: "Vehicles",
    size: [ft(81), ft(232)],
    heightFt: ft(77),
    color: "#5c6670",
    roughness: 0.35,
    metalness: 0.5,
  },


  // ── Outdoor ─────────────────────────────────────────────────────────────
  // Teak is the house's own cladding color; charcoal aluminum, concrete and
  // stainless are the modern deck palette. Grill sizes are a typical 3-burner
  // cart (Weber Genesis class) and a 36 in counter with its hood up.
  { kind: "out-grill", label: "Gas grill", category: "Outdoor", size: [ft(60), ft(26)], heightFt: ft(47), color: "#3a3d40", roughness: 0.4, metalness: 0.5 },
  { kind: "out-grill-island", label: "Outdoor kitchen with grill", category: "Outdoor", size: [ft(96), ft(30)], heightFt: ft(48), color: "#8f8a83" },
  { kind: "out-sofa", label: "Outdoor sofa", category: "Outdoor", size: [ft(84), ft(34)], heightFt: ft(28), color: "#c9c3b6" },
  { kind: "out-lounge-chair", label: "Outdoor lounge chair", category: "Outdoor", size: [ft(32), ft(34)], heightFt: ft(28), color: "#c9c3b6" },
  { kind: "out-sun-lounger", label: "Sun lounger", category: "Outdoor", size: [ft(28), ft(78)], heightFt: ft(32), color: "#d8d3c8" },
  { kind: "out-coffee-table", label: "Concrete coffee table", category: "Outdoor", size: [ft(48), ft(28)], heightFt: ft(15), color: "#b9b5ae" },
  { kind: "out-side-table", label: "Concrete side table", category: "Outdoor", size: [ft(18), ft(18)], heightFt: ft(18), color: "#b9b5ae" },
  { kind: "out-fire-table", label: "Gas fire table", category: "Outdoor", size: [ft(52), ft(32)], heightFt: ft(20), color: "#55585b" },
  { kind: "out-dining-6", label: "Outdoor dining table", category: "Outdoor", size: [ft(84), ft(40)], heightFt: ft(30), color: "#a97a41" },
  { kind: "out-dining-chair", label: "Outdoor dining chair", category: "Outdoor", size: [ft(22), ft(24)], heightFt: ft(32), color: "#c9c3b6" },
  { kind: "out-folding-chair", label: "Wood folding chair", category: "Outdoor", size: [ft(18), ft(20)], heightFt: ft(32), color: "#a97a41" },
  { kind: "out-umbrella", label: "Cantilever umbrella", category: "Outdoor", size: [ft(120), ft(120)], heightFt: ft(102), color: "#d8d3c8" },
  { kind: "out-planter", label: "Tall planter", category: "Outdoor", size: [ft(24), ft(24)], heightFt: ft(48), color: "#9d9891" },
  { kind: "out-hot-tub", label: "Hot tub", category: "Outdoor", size: [ft(90), ft(90)], heightFt: ft(36), color: "#6b5d50" },

  // ── Plants ──────────────────────────────────────────────────────────────
  // Typical nursery sizes. The hanging two are floor-to-hook: set the height
  // to the ceiling and they hang where they would, clear of the floor.
  { kind: "plant-fiddle-leaf", label: "Fiddle-leaf fig", category: "Plants", size: [ft(24), ft(24)], heightFt: ft(72), color: "#3f6b3a" },
  { kind: "plant-bird-of-paradise", label: "Bird of paradise", category: "Plants", size: [ft(36), ft(36)], heightFt: ft(78), color: "#4e7a45" },
  { kind: "plant-palm", label: "Kentia palm", category: "Plants", size: [ft(48), ft(48)], heightFt: ft(84), color: "#4f7a3f" },
  { kind: "plant-olive", label: "Potted olive tree", category: "Plants", size: [ft(30), ft(30)], heightFt: ft(66), color: "#8a9a6e" },
  { kind: "plant-monstera", label: "Monstera", category: "Plants", size: [ft(36), ft(36)], heightFt: ft(36), color: "#3f6b3a" },
  { kind: "plant-peace-lily", label: "Peace lily", category: "Plants", size: [ft(20), ft(20)], heightFt: ft(28), color: "#3f6b3a" },
  { kind: "plant-snake", label: "Snake plant", category: "Plants", size: [ft(14), ft(14)], heightFt: ft(30), color: "#5a7a3e" },
  { kind: "plant-succulents", label: "Succulent bowl", category: "Plants", size: [ft(12), ft(12)], heightFt: ft(8), color: "#7f9a74" },
  { kind: "plant-hanging-pothos", label: "Hanging pothos", category: "Plants", size: [ft(18), ft(18)], heightFt: ft(96), color: "#6a9a4a" },
  { kind: "plant-hanging-fern", label: "Hanging fern", category: "Plants", size: [ft(24), ft(24)], heightFt: ft(96), color: "#7a9e4a" },

  // ── Trees & shrubs ──────────────────────────────────────────────────────
  // Mature sizes, so a tree shows the shade and the space it will take.
  { kind: "garden-aspen", label: "Quaking aspen", category: "Trees & shrubs", size: [8, 8], heightFt: 22, color: "#8fae4f" },
  { kind: "garden-shade-tree", label: "Shade tree", category: "Trees & shrubs", size: [20, 20], heightFt: 25, color: "#5f7d4e" },
  { kind: "garden-japanese-maple", label: "Japanese maple", category: "Trees & shrubs", size: [10, 10], heightFt: 10, color: "#9b3b2c" },
  { kind: "garden-arborvitae", label: "Columnar arborvitae", category: "Trees & shrubs", size: [3, 3], heightFt: 10, color: "#2f5233" },
  { kind: "garden-boxwood", label: "Boxwood", category: "Trees & shrubs", size: [3, 3], heightFt: 3, color: "#3d6b35" },
  { kind: "garden-hydrangea", label: "Hydrangea", category: "Trees & shrubs", size: [4, 4], heightFt: 4, color: "#4f7a3f" },
  { kind: "garden-grass", label: "Ornamental grass", category: "Trees & shrubs", size: [3, 3], heightFt: 4, color: "#8a9a5b" },
  { kind: "garden-vine-trellis", label: "Climbing vine on trellis", category: "Trees & shrubs", size: [ft(36), ft(12)], heightFt: 6, color: "#4f7a3f" },
  { kind: "garden-raised-bed", label: "Raised garden bed", category: "Trees & shrubs", size: [ft(96), ft(48)], heightFt: 2, color: "#6f8f4a" },

  {
    kind: "box",
    label: "Blank box",
    category: "Other",
    size: [3, 3],
    heightFt: 3,
    color: "#b0b0b0",
  },
];

export const CATALOGUE_BY_KIND = new Map(CATALOGUE.map((c) => [c.kind, c]));

export const CATEGORIES = [...new Set(CATALOGUE.map((c) => c.category))];

/**
 * Clearance a piece wants around it, feet.
 *
 * 3 ft is the common residential walkway figure (IRC uses 36" for a hall), and
 * showing it is most of the value of placing furniture at all: a bed that fits
 * but leaves 14" to the wall does not really fit.
 */
export const CLEARANCE_FT = 3;
