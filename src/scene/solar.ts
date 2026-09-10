/**
 * North, and how to name a bearing.
 *
 * ## What used to be here
 *
 * A full solar model: NOAA sun position from a date and a time, US daylight
 * saving, the equation of time, solstice and equinox presets, and 23 tests
 * checking it against closed-form geometry and published solar noons. It
 * worked. It is gone because it cost three rows of a control panel that floats
 * over the model it exists to help you judge, to answer a question this house's
 * owners do not have.
 *
 * It is not deleted, it is in **commit 7d3ec48** — `sunPosition`,
 * `isDaylightSaving`, `julianDay`, the presets and the whole test file. If the
 * question ever comes up ("is the deck shaded by six in July"), take it back
 * from there rather than writing it again; the tests are the valuable part.
 *
 * Two things from that work survive because they were not features:
 *
 * 1. The bug it uncovered. `Lighting.tsx` documented "180 is due south" and
 *    placed azimuth 0 in the south — the Z term had the wrong sign. East-west
 *    was correct, so the sun still rose and set on the right sides and only
 *    the seasonal, north-south half of its motion was inverted, which is why
 *    it went unnoticed. Fixed there, tested in `lighting.test.ts`.
 * 2. The north evidence below, which the compass overlay still depends on to
 *    describe itself honestly.
 *
 * ## ⚠️ Whether the drawing's north is TRUE north is not recorded anywhere
 *
 * What was actually checked, in `tools/out/a002.dxf`:
 *
 * - Both `North Arrow 2` INSERTs on A002 carry **no rotation** (no group 50)
 *   and no extrusion flip, and the block's arrow is a line from (0,0) to
 *   (0, 0.25) — straight up the block's +Y. So the DRAWN north is plan +Y,
 *   which is what `geometry/coords.ts` already assumes.
 * - `$NORTHDIRECTION` is `0.0` on every one of the ten sheets — but so are
 *   `$LATITUDE` and `$LONGITUDE`. The geolocation was never set in the Revit
 *   model, so those zeros are defaults and not assertions. That is evidence
 *   nobody ever configured a separate true north (Revit's Project North and
 *   True North coincide until someone does), and it is NOT evidence that plan
 *   +Y points at the actual pole.
 * - A002 carries **no surveyed bearings** — 176 text entities, not one of the
 *   form `N 89°58' E`, and no degree glyph anywhere in the file. "North Line"
 *   and "Property line" turn out to be Revit line-style names in an xrecord,
 *   not annotations.
 *
 * So the drawings cannot settle project north against true north. The offset
 * is one named constant, and the compass says on hover that it points at the
 * drawing's north rather than claiming more than that.
 */

/**
 * Degrees from the drawing's north to true north, positive clockwise.
 *
 * Assumed, not measured — see above. Change this one number if a plat, a
 * survey or a compass ever settles it, and the compass follows.
 */
export const NORTH_OFFSET_DEG = 0;

/**
 * Has the offset above been established against the ground?
 *
 * Separate from the value, because a MEASURED zero and an ASSUMED zero are
 * different claims and only the UI can tell the difference. The compass
 * overlay's caption reads from it, so the screen stops hedging on its own the
 * day this becomes true.
 */
export const NORTH_IS_MEASURED = false;

/** "SE" and the like, for a bearing nobody has to convert in their head. */
export function compassLabel(azimuthDeg: number): string {
  const points = [
    "N",
    "NNE",
    "NE",
    "ENE",
    "E",
    "ESE",
    "SE",
    "SSE",
    "S",
    "SSW",
    "SW",
    "WSW",
    "W",
    "WNW",
    "NW",
    "NNW",
  ];
  const i = Math.round((((azimuthDeg % 360) + 360) % 360) / 22.5) % 16;
  return points[i]!;
}
