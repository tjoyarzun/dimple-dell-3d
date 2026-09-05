/**
 * Sheet A501 (page 20) — DOOR SCHEDULE and WINDOW SCHEDULE, transcribed verbatim.
 *
 * Dimensions are kept as the strings printed on the sheet (`7' - 0"`) rather
 * than pre-converted decimals, so a reviewer can read this file next to A501
 * and compare rows without doing arithmetic. `parseFeetInches` converts.
 *
 * 42 doors, 24 window types. The window schedule has no type "C" — that is the
 * sheet's own numbering, not a transcription gap.
 */

export interface DoorRow {
  mark: string;
  type: string;
  function: "Interior" | "Exterior";
  height: string;
  width: string;
  comments?: string;
}

export interface WindowRow {
  mark: string;
  type: string;
  count: number;
  width: string;
  height: string;
  /** null where the sheet says `<varies>` and defers to the elevations. */
  sill: string | null;
  comments?: string;
}

/** `7' - 0"` / `2' - 10 3/4"` -> decimal feet. */
export function parseFeetInches(s: string): number {
  const m = /^\s*(-?\d+)'\s*-\s*(\d+)(?:\s+(\d+)\/(\d+))?"\s*$/.exec(s);
  if (!m) throw new Error(`unparseable dimension: "${s}"`);
  const feet = Number(m[1]);
  const inches = Number(m[2]);
  const frac = m[3] && m[4] ? Number(m[3]) / Number(m[4]) : 0;
  const sign = feet < 0 ? -1 : 1;
  return feet + sign * ((inches + frac) / 12);
}

