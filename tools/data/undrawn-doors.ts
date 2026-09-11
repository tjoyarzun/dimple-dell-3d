/**
 * Doors the schedule and the plans both name, but the DWG never draws.
 *
 * `readPlacements` finds a door by its block (`INSERT`), so a door with no
 * block cannot be found however carefully the sheets are parsed. D101A is the
 * clear case, and the measurement that identifies it is worth keeping: on
 * A101/A102 every one of the 42 `A-DOOR-IDEN` tags sits 0.49-1.50 ft from its
 * door block, and D101A's sits 12.09 ft from the nearest one. It is not a tag
 * placed loosely; it is a tag with nothing to point at.
 *
 * This is the same category as `clerestory.ts` — an opening the drawing states
 * but does not draw — and it is kept separate only because a door needs an
 * explicit wall, offset and sill, where a clerestory window is centred and
 * inherits its sill from A501.
 *
 * Each entry records the evidence, not a preference.
 */
export interface UndrawnDoor {
  /** A501 schedule mark. */
  mark: string;
  /** Wall to cut it into. Ids are coordinate-derived and stable. */
  wallId: string;
  /** Existing opening spec to reference — openings are keyed by SIZE. */
  ref: string;
  /** Feet from the wall's `start` to the door's near edge. */
  offsetFt: number;
  /**
   * Sill for THIS placement, feet above the host wall's floor.
   *
   * Carried on the placement, not the type: `D-36x84` is shared with two other
   * 3'-0" x 7'-0" doors that sit on their floors at 0. See `OpeningRef.sill`.
   */
  sillFt: number;
  /** Why this wall, this offset and this sill. */
  because: string;
}

export const UNDRAWN_DOORS: UndrawnDoor[] = [
  /*
   * D101A — the east entrance, off the landing at the head of the exterior
   * stair. Four sources, none of which needed interpreting.
   *
   * WHICH WALL AND WHERE. A102 draws the doorway as a gap in the wall rather
   * than as a block. Projected onto W-L1-522x280-070's centreline, SEVEN
   * A-WALL face lines end at t = 4.4542 and seven resume at t = 7.4542, with
   * zero spread in either group — a 3.0000 ft gap, which is D101A's scheduled
   * width to four decimal places. The D101A tag projects to t = 5.20, inside
   * that gap. A101 shows the same run continuous (t 0.33..8.27, no gap),
   * which is right: A101 cuts near 4 ft above L1's floor, i.e. below this
   * door's sill, so the wall there is solid.
   *
   * WHAT HEIGHT. A201 dimensions it directly — a DIMENSION entity measuring
   * 4.2865 ft from the SECOND LEVEL datum (dimA at +0.005 ft) down to the
   * landing (dimB at -4.281 ft); the sheet prints it as 4'-3 1/2". Three bits
   * of independent linework agree within an inch: the door jamb's foot at
   * -4.278, the landing slab's top at -4.278, and the head of the wall
   * carrying the landing at -4.333. A201's vertical scale is exact and
   * checkable — the SECOND LEVEL and FIRST LEVEL datum lines are 132.0 units
   * apart for an 11 ft span, giving 12 units per foot, and on that scale the
   * T.O. FOOTING line reads -12.333 ft against the sheet's -12'-4".
   *
   * So the sill is 4.2865 ft below L2, which is 11 - 4.2865 = 6.7135 ft above
   * L1's floor, and the head is 13.7135 — 2.7135 ft above L2's floor.
   *
   * WHAT IS STILL MISSING. Only the lower 4.29 ft of this door has a wall to
   * be cut into. `wallShape` clamps the hole to its wall, so W-L1-522x280-070
   * holds 6.7135..10.98 and the remaining 2.71 ft needs an L2 wall spanning
   * the same gap — which does not exist, because wall detection correctly
   * refused to bridge a 3 ft opening. Synthesising that header wall is the
   * "host walls for orphan doors" work, not this entry's job.
   *
   * The door renders unglazed. A501 calls it SINGLE - SWINGING FULL-LITE with
   * tempered glass, but `glazed` lives on the size-keyed type and `D-36x84`
   * matches three A501 rows (D101A, D115 exterior; D217B interior), so
   * glazing it here would put glass in an interior fire-rated door too. An
   * unglazed opening is the honest reading — door leaves are not modelled.
   */
  {
    mark: "D101A",
    wallId: "W-L1-522x280-070",
    ref: "D-36x84",
    offsetFt: 4.4542,
    sillFt: 6.7135,
    because:
      "A102 draws a 3.0000 ft gap (7 face lines, zero spread) at t 4.4542..7.4542 with the " +
      "D101A tag inside it; A201 dimensions the landing 4.2865 ft below the SECOND LEVEL datum.",
  },
];
