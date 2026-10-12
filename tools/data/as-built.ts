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
export interface AsBuilt {
  id: string;
  /** When it was reported. */
  reported: string;
  because: string;
  /** Walls that are gone: on `level`, the one whose midpoint is within 1 ft of `near`. */
  remove?: { level: string; near: [number, number] }[];
  /** A corner that moved: on each level, every wall end within 0.5 ft of `from` now ends at `to`. */
  move?: { levels: string[]; from: [number, number]; to: [number, number] };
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
];
