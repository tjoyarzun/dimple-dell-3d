/**
 * Outdoor landings that sit between the floors.
 *
 * Deck is read off each plan sheet and placed at that sheet's floor, which is
 * right for every deck but this one. The landing outside D101A is drawn on
 * A102, so it was placed at L2 — 4.29 ft above the door's sill, spanning the
 * doorway at head height with nothing under the threshold.
 *
 * Each entry states the landing's outline as the sheet bounds it, and clears
 * whatever deck was read inside that outline at the level's own height.
 */
export interface LandingPad {
  id: string;
  /** Level the deck was read on, and the one `offsetFt` is relative to. */
  level: string;
  /** Plan polygon, feet: the landing, and the deck it replaces. */
  outline: [number, number][];
  /** Walking surface relative to `level`, feet. */
  offsetFt: number;
  because: string;
}

export const LANDING_PADS: LandingPad[] = [
  /*
   * Outside D101A: where S5 comes down from the east and S2 comes up from the
   * north. A201 dimensions it 4.2865 ft below the SECOND LEVEL datum (printed
   * 4'-3 1/2"), and the door jamb's foot, the slab's top and the head of the
   * wall carrying it all read within an inch of that. See undrawn-doors.ts.
   *
   * The outline is the walls' own faces, in the stairwell's frame (s east
   * along the stair, t north across it, inches): west, the door's threshold
   * line (A-FLOR, s 107.6) and, north of the stairwell, S2's west wall
   * (S-FNDN, s 77.6) above the foundation wall at t 75.9; east, S5's first
   * riser (s 151.6) and then the foundation wall (S-FNDN, s 153.6) north of
   * t 21; south, the retaining wall's face (t -17); north, S2's top riser
   * (t 116), which A102 also draws as a floor edge.
   *
   * It used to stop at the door's north jamb (t 66.1), 4 ft short of S2. A201's
   * east elevation draws the landing as one line, 11.28 ft long at -4.278, from
   * the retaining wall to the wall at S2's head (that wall rising 42" above it),
   * and nothing on either plan divides it.
   */
  {
    id: "PAD-D101A",
    level: "L2",
    outline: [
      [-523.097, 276.327],
      [-519.658, 275.055],
      [-518.559, 278.025],
      [-518.403, 277.968],
      [-515.656, 285.392],
      [-521.596, 287.59],
      [-522.756, 284.456],
      [-520.411, 283.588],
    ],
    offsetFt: -4.2865,
    because: "A201: landing 4.2865 ft below SECOND LEVEL, at D101A's sill and S2's head.",
  },
];
