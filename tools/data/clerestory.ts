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
    wallId: "W-L2-009",
    mark: "ZA",
    widthFt: 7,
    heightFt: 2,
    type: "Metal Louvered Window System - 84_ x 24_",
    because:
      "The tower's stairwell vent. A501 lists mark ZA once — 7'-0\" x 2'-0\", sill " +
      "18'-9\", motorised insulated blades. A201 tags it at view x 80.8, height 20.07 ft, " +
      "which matches ZA's centre at 19.75 and falls inside the tower's projected range of " +
      "74.9 to 87.3. Of the tower's walls seen face-on in that view, W-L2-003 is only 4.5 ft " +
      "and cannot hold a 7 ft window, and W-L2-007 is interior; W-L2-009 is exterior, 7.2 ft, " +
      "and its soffit is 22.2 ft, so a 20.75 ft head clears by 1.45 ft. It already carries a " +
      "door and a louvre at low sills, which is no conflict — this one is 18'-9\" up.",
  },
];
