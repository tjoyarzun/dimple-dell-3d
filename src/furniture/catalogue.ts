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
}

/** Inches to feet, for legibility in the table below. */
const ft = (inches: number): number => Number((inches * IN).toFixed(4));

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
    color: "#c9bda8",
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
