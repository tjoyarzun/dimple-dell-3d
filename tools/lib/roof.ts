/**
 * The roof as six sloping planes, from A103.
 *
 * What the drawing gives, and it gives more than I first thought:
 *
 *   - SIX distinct planes. Flooding the roof outline bounded by its own ridge
 *     and valley lines yields exactly six regions, and each contains exactly
 *     one slope arrow. A clean 1:1 match is a good sign the segmentation is the
 *     architect's own.
 *   - The slope: every arrow reads 1" / 1'-0", so 1:12 throughout. Confirmed
 *     independently by the gradient of the A201 roof profile, 1.33 ft over
 *     16 ft.
 *   - The DIRECTION of each slope. An arrow is a 4 ft shaft plus a three-line
 *     arrowhead, and the head is the downhill end. Corroborated by geometry:
 *     five of the six then slope toward an eave within 3.6 ft, and the sixth
 *     drains into a valley, which is what an interior plane should do.
 *
 * What the drawing does NOT give: the height each plane starts at.
 *
 * The planes STEP vertically rather than meeting at a ridge — A301 shows the
 * roof as discrete horizontal cuts at 12.4, 13.5, 15.8, 16.6, 17.3, 18.1, 18.7,
 * 20.5 and 23.0 ft. Propagating heights across shared edges therefore does not
 * work, and it fails loudly: assuming equal heights at the joins puts one plane
 * at 26.4 ft, above the stated T.O. ROOF of 23.74. Those step heights are on
 * A201/A202, but placing them needs the elevation-to-plan registration that the
 * collinear-anchor problem defeats.
 *
 * So heights come from two anchors that ARE stated, and the rest is honest:
 *
 *   - The typical plane's eave sits at the L2 ceiling plus the rafter, 11'-0"
 *     from A402 plus 11 7/8" = 11.99 ft, and rises at 1:12 from there.
 *   - The tower over the stairwell tops out at A201's T.O. ROOF, 23.738 ft.
 *
 * A plane is also lifted if an opening beneath it would otherwise poke through,
 * which is the same reasoning that found the vaulted bay.
 */
import {
  segmentsOnLayers,
  clipToExtent,
  segLen,
  type DxfEntity,
  type Extent,
  type Seg,
} from "./dxf.ts";
import { buildRooms, fillRectHoles, remeshRects, type SlabRect } from "./slab.ts";

/** Eaves plus ridges and valleys: together they bound each individual plane. */
const ROOF_LAYERS = new Set(["A-ROOF-OTLN", "A-ROOF"]);
/** Slope arrows live here, as a shaft plus a three-line head. */
const ARROW_LAYER = new Set(["G-ANNO-DIMS"]);

/** Every arrow on A103 reads 1" / 1'-0". */
export const ROOF_SLOPE = 1 / 12;
/** A201's stated T.O. ROOF, and the top of the tallest element. */
export const TOP_OF_ROOF_FT = 23.738;
/** Smallest region that is a roof plane rather than a rasterising crumb. */
const MIN_PLANE_SF = 15;

export interface RoofPlane {
  id: string;
  rects: SlabRect[];
  areaSF: number;
  /** Unit vector pointing DOWNHILL, in plan. */
  downslope: [number, number];
  /** Plan point at which `topFt` is measured. */
  originAt: [number, number];
  /** Height of the plane at `originAt`, feet above the level datum. */
  topFt: number;
  /** Feet of rise per foot of plan travel, along plan X and Y. */
  gradient: [number, number];
  /** True for the tall element over the stairwell. */
  tower: boolean;
}

/** Height of a plane at a plan point. */
export function planeHeightAt(p: RoofPlane, at: readonly [number, number]): number {
  return (
    p.topFt + (at[0] - p.originAt[0]) * p.gradient[0] + (at[1] - p.originAt[1]) * p.gradient[1]
  );
}

/**
 * Downslope directions, one per arrow.
 *
 * The head end is found by asking which end of the shaft the little arrowhead
 * lines cluster around — there is no other way to tell a line's direction.
 */
