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
    mark: "ZA",
    widthFt: 7,
    heightFt: 2,
    type: "Metal Louvered Window System - 84_ x 24_",
    because:
      "The tower's stairwell vent: A501 lists mark ZA once, 7'-0\" x 2'-0\", sill 18'-9\", " +
      "motorised insulated blades. THE FACE IS TOMMY'S, not derived — he can see the house. " +
      "A201 tags ZA at view x 80.8, height 20.07 ft, which matches its centre at 19.75 and " +
      "falls inside the tower's projected range, so the tower is certain; but the elevation " +
      "cannot say WHICH face, because the two faces it could be are at different depths and " +
      "an elevation collapses depth. An earlier attempt put it on the 7.2 ft WNW face purely " +
      "because the width fit, which left 1.2\" of jamb a side and was the wrong side. " +
      "W-L2-018 looks SSW toward the street, is 12.5 ft, and its soffit is 22.6 ft, so a " +
      "20.75 ft head clears by 1.8 ft.",
  },
  {
    wallId: "W-L2-022",
    mark: "B",
    widthFt: 10.75,
    heightFt: 5,
    type: "Fixed - 129_ x 60_",
    because:
      "Mark B, 10'-9\" x 5'-0\" at a 15'-10 3/4\" sill, so its head is 20.90 ft. That height " +
      "is what places it: every roof plane except the tower tops out at 14.33 ft, so no other " +
      "wall in the building has a soffit anywhere near 20.9 ft. It has to be a tower wall. " +
      "Only two tower walls exceed 10.75 ft plus jambs — the 12.5 ft SSW face and the 17.4 ft " +
      "NNE one — and ZA takes the first. So B is W-L2-022 by elimination, not by preference. " +
      "Its soffit is 21.9 ft, clearing the 20.90 ft head by 1.0 ft. The existing door low on " +
      "the same wall is no conflict at 15'-10 3/4\".",
  },
];
