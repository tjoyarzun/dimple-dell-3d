/**
 * The architect's own dimensions, from the DXF `DIMENSION` entities.
 *
 * These are the numbers the house is actually built to, and they are far better
 * than the two alternatives:
 *
 *   - Better than reading the drawn text, because code 42 carries the measured
 *     value as a number. No parsing, no fraction arithmetic, no ambiguity about
 *     which string belongs to which run.
 *   - Better than measuring the extracted model, because they are exact. My
 *     traced geometry is good but it is an inference; this is the source.
 *
 * Each entity also carries codes 13/23 and 14/24 — the extension-line origins,
 * meaning the two points actually spanned. So a dimension can be PLACED in the
 * model at its true position rather than merely quoted in a list.
 *
 * All output in FEET, in plan coordinates.
 */
import { toFeet, type DxfEntity, type Extent } from "./dxf.ts";

export interface PlanDimension {
  /** Span length in feet, from the DIMENSION's own measurement. */
  valueFt: number;
  /** Architectural text: `11'-6 1/8"`, or the sheet's override where it has one. */
  label: string;
  /** The two points spanned, plan coordinates in feet. */
  a: [number, number];
  b: [number, number];
  /** Where the sheet draws the text, plan feet. Null when the entity omits it. */
  textAt: [number, number] | null;
  /** True when the sheet overrides the number with its own string. */
  overridden: boolean;
}

/**
 * Denominator the architect's dimension style rounds to.
 *
 * Not a guess. The DXF stores exact geometry — one overall run is 649.9375",
 * which is 54'-1 15/16" — while the sheet prints 54'-2". Checking every
 * disagreement between the stored value and the drawn text shows the same rule
 * each time: round to the nearest 1/8", half up. Seven independent cases,
 * no exceptions.
 *
 * Matching it matters because these labels are meant to be the numbers ON the
 * drawing. Printing 1/16" precision the drawing withholds would look more exact
 * while disagreeing with the sheet the house is built from.
 */
const SHEET_DENOMINATOR = 8;

/**
 * Feet and inches, the way the drawing writes it.
 *
 * Rounding happens on the TOTAL, before splitting into feet and inches —
 * rounding the inches separately lets 11.9999 ft print as `11'-12"` instead of
 * `12'-0"`.
 */
export function formatFeetInches(ft: number, denominator = SHEET_DENOMINATOR): string {
  const sign = ft < 0 ? "-" : "";
  const perInch = denominator;
  let parts = Math.round(Math.abs(ft) * 12 * perInch);

  const feet = Math.floor(parts / (12 * perInch));
  parts -= feet * 12 * perInch;
  const inches = Math.floor(parts / perInch);
  let num = parts - inches * perInch;

  if (num === 0) return `${sign}${feet}'-${inches}"`;
  // Reduce 4/8 to 1/2, 6/8 to 3/4, and so on.
  let den = perInch;
  while (num % 2 === 0) {
    num /= 2;
    den /= 2;
  }
  return `${sign}${feet}'-${inches} ${num}/${den}"`;
}


/**
 * Expand a DIMENSION's text override into what the sheet actually prints.
 *
 * Code 1 is MTEXT, so it arrives with markup rather than as a plain string.
 * On these sheets the real values look like `<>\\XCLR.` and
 * `<>\\XEXTEND AS REQ.`, which mean "the measurement, then this note" — quoting
 * them verbatim puts `<>\\X` on screen, and treating them as a full replacement
 * throws the measurement away. Both are wrong.
 *
 * Handled:
 *   `<>`   the measured value
 *   `\\X`   the stacked-text separator (above/below the dimension line)
 *   `\\P`   a paragraph break
 *   `\\A1;` and friends — alignment and font codes, dropped
 *   `{...}` grouping braces, dropped
 *
 * An override with no `<>` genuinely replaces the number, which is how "EQ" and
 * "V.I.F." reach a drawing. Those withhold a measurement deliberately, so the
 * measured value must not be substituted back in.
 */
export function expandOverride(
  raw: string | undefined,
  measured: string,
): { label: string; overridden: boolean } {
  const src = raw?.trim();
  if (!src || src === "<>") return { label: measured, overridden: false };

  const text = src
    .replace(/\\[XP]/g, " ")
    .replace(/\\[A-Za-z][^;\\]*;/g, "")
    .replace(/[{}]/g, "")
    .replace(/\s+/g, " ")
    .trim();

  if (text === "" || text === "<>") return { label: measured, overridden: false };

  // `<>` marks where the measurement belongs; without it the note stands alone.
  const hasSlot = text.includes("<>");
  return {
    label: hasSlot ? text.replace(/<>/g, measured).trim() : text,
    overridden: true,
  };
}

/**
 * Linear dimensions from a sheet.
 *
 * A DIMENSION is kept only when it has both a measured value and both extension
 * points — without the points there is nowhere to draw it. `minFt` drops the
 * tiny ones (jamb offsets, trim reveals) that would crowd the model without
 * telling you anything about a space.
 *
 * `within` clips to the building. Dimension strings sit OUTSIDE the walls, so
 * the extent passed here must already carry a margin; the purpose is only to
 * drop title-block and detail-bubble dimensions authored elsewhere on the sheet.
 */
export function readDimensions(
  entities: DxfEntity[],
  within: Extent | null,
  minFt = 1,
): PlanDimension[] {
  const out: PlanDimension[] = [];

  for (const e of entities) {
    if (e.type !== "DIMENSION") continue;
    if (e.measurement === undefined || !e.dimA || !e.dimB) continue;

    const valueFt = toFeet(e.measurement);
    if (!Number.isFinite(valueFt) || valueFt < minFt) continue;

    const a: [number, number] = [toFeet(e.dimA[0]), toFeet(e.dimA[1])];
    const b: [number, number] = [toFeet(e.dimB[0]), toFeet(e.dimB[1])];

    if (within) {
      const inside = (p: [number, number]): boolean =>
        p[0] >= within.x0 && p[0] <= within.x1 && p[1] >= within.y0 && p[1] <= within.y1;
      if (!inside(a) || !inside(b)) continue;
    }

    // Code 1 is what the sheet prints instead of the bare number. It is MTEXT,
    // not plain text, so it needs expanding rather than quoting.
    const measured = formatFeetInches(valueFt);
    const { label, overridden } = expandOverride(e.override, measured);

    out.push({
      valueFt: Number(valueFt.toFixed(4)),
      label,
      a: [Number(a[0].toFixed(3)), Number(a[1].toFixed(3))],
      b: [Number(b[0].toFixed(3)), Number(b[1].toFixed(3))],
      textAt: e.textAt
        ? [Number(toFeet(e.textAt[0]).toFixed(3)), Number(toFeet(e.textAt[1]).toFixed(3))]
        : null,
      overridden,
    });
  }

  return dedupe(out);
}

/**
 * Drop dimensions that span the same two points.
 *
 * Revit exports some runs twice — once on the string and once as a standalone —
 * and a doubled label renders as a smeared, slightly bolder one.
 */
function dedupe(dims: PlanDimension[]): PlanDimension[] {
  const seen = new Set<string>();
  const out: PlanDimension[] = [];
  for (const d of dims) {
    // Order-independent: a run measured B-to-A is the same run.
    const ends = [d.a, d.b].map((p) => `${p[0].toFixed(2)},${p[1].toFixed(2)}`).sort();
    const key = `${ends[0]}|${ends[1]}|${d.label}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(d);
  }
  return out;
}
