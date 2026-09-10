/**
 * Sills the A501 schedule defers to the elevations for.
 *
 * Two window marks say `<varies>` on the sheet — A and W — with the comment
 * "SEE ELEVATIONS FOR SILL HEIGHTS". The schedule transcription keeps that
 * faithfully as `sill: null`, because it is what the sheet says. But a null
 * sill means `wallShape` punches no hole and `buildGlazing` adds no glass, so a
 * placed window with one is simply **invisible**: it is in the model, it
 * cross-checks against the schedule, and nothing renders. Four placements were
 * in that state.
 *
 * This file is where the elevation's answer goes. It does not edit the
 * schedule — the schedule stays what A501 prints, and a reader comparing the
 * two can see that the drawing set carries the number in a different place.
 *
 * ## Why entries are qualified by wall
 *
 * A mark can have more than one sill, which is exactly why the sheet defers.
 * Mark W is five units and the elevations put them at two heights: three at
 * 13'-11 7/8" and two at 5'-4". So an entry may name the wall it applies to,
 * and an unqualified entry applies to every placement of that mark.
 *
 * Every entry needs `because`, naming the sheet and the dimension string it
 * was read from. A sill invented here would look entirely plausible and put a
 * window at the wrong height on a drawing nobody would re-check.
 */
export interface ElevationSill {
  /** A501 mark whose row says `<varies>`. */
  mark: string;
  /** Opening type id, as `typeId` builds it — the size this applies to. */
  typeId: string;
  /** Wall id, when the mark's placements do not all share one sill. */
  wallId?: string;
  sillFt: number;
  /** The sheet and the dimension string. */
  because: string;
}

export const ELEVATION_SILLS: ElevationSill[] = [
  {
    mark: "W",
    typeId: "W-48x21",
    wallId: "W-L2-575x278-080",
    sillFt: 5.3333,
    because:
      "A202's ADU elevation dimensions the pair of mark-W windows in this wall as " +
      "5'-4\" SILL HT. Both of the model's placements of W-48x21 are in this one wall, and " +
      "the same elevation shows the ADU's D115 door and the exterior stair beside them, " +
      "which is how the wall was identified. A501 gives mark W as `<varies>` with " +
      '"SEE ELEVATIONS FOR SILL HEIGHTS", and count 5 — the other three are the high ' +
      "south clerestory at 13'-11 7/8\", which are not in the plan linework at all and " +
      "belong in `clerestory.ts` once their wall is known.",
  },
];

/** The sill for a placement, or null when the elevations have not been read. */
export function elevationSill(mark: string | null, typeId: string, wallId: string): number | null {
  if (mark === null) return null;
  // A wall-qualified entry wins over a general one for the same mark.
  const rows = ELEVATION_SILLS.filter((r) => r.mark === mark && r.typeId === typeId);
  const exact = rows.find((r) => r.wallId === wallId);
  if (exact) return exact.sillFt;
  const any = rows.find((r) => r.wallId === undefined);
  return any ? any.sillFt : null;
}
