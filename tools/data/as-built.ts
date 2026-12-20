/**
 * What was built differently from the drawings, by decision on site.
 *
 * Everything else in the model is read off the DWG set. These are changes the
 * contractor made after it was issued, as Tommy reported them with site
 * photos. They live here, not in the model, so a rebuild from the drawings
 * applies them again rather than quietly reverting them; each says what
 * changed and on whose word.
 *
 * Plan coordinates, feet. Every wall match must find exactly one wall, so a
 * reissued drawing that moves one fails the build instead of skipping it.
 */
export interface Move {
  levels: string[];
  from: [number, number];
  to: [number, number];
  /** How close a wall end must be to `from`, feet. Default 0.5. */
  withinFt?: number;
}

export interface AsBuilt {
  id: string;
  /** When it was reported. */
  reported: string;
  because: string;
  /** Walls that are gone: on `level`, the one whose midpoint is within 1 ft of `near`. */
  remove?: { level: string; near: [number, number] }[];
  /** Corners that moved: on each level, every wall end within `withinFt` of `from` now ends at `to`. */
  move?: Move | Move[];
  /** Walls that are new, added after the removals and moves. */
  add?: {
    level: string;
    from: [number, number];
    to: [number, number];
    thicknessFt: number;
    kind: string;
    /** Openings by schedule size, `offsetFt` from `from`. */
    openings?: { ref: string; offsetFt: number }[];
  }[];
  /**
   * A stair rebuilt: its riser lines, flight by flight, bottom first, replacing
   * what the plans draw. Heights still come from the stair's fact. A flight
   * under the floor above is `coveredAbove`, so that floor is not cut over it.
   */
  stair?: {
    stairId: string;
    flights: { risers: [number, number, number, number][]; coveredAbove?: boolean }[];
    /**
     * A landing the risers cannot describe — a half turn, whose depth is the
     * room's, not the stair's — at the top of flight `afterFlight` (0-based).
     * Emitted as a landing pad.
     */
    landing?: { afterFlight: number; outline: [number, number][] };
  };
  /** Railings gone (the one whose midpoint is within 0.1 ft of `near`) and added. */
  railings?: {
    remove?: { level: string; near: [number, number] }[];
    add?: { level: string; a: [number, number]; b: [number, number] }[];
  };
  /** Rooms of the A501 schedule that no longer exist, by number. */
  removeRooms?: string[];
  /** Floor the moved corner adds, on each level: added to that level's slab. */
  floor?: { levels: string[]; outline: [number, number][] };
  /** Driveway paving added at the driveway's level, then trimmed off floor and deck like the rest. */
  pave?: [number, number][];
}