function slopeArrows(entities: DxfEntity[]): { at: [number, number]; d: [number, number] }[] {
  const segs = segmentsOnLayers(entities, ARROW_LAYER);
  const shafts = segs.filter((s) => segLen(s) > 1.5);
  const heads = segs.filter((s) => segLen(s) < 0.6);
  return shafts.map((s) => {
    const near = (p: readonly [number, number]): number =>
      heads.filter(
        (h) => Math.hypot((h.a[0] + h.b[0]) / 2 - p[0], (h.a[1] + h.b[1]) / 2 - p[1]) < 1,
      ).length;
    const flip = near(s.b) >= near(s.a);
    const from = flip ? s.a : s.b;
    const to = flip ? s.b : s.a;
    const len = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1;
    return {
      at: [(s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2] as [number, number],
      d: [(to[0] - from[0]) / len, (to[1] - from[1]) / len] as [number, number],
    };
  });
}

export interface RoofOptions {
  /** Eave height for a typical plane: L2 ceiling plus rafter depth. */
  eaveFt: number;
  /**
   * Minimum clearance a plane must give an opening beneath it. Keyed by nothing
   * — the caller passes the tallest opening head anywhere under each plane.
   */
  clearanceOf?: (rects: SlabRect[]) => number;
}

/**
 * Segment A103's roof into its planes and height them.
 *
 * `within` clips to the building, as everywhere else.
 */
export function buildRoofPlanes(
  entities: DxfEntity[],
  within: Extent | null,
  opts: RoofOptions,
): RoofPlane[] {
  const raw = segmentsOnLayers(entities, ROOF_LAYERS);
  const segs: Seg[] = within ? clipToExtent(raw, within) : raw;
  if (segs.length === 0) return [];

  // Flood a coarse grid of probes; distinct fills are the planes.
  const xs = segs.flatMap((s) => [s.a[0], s.b[0]]);
  const ys = segs.flatMap((s) => [s.a[1], s.b[1]]);
  const probes: { id: string; at: [number, number] }[] = [];
  for (let x = Math.min(...xs); x <= Math.max(...xs); x += 2) {
    for (let y = Math.min(...ys); y <= Math.max(...ys); y += 2) {
      probes.push({ id: `${x.toFixed(0)},${y.toFixed(0)}`, at: [x, y] });
    }
  }
  const { rooms } = buildRooms(segs, probes, 0.5, 4000);

  const seen = new Set<string>();
  const regions: SlabRect[][] = [];
  for (const rects of Object.values(rooms)) {
    const key = JSON.stringify(rects.slice(0, 2));
    if (seen.has(key)) continue;
    seen.add(key);
    if (rects.reduce((s, r) => s + r[2] * r[3], 0) < MIN_PLANE_SF) continue;
    regions.push(remeshRects(fillRectHoles(rects)));
  }

  const arrows = slopeArrows(entities);
  const planes: RoofPlane[] = [];

  regions.forEach((rects, i) => {
    const areaSF = rects.reduce((s, r) => s + r[2] * r[3], 0);
    const cx = rects.reduce((s, r) => s + (r[0] + r[2] / 2) * r[2] * r[3], 0) / areaSF;
    const cy = rects.reduce((s, r) => s + (r[1] + r[3] / 2) * r[2] * r[3], 0) / areaSF;

    // Nearest arrow gives this plane's slope direction.
    const arrow = arrows
      .map((a) => ({ a, d: Math.hypot(a.at[0] - cx, a.at[1] - cy) }))
      .sort((p, q) => p.d - q.d)[0];
    const down: [number, number] = arrow ? arrow.a.d : [0, 0];

    // Corners, so the plane's extent along its own slope is known.
    const corners: [number, number][] = rects.flatMap(([rx, ry, rw, rh]) => [
      [rx, ry],
      [rx + rw, ry],
      [rx, ry + rh],
      [rx + rw, ry + rh],
    ]);
    let lowCorner = corners[0]!;
    let lowT = -Infinity;
    for (const c of corners) {
      const t = c[0] * down[0] + c[1] * down[1];
      if (t > lowT) {
        lowT = t;
        lowCorner = c;
      }
    }

    planes.push({
      id: `RP-${i + 1}`,
      rects,
      areaSF,
      downslope: down,
      // Measured at the DOWNHILL corner, which is the eave.
      originAt: lowCorner,
      topFt: opts.eaveFt,
      gradient: [-down[0] * ROOF_SLOPE, -down[1] * ROOF_SLOPE],
      tower: false,
    });
  });

  // The tower is the smallest plane: 173 SF over the stairwell at the south
  // east corner, against 272-563 SF for the rest. It tops out at T.O. ROOF.
  if (planes.length > 1) {
    const smallest = planes.reduce((a, b) => (b.areaSF < a.areaSF ? b : a));
    smallest.tower = true;
    let peak = -Infinity;
    for (const [rx, ry, rw, rh] of smallest.rects) {
      for (const c of [
        [rx, ry],
        [rx + rw, ry],
        [rx, ry + rh],
        [rx + rw, ry + rh],
      ] as [number, number][]) {
        peak = Math.max(peak, planeHeightAt(smallest, c));
      }
    }
    smallest.topFt += TOP_OF_ROOF_FT - peak;
  }

  // Lift any plane whose openings below would otherwise come through it.
  if (opts.clearanceOf) {
    for (const p of planes) {
      const need = opts.clearanceOf(p.rects);
      if (!Number.isFinite(need) || need <= 0) continue;
      let lowest = Infinity;
      for (const [rx, ry, rw, rh] of p.rects) {
        for (const c of [
          [rx, ry],
          [rx + rw, ry],
          [rx, ry + rh],
          [rx + rw, ry + rh],
        ] as [number, number][]) {
          lowest = Math.min(lowest, planeHeightAt(p, c));
        }
      }
      if (lowest < need) p.topFt += need - lowest;
    }
  }

  return planes;
}