export const DOORS: DoorRow[] = [
  // ── First level ───────────────────────────────────────────────────────────
  { mark: "D101A", type: "SINGLE - SWINGING FULL-LITE", function: "Exterior", height: `7' - 0"`, width: `3' - 0"`, comments: "INSULATED DOOR, TEMPERED GLASS" },
  { mark: "D101B", type: "SINGLE - SWINGING FULL-LITE", function: "Exterior", height: `7' - 0"`, width: `2' - 8"`, comments: "INSULATED DOOR, TEMPERED GLASS" },
  { mark: "D102", type: "BYPASS SLIDING CLOSET", function: "Interior", height: `7' - 0"`, width: `4' - 0"` },
  { mark: "D103", type: "SINGLE - SWINGING", function: "Interior", height: `7' - 0"`, width: `2' - 10"` },
  { mark: "D104", type: "BYPASS SLIDING CLOSET", function: "Interior", height: `7' - 0"`, width: `4' - 0"` },
  { mark: "D105", type: "SINGLE - SWINGING", function: "Interior", height: `7' - 0"`, width: `2' - 8"` },
  { mark: "D106A", type: "SINGLE - SWINGING", function: "Interior", height: `7' - 0"`, width: `2' - 8"` },
  { mark: "D106B", type: "SINGLE - SWINGING - GLASS SHOWER", function: "Interior", height: `7' - 0"`, width: `2' - 0"`, comments: "TEMPERED GLASS" },
  { mark: "D107", type: "SINGLE - SWINGING", function: "Interior", height: `7' - 0"`, width: `2' - 4"` },
  { mark: "D108", type: "BYPASS SLIDING CLOSET", function: "Interior", height: `7' - 0"`, width: `5' - 8"` },
  { mark: "D110", type: "DOUBLE - SLIDING GLASS", function: "Exterior", height: `8' - 0"`, width: `6' - 0"`, comments: "INSULATED DOOR, TEMPERED GLASS" },
  { mark: "D111", type: "SINGLE - SWINGING", function: "Interior", height: `7' - 0"`, width: `2' - 8"` },
  { mark: "D112", type: "BYPASS SLIDING CLOSET", function: "Interior", height: `7' - 0"`, width: `3' - 6"` },
  { mark: "D113", type: "SINGLE - SWINGING", function: "Interior", height: `7' - 0"`, width: `2' - 8"` },
  { mark: "D114A", type: "SINGLE - SWINGING", function: "Interior", height: `7' - 0"`, width: `2' - 8"` },
  { mark: "D114B", type: "SINGLE - SWINGING - GLASS SHOWER", function: "Interior", height: `7' - 0"`, width: `2' - 0"`, comments: "TEMPERED GLASS" },
  { mark: "D115", type: "SINGLE - SWINGING FULL-LITE", function: "Exterior", height: `7' - 0"`, width: `3' - 0"`, comments: "INSULATED DOOR, TEMPERED GLASS" },
  { mark: "D117A", type: "SINGLE - SWINGING", function: "Interior", height: `7' - 0"`, width: `2' - 8"` },
  { mark: "D117B", type: "SINGLE - SWINGING - GLASS SHOWER", function: "Interior", height: `7' - 0"`, width: `2' - 0"` },
  { mark: "D118", type: "SINGLE - SWINGING", function: "Interior", height: `7' - 0"`, width: `2' - 10"` },
  { mark: "D119", type: "BYPASS SLIDING CLOSET", function: "Interior", height: `7' - 0"`, width: `5' - 8"` },
  { mark: "D120", type: "SINGLE - SWINGING", function: "Interior", height: `7' - 0"`, width: `2' - 0"` },

  // ── Second level ──────────────────────────────────────────────────────────
  { mark: "D201", type: "WOOD-CLAD, INSULATED W/ PARTIAL GLAZING", function: "Exterior", height: `8' - 0"`, width: `3' - 6"`, comments: "INSULATED DOOR, TEMPERED GLASS" },
  { mark: "D202", type: "BI-FOLD EXTERIOR OUTSWING 4-PANEL DOOR W/ SINGLE SWINGING PANEL", function: "Exterior", height: `8' - 4"`, width: `12' - 0"`, comments: "INSULATED DOOR, TEMPERED GLASS" },
  { mark: "D206", type: "SINGLE - SWINGING", function: "Interior", height: `7' - 0"`, width: `2' - 8"` },
  { mark: "D207", type: "BYPASS SLIDING CLOSET", function: "Interior", height: `7' - 0"`, width: `5' - 8"` },
  { mark: "D208A", type: "SINGLE - SWINGING", function: "Interior", height: `7' - 0"`, width: `2' - 8"` },
  { mark: "D208B", type: "SINGLE - SWINGING - GLASS SHOWER", function: "Interior", height: `7' - 0"`, width: `2' - 0"`, comments: "TEMPERED GLASS" },
  { mark: "D210", type: "SINGLE - SWINGING", function: "Interior", height: `7' - 0"`, width: `2' - 0"` },
  { mark: "D211", type: "BI-FOLD CLOSET", function: "Interior", height: `7' - 0"`, width: `5' - 0"` },
  { mark: "D212A", type: "SINGLE - SWINGING", function: "Interior", height: `7' - 0"`, width: `2' - 8"` },
  { mark: "D213A", type: "SINGLE - SWINGING", function: "Interior", height: `7' - 0"`, width: `2' - 8"` },
  { mark: "D213B", type: "SINGLE - SWINGING - GLASS SHOWER", function: "Interior", height: `7' - 0"`, width: `2' - 0"`, comments: "TEMPERED GLASS" },
  { mark: "D214", type: "SINGLE - SWINGING", function: "Interior", height: `7' - 0"`, width: `2' - 6"` },
  { mark: "D215", type: "SINGLE - SWINGING", function: "Interior", height: `7' - 0"`, width: `2' - 0"` },
  { mark: "D216", type: "SINGLE - SWINGING FULL-LITE", function: "Exterior", height: `7' - 0"`, width: `2' - 8"`, comments: "INSULATED DOOR, TEMPERED GLASS" },
  { mark: "D217A", type: "INSULATED METAL OVERHEAD", function: "Exterior", height: `8' - 0"`, width: `18' - 0"`, comments: "INSULATED DOOR" },
  { mark: "D217B", type: "WOOD-CLAD, INSULATED", function: "Interior", height: `7' - 0"`, width: `3' - 0"`, comments: "20 MIN. FIRE-RATED SELF-CLOSING DOOR, INSULATED" },
  { mark: "D218A", type: "BYPASS SLIDING CLOSET", function: "Interior", height: `7' - 0"`, width: `5' - 0"` },
  { mark: "D218B", type: "BYPASS SLIDING CLOSET", function: "Interior", height: `7' - 0"`, width: `5' - 0"` },
  { mark: "D219", type: "BYPASS SLIDING CLOSET", function: "Interior", height: `7' - 0"`, width: `4' - 0"` },
  { mark: "D220", type: "SINGLE - SWINGING", function: "Interior", height: `7' - 0"`, width: `2' - 8"`, comments: "TEMPERED GLASS" },
];