export const AS_BUILT: AsBuilt[] = [
  /*
   * South of the garage, between the driveway and the pad in front of the
   * garage door. A102 draws four 3 ft concrete walls zigzagging across it with
   * an unpaved strip between them, about 6 by 17 ft. The contractor made it one
   * flat pad instead. The ADU stair beside it, its walls and rails, are as drawn.
   */
  {
    id: "garage-apron",
    reported: "2026-10-11",
    because:
      "Contractor's call on site: no walls or gap between the driveway and the garage pad; all flat.",
    remove: [
      { level: "L2", near: [-555.75, 258.25] },
      { level: "L2", near: [-549.5, 257.5] },
      { level: "L2", near: [-546.75, 261.4] },
      { level: "L2", near: [-550.45, 260.6] },
    ],
    // From the ADU stair's head (x -561.5) to the walkway at the pad's east
    // edge (x -542.5), overlapping the driveway south and the garage north;
    // the overlap is trimmed off the garage floor and the decks.
    pave: [
      [-561.5, 254],
      [-542.5, 254],
      [-542.5, 266],
      [-561.5, 266],
    ],
  },
  /*
   * The west facade, where the wing's south-west wall (80 deg) meets the main
   * block's north-west wall (70 deg). A102 stops the south-west wall 1.2 ft
   * inside the north-west wall's line, leaving a step-in notch two storeys
   * tall. It was built angled further out, pivoting on its south end, so its
   * north end meets the north-west wall's corner: one continuous wall with a
   * slight angle where the two meet. The wall that ran east from the old
   * corner (L2) follows it there.
   */
  {
    id: "west-notch",
    reported: "2026-10-11",
    because:
      "Built continuous: the south-west wall angled out to meet the north-west wall, no step-in notch.",
    move: { levels: ["L1", "L2"], from: [-570.08, 301.46], to: [-571.02, 302.25] },
    // Between the old wall line and the new one, out to the new outer face.
    floor: {
      levels: ["L1", "L2"],
      outline: [
        [-572.31, 288.83],
        [-572.57, 288.85],
        [-571.28, 302.27],
        [-570.08, 301.46],
      ],
    },
  },
  /*
   * The main stair, rebuilt by the builder (Rev C). Same direction of travel
   * as the permit set's U (down from the main floor you go east, turn at
   * D101A, come back west) but the flights swapped sides, and the bottom no
   * longer turns:
   *
   *   - Upper flight, 7 risers, along the SOUTH side: from the main floor
   *     where storage 215 was, down east to the entrance landing. STOR. 215
   *     and its door are gone; its floor is the top landing.
   *   - The entrance landing at D101A stays at the 11th riser, 6.722 ft.
   *   - Lower flight, 11 risers, straight down west along the NORTH side, no
   *     corner landing. Its bottom riser is on the old D101B wall line, so
   *     that wall and D101B are gone and the stair lands in the basement hall.
   *     The coat closet south of the hall gave up 16 in to widen the landing:
   *     its east wall moved west, and a stub of the old wall still closes the
   *     stairwell's south-west corner.
   *
   * Treads 10 in, flight bands and the landing as the permit set drew them.
   * The lower flight's first three treads and the step after them are under
   * the top landing, so they are their own `coveredAbove` flight.
   */
  {
    id: "main-stair-rev-c",
    reported: "2026-12-19",
    because:
      "Builder's Rev C main stair, confirmed by Tommy against a mockup: flights swapped, STOR. 215, " +
      "D101B and the bottom corner landing removed, closet wall moved 16 in for the bottom landing.",
    remove: [
      { level: "L1", near: [-533.552, 283.907] }, // the stairwell's west wall, with D101B
      { level: "L2", near: [-531.536, 280.589] }, // STOR. 215, east wall
      { level: "L2", near: [-532.616, 282.797] }, // STOR. 215, north wall and its door
      { level: "L1", near: [-536.141, 285.095] }, // coat closet, north wall: rebuilt shorter below
    ],
    move: [
      { levels: ["L1"], from: [-534.469, 281.428], to: [-535.719, 281.89], withinFt: 0.2 }, // coat closet, south wall's east end
    ],
    add: [
      // What is left of the west wall: the stairwell's south-west corner.
      {
        level: "L1",
        from: [-534.943, 280.147],
        to: [-534.469, 281.428],
        thicknessFt: 0.5219,
        kind: "exterior-2x6",
      },
      // The coat closet's east wall, 16 in west of the old one.
      {
        level: "L1",
        from: [-535.719, 281.89],
        to: [-534.727, 284.572],
        thicknessFt: 0.2917,
        kind: "interior-2x4",
      },
      // Its north wall, 16 in shorter. The drawn 48 in door no longer fits where
      // it was (9 in from the west end), so it is centred: about 2 in either
      // side. The real door size is the builder's; this is a placeholder.
      {
        level: "L1",
        from: [-538.806, 286.081],
        to: [-534.727, 284.572],
        thicknessFt: 0.2917,
        kind: "interior-2x4",
        openings: [{ ref: "D-48x84", offsetFt: 0.1745 }],
      },
    ],
    stair: {
      stairId: "S1",
      flights: [
        {
          coveredAbove: true,
          risers: [
            [-533.245, 284.346, -532.146, 287.316],
            [-532.463, 284.057, -531.365, 287.027],
            [-531.682, 283.768, -530.583, 286.738],
            [-530.9, 283.479, -529.802, 286.449],
          ],
        },
        {
          risers: [
            [-530.119, 283.19, -529.02, 286.16],
            [-529.337, 282.901, -528.239, 285.871],
            [-528.556, 282.612, -527.457, 285.582],
            [-527.774, 282.323, -526.675, 285.293],
            [-526.992, 282.033, -525.894, 285.003],
            [-526.211, 281.744, -525.112, 284.714],
            [-525.429, 281.455, -524.331, 284.425],
          ],
        },
        {
          risers: [
            [-525.912, 280.39, -526.895, 277.733],
            [-526.694, 280.679, -527.677, 278.022],
            [-527.475, 280.968, -528.458, 278.311],
            [-528.257, 281.257, -529.24, 278.6],
            [-529.039, 281.546, -530.022, 278.889],
            [-529.82, 281.835, -530.803, 279.178],
            [-530.602, 282.125, -531.585, 279.467],
          ],
        },
      ],
      // The entrance landing, wall to wall: from the upper flight's first riser
      // to the east wall, and across both flights.
      landing: {
        afterFlight: 1,
        outline: [
          [-526.953, 277.576],
          [-523.749, 276.391],
          [-521.233, 283.191],
          [-524.438, 284.376],
        ],
      },
    },
    // STOR. 215 is gone with its walls; its floor is now the top of the stair.
    removeRooms: ["215"],
    railings: {
      remove: [
        { level: "L1", near: [-533.652, 282.409] }, // along the old bottom corner landing
        { level: "L1", near: [-531.568, 279.461] }, // the old lower flight's wall rail, twice
        { level: "L1", near: [-531.488, 279.609] },
        { level: "L1", near: [-530.488, 282.793] }, // across the old west turn, now between the flights
        /*
         * The main floor's guards along the old upper flight, which ran on the
         * north side. Now they sit flat at L2 and run 5 ft out over the open
         * stairwell. L1's divider rails (t 18 and 30) already rake with both
         * new flights. The three parallel rails are 0.7-0.8" apart, so the
         * outer two are matched just outboard and the middle one last.
         */
        { level: "L2", near: [-527.92, 282.168] }, // divider, south line
        { level: "L2", near: [-527.839, 282.386] }, // divider, north line
        { level: "L2", near: [-527.881, 282.273] }, // divider, middle line
        { level: "L2", near: [-528.228, 281.335] }, // along the upper flight's north edge
        { level: "L2", near: [-525.441, 280.793] }, // across the divider's east end, 4 ft over the landing
      ],
      // A guard on the main floor where its top landing drops to the lower flight.
      add: [{ level: "L2", a: [-530.197, 283.219], b: [-529.127, 286.111] }],
    },
  },
];
