/**
 * What the sections and elevations say about a stair that its plan cannot.
 *
 * A plan draws a stair as a ladder of lines and nothing else: no heights, and
 * no way to tell from the lines alone whether each one is a tread or a riser.
 * `assembleStairs` therefore guesses — every line a tread, plus one riser per
 * flight — and for stairs no other sheet speaks to, the guess stands.
 *
 * Where another sheet DOES speak to a stair, the guess is replaced by what it
 * says, and the stair is assembled from these facts instead. Each entry records
 * the measurement, not a preference. The outline selects the stair's lines from
 * both plan sheets; `foot` says where it starts, because the main stair's top
 * flight ends directly above its bottom step and proximity alone cannot tell
 * the foot from the head.
 *
 * Plan coordinates, feet.
 */
export interface StairFact {
  /** The stair id it replaces, so ids stay stable across rebuilds. */
  stairId: string;
  /** Plan polygon containing every drawn line of this stair, on both sheets. */
  outline: [number, number][];
  /** A point at the foot of the climb. */
  foot: [number, number];
  /** Level the heights below are measured from. */
  level: string;
  /** Walking surface at the foot, feet relative to `level`. */
  bottomFt: number;
  /** Walking surface at the head, feet relative to `level`. */
  topFt: number;
  /** Risers foot to head, where a sheet states them. Checked, not assumed. */
  risers?: number;
  /** True when it carries you between the two floors. */
  spansLevels: boolean;
  /** The measurement. */
  because: string;
}

export const STAIR_FACTS: StairFact[] = [
  /*
   * S1 — the main stair. A U that turns twice, each turn a single step and a
   * landing, which is the part the plan-only reading dropped: a turning step is
   * a run of two lines, and runs under three were discarded as noise. With them
   * gone the stair came out as 16 risers of 8 1/4", above any code maximum.
   *
   * EVERY DRAWN LINE IS A RISER. A303 Section 5 cuts across both flights: tread
   * tops repeat every 7.333" (a 5.83" gap plus a 1.5" tread), so 132" / 7.333"
   * is 18 risers, and the plans draw exactly 18 lines — 2 + 7 + 2 + 7, the
   * south flight's last line being the riser onto the east landing.
   *
   * A second, independent check: D101A opens off the upper landing, and A201
   * dimensions its sill 6.7135 ft above L1. Eleven risers of 7.333" is 6.722 ft.
   */
  {
    stairId: "S1",
    outline: [
      [-534.72, 280.36],
      [-523.777, 276.313],
      [-521.118, 283.503],
      [-532.06, 287.551],
    ],
    foot: [-531.764, 283.665],
    level: "L1",
    bottomFt: 0,
    topFt: 11,
    risers: 18,
    spansLevels: true,
    because:
      "A303 Section 5: tread tops every 7.333 in, 18 risers over 11 ft; plans draw 2+7+2+7 lines. " +
      "D101A's A201 sill (6.7135 ft) is the 11th riser (6.722 ft).",
  },
  /*
   * S2 — the site stair from the back yard up to the landing outside D101A.
   *
   * ONE straight flight of 15 lines, 11" apart (A101's "12'-10""): A101 draws
   * lines 1-10, A102 lines 8-15. Read plainly it became two flights to L2 with
   * an invented landing between them, 4.3 ft above the landing it really
   * reaches. A102 labels it DN from the south, so it climbs south.
   *
   * A301 Section 1 cuts it (plan t = 11.71 ft) and states the rest: tread tops
   * every 0.4813 ft from -10.538 down the sheet, the cut tread at -5.725, and
   * grade at its foot drawn at -11.5. From -11.5 the 12th riser is -5.729 and
   * the 15th is -4.284 — the D101A landing, -4.2865. The cheek walls in that
   * section stand 41.9" above the nosing line: A301's "42" MIN. FROM TOE OF
   * STAIR SLOPE".
   */
  {
    stairId: "S2",
    outline: [
      [-522.508, 286.95],
      [-517.819, 285.215],
      [-512.615, 299.283],
      [-517.304, 301.018],
    ],
    foot: [-515.407, 299.517],
    level: "L1",
    bottomFt: -0.5,
    topFt: 6.7135,
    risers: 15,
    spansLevels: false,
    because:
      "A301 Section 1: tread tops every 0.4813 ft, cut tread -5.725, grade -11.5 — 15 risers to the " +
      "D101A landing (-4.2865); the plans draw 15 lines, 1-10 on A101 and 8-15 on A102.",
  },
  /*
   * S5 — the site stair down to the east entrance. A102 labels it DN from the
   * east, so it descends WEST onto the landing outside D101A, and A201
   * dimensions that landing 4.2865 ft below the SECOND LEVEL datum. Its top is
   * the deck it starts from, which A102 draws at L2.
   *
   * The riser count is the drawing's own convention, read off S1: eight lines,
   * eight risers. No section cuts this stair, so that is the one inference here.
   */
  {
    stairId: "S5",
    outline: [
      [-520.318, 274.855],
      [-512.893, 272.109],
      [-511.563, 275.704],
      [-518.988, 278.451],
    ],
    foot: [-519.146, 276.439],
    level: "L2",
    bottomFt: -4.2865,
    topFt: 0,
    spansLevels: false,
    because:
      "A201 dimensions the landing at its foot 4.2865 ft below L2; A102 draws its head on the L2 deck, labelled DN.",
  },
];