export const WINDOWS: WindowRow[] = [
  { mark: "A", type: "FIXED", count: 2, width: `3' - 6"`, height: `1' - 6"`, sill: null, comments: "SEE ELEVATIONS FOR SILL HEIGHTS, GLASS TO BE FROSTED IN BATHROOMS" },
  { mark: "B", type: "FIXED", count: 1, width: `10' - 9"`, height: `5' - 0"`, sill: `15' - 10 3/4"` },
  { mark: "D", type: "FIXED", count: 1, width: `1' - 6"`, height: `7' - 0"`, sill: `7' - 0 3/4"` },
  { mark: "E", type: "CASEMENT", count: 3, width: `2' - 0"`, height: `5' - 0"`, sill: `3' - 0"`, comments: "PROVIDE INSECT SCREEN" },
  { mark: "F", type: "FIXED", count: 1, width: `7' - 0"`, height: `7' - 0"`, sill: `3' - 0"` },
  { mark: "G", type: "AWNING", count: 2, width: `3' - 0"`, height: `2' - 6"`, sill: `0' - 2"`, comments: "PROVIDE INSECT SCREEN, MAX. OPENING SIZE 3.5\"" },
  { mark: "H", type: "AWNING", count: 4, width: `3' - 4"`, height: `2' - 6"`, sill: `0' - 2"`, comments: "PROVIDE INSECT SCREEN, MAX. OPENING SIZE 3.5\"" },
  { mark: "I", type: "FIXED", count: 1, width: `7' - 0"`, height: `5' - 0"`, sill: `3' - 0"` },
  { mark: "J", type: "FIXED", count: 1, width: `2' - 6"`, height: `10' - 0"`, sill: `3' - 0"` },
  { mark: "K", type: "CASEMENT", count: 2, width: `2' - 6"`, height: `5' - 0"`, sill: `3' - 0"`, comments: "PROVIDE INSECT SCREEN" },
  { mark: "L", type: "FIXED", count: 2, width: `3' - 0"`, height: `4' - 6"`, sill: `8' - 7"` },
  { mark: "M", type: "FIXED", count: 2, width: `3' - 0"`, height: `5' - 0"`, sill: `3' - 0"` },
  { mark: "N", type: "FIXED", count: 1, width: `5' - 4"`, height: `4' - 6"`, sill: `3' - 7"` },
  { mark: "O", type: "FIXED", count: 1, width: `5' - 4"`, height: `5' - 0"`, sill: `3' - 0"` },
  { mark: "P", type: "FIXED", count: 1, width: `5' - 4"`, height: `2' - 6"`, sill: `0' - 2"` },
  { mark: "Q", type: "CASEMENT", count: 2, width: `2' - 6"`, height: `7' - 0"`, sill: `3' - 0"`, comments: "PROVIDE INSECT SCREEN" },
  { mark: "R", type: "FIXED", count: 1, width: `4' - 6"`, height: `7' - 0"`, sill: `3' - 0"` },
  { mark: "S", type: "FIXED", count: 1, width: `3' - 6"`, height: `6' - 0"`, sill: `3' - 0"` },
  { mark: "T", type: "FIXED", count: 2, width: `3' - 6"`, height: `5' - 0"`, sill: `3' - 0"` },
  { mark: "U", type: "FIXED", count: 1, width: `4' - 0"`, height: `6' - 0"`, sill: `3' - 0"` },
  { mark: "V", type: "CASEMENT", count: 1, width: `2' - 0"`, height: `6' - 0"`, sill: `3' - 0"`, comments: "PROVIDE INSECT SCREEN" },
  { mark: "W", type: "FIXED", count: 5, width: `4' - 0"`, height: `1' - 9"`, sill: null, comments: "SEE ELEVATIONS FOR SILL HEIGHTS" },
  { mark: "ZA", type: "METAL LOUVERED WINDOW SYSTEM", count: 1, width: `7' - 0"`, height: `2' - 0"`, sill: `18' - 9"`, comments: "MOTORIZED INSULATED BLADES, WITH INSECT SCREEN" },
  { mark: "ZB", type: "METAL LOUVERED WINDOW SYSTEM", count: 2, width: `2' - 10"`, height: `1' - 6"`, sill: `7' - 2"`, comments: "MOTORIZED INSULATED BLADES, WITH INSECT SCREEN" },
];

