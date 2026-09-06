/**
 * Site paving — the driveway — from A002.
 *
 * The site plan draws it, but not as a shape you can read off: `A-FLOR` in the
 * building's view is 21 loose lines and no closed polyline, so the driveway is
 * whatever those lines and the surrounding site work happen to enclose. That is
 * the same situation the room areas were in, so it gets the same treatment:
 * rasterise the boundaries, then flood from a point known to be inside.
 *
 * TWO anchors, both principled rather than picked by eye:
 *
 *   - the sheet's own `DRIVEWAY` text, which is the drawing saying where it is;
 *   - a point just outside the garage door, because a driveway has to reach the
 *     garage whatever else it does.
 *
 * They land in two adjacent regions — the drawing scores the paving into an
 * apron and the drive itself — and the union of the two is the driveway.
 *
 * A002 lays the site out TWICE on the sheet, 178 ft apart. Only the first view
 * sits in the model's own coordinates; everything here is clipped to it.
 */
import { readDxf, segmentsOnLayers, toFeet, type Seg } from "./dxf.ts";
import { buildRooms, type SlabRect } from "./slab.ts";

/**
 * Layers that can bound paving: the property and setback lines, the site
 * foundation and retaining work, the building itself, and exterior steps.
 * Over-inclusive on purpose — a missing boundary lets the fill escape across
 * the whole lot, which is far worse than one too many.
 */
const BOUNDARY_LAYERS = new Set([
  "A-FLOR",
  "A-FLOR-OVHD",
  "A-FLOR-HRAL",
  "S-FNDN",
  "A-DETL",
  "A-DETL-HDLN",
  "A-DETL-MEDM",
  "A-DETL-THIN",
  "A-DETL-DEMO",
  "S-STRS",
]);

/*
 * Why the roof outline is NOT a boundary.
 *
 * A002 carries no `A-WALL` layer at all — on the site plan the building is
 * drawn as its ROOF outline, which overhangs the walls by about 2 ft. Flooding
 * against that stopped the paving 2.79 ft short of the garage door, leaving a
 * visible gap where in reality the concrete runs under the eave right up to the
 * threshold.
 *
 * So the caller passes the real walls instead, in plan coordinates, together
 * with seals across their openings — otherwise the fill escapes through the
 * 18 ft garage door and swallows the building.
 */
/** A002's second view sits east of this; the first is in model coordinates. */
const VIEW_SPLIT_X = -460;

/**
 * Largest a flooded region may be before it counts as a leak.
 *
 * Generous compared with a room's 900 SF, because a driveway legitimately is.
 * The whole front yard measures a few thousand, so this still catches an escape.
 */
const MAX_PAVING_SF = 2500;

export interface Paving {
  rects: SlabRect[];
  areaSF: number;
  /** How many anchors found a region, for the build log. */
  found: number;
  anchors: number;
}

/**
 * Flood the driveway from the sheet's own label and the garage door.
 *
 * `garageDoorApproach` is a point a few feet outside the garage door, in plan
 * coordinates. Pass null if no overhead door was found; the label alone still
 * works, it just picks up less of the paving.
 */
export function buildDriveway(
  dxfPath: string,
  garageDoorApproach: [number, number] | null,
  /** The building's own walls and opening seals, in PLAN coordinates. */
  buildingBounds: Seg[] = [],
): Paving {
  const entities = readDxf(dxfPath);

  const inView1 = (s: Seg): boolean => s.a[0] < VIEW_SPLIT_X && s.b[0] < VIEW_SPLIT_X;
  const segs = [...segmentsOnLayers(entities, BOUNDARY_LAYERS).filter(inView1), ...buildingBounds];

  const anchors: { id: string; at: [number, number] }[] = [];
  for (const e of entities) {
    if (e.type !== "TEXT" && e.type !== "MTEXT") continue;
    if (!e.text || !/^\s*DRIVEWAY\s*$/i.test(e.text)) continue;
    const p = e.at ?? e.a;
    if (!p) continue;
    const at: [number, number] = [toFeet(p[0]), toFeet(p[1])];
    if (at[0] >= VIEW_SPLIT_X) continue;
    anchors.push({ id: `label-${anchors.length}`, at });
  }
  if (garageDoorApproach) anchors.push({ id: "garage-door", at: garageDoorApproach });

  if (segs.length === 0 || anchors.length === 0) {
    return { rects: [], areaSF: 0, found: 0, anchors: anchors.length };
  }

  // Holes filled: a driveway is a solid slab, and every void in the flood is a
  // score joint, leader or detail line stamped into the raster rather than a
  // real opening in the concrete.
  const { rooms } = buildRooms(segs, anchors, 0.75, MAX_PAVING_SF, true);

  // Union the regions. Anchors often share one, so de-duplicate by rectangle.
  const seen = new Set<string>();
  const rects: SlabRect[] = [];
  let found = 0;
  for (const list of Object.values(rooms)) {
    found++;
    for (const r of list) {
      const key = r.join(",");
      if (seen.has(key)) continue;
      seen.add(key);
      rects.push(r);
    }
  }

  return {
    rects,
    areaSF: rects.reduce((s, r) => s + r[2] * r[3], 0),
    found,
    anchors: anchors.length,
  };
}
