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
  /** Wall to cut it into. */
  wallId: string;
  /** A501 mark, for the record. */
  mark: string;
  widthFt: number;
  heightFt: number;
  /** Block-name style type string, so it reads like any other opening. */
  type: string;
  /** Why this wall and not another. */
  because: string;
}

export const CLERESTORY: ClerestoryPlacement[] = [
  {
    wallId: "W-L2-018",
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
      "12.51 ft, giving 10.5\" jambs, and its soffit of 22.58 ft clears the head by 1.68 ft.",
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