/**
 * Room finish schedule from A501 — the 40 rooms, in sheet order. Polygons are
 * added by hand during model authoring; this is the authoritative name/level list.
 */
export const ROOMS: { num: string; name: string; floorFinish: string }[] = [
  { num: "101", name: "STAIR", floorFinish: "WOOD LAMINATE" },
  { num: "102", name: "COATS", floorFinish: "WOOD LAMINATE" },
  { num: "103", name: "LAUNDRY", floorFinish: "WOOD LAMINATE" },
  { num: "104", name: "LINEN", floorFinish: "WOOD LAMINATE" },
  { num: "105", name: "BEDROOM #3", floorFinish: "WOOD LAMINATE" },
  { num: "106", name: "BATH", floorFinish: "TILE" },
  { num: "107", name: "CLOSET", floorFinish: "WOOD LAMINATE" },
  { num: "108", name: "STOR.", floorFinish: "WOOD LAMINATE" },
  { num: "109", name: "LIVING ROOM", floorFinish: "WOOD LAMINATE" },
  { num: "110", name: "WET BAR", floorFinish: "WOOD LAMINATE" },
  { num: "111", name: "BEDROOM #4", floorFinish: "WOOD LAMINATE" },
  { num: "112", name: "CLOSET", floorFinish: "WOOD LAMINATE" },
  { num: "113", name: "UTILITY", floorFinish: "SEALED CONCRETE" },
  { num: "114", name: "BATH", floorFinish: "TILE" },
  { num: "115", name: "ADU LIVING / BEDROOM", floorFinish: "WOOD LAMINATE" },
  { num: "116", name: "ADU KITCHEN", floorFinish: "WOOD LAMINATE" },
  { num: "117", name: "ADU BATH", floorFinish: "TILE" },
  { num: "118", name: "ADU LAUNDRY", floorFinish: "WOOD LAMINATE" },
  { num: "119", name: "ADU CLOSET", floorFinish: "WOOD LAMINATE" },
  { num: "120", name: "ADU COATS", floorFinish: "WOOD LAMINATE" },
  { num: "201", name: "ENTRY", floorFinish: "WOOD LAMINATE" },
  { num: "202", name: "LIVING ROOM", floorFinish: "WOOD LAMINATE" },
  { num: "203", name: "KITCHEN", floorFinish: "WOOD LAMINATE" },
  { num: "204", name: "BEDROOM #2", floorFinish: "WOOD LAMINATE" },
  { num: "205", name: "CLOSET", floorFinish: "WOOD LAMINATE" },
  { num: "206", name: "BEDROOM #2", floorFinish: "WOOD LAMINATE" },
  { num: "207", name: "CLOSET", floorFinish: "WOOD LAMINATE" },
  { num: "208", name: "BATH", floorFinish: "TILE" },
  { num: "209", name: "PANTRY", floorFinish: "WOOD LAMINATE" },
  { num: "210", name: "COATS", floorFinish: "WOOD LAMINATE" },
  { num: "211", name: "LAUNDRY", floorFinish: "WOOD LAMINATE" },
  { num: "212", name: "PRIMARY BEDROOM", floorFinish: "WOOD LAMINATE" },
  { num: "213", name: "PRIMARY BATH", floorFinish: "TILE" },
  { num: "214", name: "PRIMARY CLOSET", floorFinish: "WOOD LAMINATE" },
  { num: "215", name: "STOR.", floorFinish: "WOOD LAMINATE" },
  { num: "216", name: "STAIR", floorFinish: "WOOD LAMINATE" },
  { num: "217", name: "2-CAR GARAGE", floorFinish: "SEALED CONCRETE" },
  { num: "218", name: "STOR.", floorFinish: "SEALED CONCRETE" },
  { num: "219", name: "CLOSET", floorFinish: "WOOD LAMINATE" },
  { num: "220", name: "PANTRY", floorFinish: "WOOD LAMINATE" },
];
