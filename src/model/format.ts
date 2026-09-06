/**
 * Feet and inches, the way the drawing writes it.
 *
 * Canonical for both the extraction tool and the UI: a label computed at build
 * time and one computed at runtime must never disagree about the same span.
 */

/**
 * Denominator the architect's dimension style rounds to.
 *
 * Not a guess. The DXF stores exact geometry — one overall run is 649.9375",
 * which is 54'-1 15/16" — while the sheet prints 54'-2". Every disagreement
 * between the stored value and the drawn text follows the same rule: round to
 * the nearest 1/8", half up. Seven independent cases, no exceptions.
 *
 * Matching it matters because these labels are meant to be the numbers ON the
 * drawing. Printing 1/16" precision the drawing withholds would look more exact
 * while disagreeing with the sheet the house is built from.
 */
export const SHEET_DENOMINATOR = 8;

/**
 * Rounding happens on the TOTAL, before splitting into feet and inches —
 * rounding the inches separately lets 11.9999 ft print as `11'-12"` instead of
 * `12'-0"`.
 */
export function formatFeetInches(ft: number, denominator = SHEET_DENOMINATOR): string {
  const sign = ft < 0 ? "-" : "";
  let parts = Math.round(Math.abs(ft) * 12 * denominator);

  const feet = Math.floor(parts / (12 * denominator));
  parts -= feet * 12 * denominator;
  const inches = Math.floor(parts / denominator);
  let num = parts - inches * denominator;

  if (num === 0) return `${sign}${feet}'-${inches}"`;
  // Reduce 4/8 to 1/2, 6/8 to 3/4, and so on.
  let den = denominator;
  while (num % 2 === 0) {
    num /= 2;
    den /= 2;
  }
  return `${sign}${feet}'-${inches} ${num}/${den}"`;
}
