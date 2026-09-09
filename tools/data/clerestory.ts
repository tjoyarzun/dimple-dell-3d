/**
 * Openings the floor plans do not draw.
 *
 * A101/A102 cut at about 4 ft, so a window whose sill is 15 or 19 ft up simply
 * is not on them — there is no `A-GLAZ` block to find. The whole plan
 * vocabulary is 21 window families and none is the size of either high window
 * the schedule lists. So these are placed by hand, and each entry records the
 * evidence rather than a preference.
 *
 * Sizes and sills are NOT repeated here. `sillFor` already looks a placement up
 * in the A501 schedule by its dimensions, so a 7'-0" x 2'-0" window resolves to
 * mark ZA and inherits its 18'-9" sill from the sheet.
 */
export interface ClerestoryPlacement {
  /**
   * Wall to cut it into, by id — or omitted, when `centredOn` names an opening
   * and the wall holding THAT is the wall.
   *
   * Wall ids are positional (`W-L2-###` by detection order), so they move
   * whenever wall detection changes. They did: adding the glass wall in front
   * of the kitchen renumbered the L2 walls and the transoms below lost theirs.
   * An entry tied to a door is better off naming the door.
   */
  wallId?: string;
  /** A501 mark, for the record. */
  mark: string;
  widthFt: number;
  heightFt: number;
  /** Block-name style type string, so it reads like any other opening. */
  type: string;
  /**
   * Place it relative to another opening in the same wall, rather than centred.
   *
   * A transom belongs to the door under it, not to the wall, so its position
   * has to move when the door does. `shiftFt` is measured centre to centre,
   * positive toward the wall's `end`.
   */
  centredOn?: { ref: string; shiftFt: number };
  /**
   * Sill to use INSTEAD of the A501 row for this size.
   *
   * Only where the schedule and the drawing cannot both be right. Requires a
   * reason in `because` — this is the one field here that overrides the sheet.
   */
  sillFt?: number;
  /** Why this wall and not another. */
  because: string;
}

export const CLERESTORY: ClerestoryPlacement[] = [
  /*
   * The three transoms over the living room's 12 ft bi-fold.
   *
   * Tommy asked for "windows above the rear large sliding door" and the sheets
   * agree, in two independent ways.
   *
   * A202's rear elevation tags a mark at view x 19.8, 24.2 and 28.8, all at
   * y 11.0, while the D202 door tag sits at 23.8 — so all three fall inside the
   * door's 17.8 to 29.8 span and above its 8'-4" head. The tags read L, N, L.
   * Tag y is the element centre plus a consistent 0.2 ft, checked against
   * several windows of known sill and height, and mark L's 8'-7" sill puts its
   * centre at 10.83, which matches.
   *
   * Independently, A202 carries `Fixed - 36_ x 54_` twice and `Fixed - 64_ x 54_`
   * once — 3'-0" x 4'-6" is mark L and 5'-4" x 4'-6" is mark N — and NEITHER
   * block appears on A101 or A102 at all. The plans cut at about 4 ft, so a
   * window with an 8'-7" sill simply is not on them, which is the same reason
   * mark B is placed by hand here.
   *
   * The bay widths corroborate the whole composition: below these, at L1, the
   * elevation stacks 3'-0" windows at the outer two x positions and 5'-4" ones
   * at the middle, so the rear wall is a deliberate 3 / 5'-4" / 3 three-bay
   * arrangement, and 3 + 5.333 + 3 = 11.333 leaves exactly 8" of jamb and
   * mullion across a 12 ft opening.
   */
  {
    mark: "L",
    widthFt: 3,
    heightFt: 4.5,
    type: "Fixed - 36_ x 54_",
    centredOn: { ref: "D-144x100", shiftFt: -4.3333 },
    because:
      "Mark L, 3'-0\" x 4'-6\" at an 8'-7\" sill, head 13.08 ft, over the 8'-4\" head of the " +
      "D202 bi-fold in this wall. A202 tags an L at view x 19.8 and another at 28.8, both " +
      "inside the door's span, and the sheet carries the `Fixed - 36_ x 54_` block twice with " +
      "no copy on either floor plan. Shifted 4'-4\" from the door's centre, which is half the " +
      '5\'-4" middle transom plus a 2" mullion plus half its own width.',
  },
  {
    mark: "N",
    widthFt: 5.3333,
    heightFt: 4.5,
    type: "Fixed - 64_ x 54_",
    centredOn: { ref: "D-144x100", shiftFt: 0 },
    /*
     * A501 says N's sill is 3'-7". It cannot be, HERE.
     *
     * A 4'-6" window at a 3'-7" sill spans 3.58 to 8.08 ft, straight through
     * the bi-fold below it, whose head is at 8.33 ft — the two would occupy the
     * same hole. A202 also puts the N tag at the same y as the two L tags
     * either side of it, so the drawing has all three heads in one line. Taking
     * L's 8'-7" makes the band level and clears the door.
     *
     * The schedule and the elevation disagree and only one of them can be
     * built; this is recorded rather than silently resolved.
     */
    sillFt: 8.5833,
    because:
      "Mark N, 5'-4\" x 4'-6\", the middle transom of three over the D202 bi-fold. A202 tags " +
      "it at view x 24.2 against the door tag's 23.8, and carries one `Fixed - 64_ x 54_` " +
      "block with no copy on either floor plan. SILL OVERRIDDEN from A501's 3'-7\" to mark " +
      "L's 8'-7\": at 3'-7\" it would run through the bi-fold beneath it.",
  },
  {
    mark: "L",
    widthFt: 3,
    heightFt: 4.5,
    type: "Fixed - 36_ x 54_",
    centredOn: { ref: "D-144x100", shiftFt: 4.3333 },
    because: "The second of the pair — see the first mark L entry above.",
  },
  {
    wallId: "W-L2-529x278-160",
    mark: "B",
    widthFt: 10.75,
    heightFt: 5,
    type: "Fixed - 129_ x 60_",
    because:
      "Mark B, 10'-9\" x 5'-0\" at a 15'-10 3/4\" sill, head 20.90 ft. The HEIGHT proves it is " +
      "on the tower: every other roof plane tops out at 14.33 ft, so no other wall in the " +
      "building has a soffit anywhere near 20.9. THE FACE IS TOMMY'S — SSW, toward the street. " +
      "An earlier version reasoned it onto the NNE face purely by elimination once ZA had " +
      "taken this one, which was a chain of inference resting on a guess. This wall is " +
      '12.51 ft, giving 10.5" jambs, and its soffit of 22.58 ft clears the head by 1.68 ft.',
  },
];

/*
 * NOT placed: mark ZA, the louvered stairwell vent.
 *
 * A501 has it as 7'-0" x 2'-0", sill 18'-9". Tommy says it is on the EAST face of the tower,
 * and A201 agrees — its tag sits at view x 80.8, which falls inside the near (ESE) face's
 * 77.2..81.6 range, and "near" is right because the viewer of that elevation stands on the
 * ESE side.
 *
 * But the east face cannot hold it. The tower's two ESE walls are 4.46 ft and 5.17 ft, split
 * by a real 2.4 ft jog in the facade — and that is not an extraction artifact: the raw A-WALL
 * face lines there measure 5.00, 4.88, 4.83, 4.82 and 4.79 ft, so the wall really is about
 * 5 ft in the drawing.
 *
 * Two independent sources agree on the FACE and a third contradicts the WIDTH, so one of the
 * numbers is wrong and it is not one this file can decide. It is left unplaced rather than
 * narrowed to fit, because inventing a width would make the model agree with itself while
 * disagreeing with the schedule the house is built from.
 */
