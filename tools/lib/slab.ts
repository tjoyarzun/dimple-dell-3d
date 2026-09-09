/**
 * Floor-slab outline per level, traced from the DWG wall layers.
 *
 * Rasterise the wall faces, morphologically close the small gaps, flood-fill
 * from outside, and trace what is left. This approach failed repeatedly on the
 * PDF-derived walls — the fill escaped through the 18 ft garage door and the
 * many faces pairing never detected — but works on the DWG because the wall
 * layers are complete. Doors and glazing are included in the raster precisely
 * so their openings are sealed: a slab wants a solid outline, not a walkable one.
 *
 * Measured against the areas printed on the sheets:
 *   L2  1,648 SF traced  vs  1,735 SF stated (1,245 conditioned + 490 garage)   -5%
 *   L1  1,530 SF traced  vs  1,755 SF stated                                   -13%
 *
 * The L1 shortfall is real and not yet explained — likely walk-out areas whose
 * enclosing walls sit on layers not included here. Recorded rather than tuned
 * away; the slab is a visual floor, not a source of area truth.
 *
 * Output is in PLAN coordinates (feet, X east, Y north), not frame-local: a
 * footprint spans all three frames, so it cannot belong to any one of them.
 *
 * The slab is emitted as RECTANGLES, not an outline polygon. Contour tracing
 * was tried and abandoned: the boundary of a real footprint contains saddle
 * vertices where the region pinches, and every chaining rule tried there split
 * one 1,530 SF loop into three fragments that then failed the area filter.
 * Greedy rectangle meshing cannot split, needs no tie-breaking rule, and a
 * floor is a mesh anyway — a polygon was never the thing we needed.
 */
import type { Seg } from "./dxf.ts";

const CELL_FT = 0.25;
const CLOSE_RADIUS_FT = 2;
/** Rectangles smaller than this are grid crumbs, not floor. */
const MIN_RECT_SF = 0.5;

/** An axis-aligned rectangle of floor, in plan feet: [x, y, width, height]. */
export type SlabRect = [number, number, number, number];

export interface Slab {
  rects: SlabRect[];
  areaSF: number;
}

interface Grid {
  w: number;
  h: number;
  minX: number;
  minY: number;
  cells: Uint8Array;
}

function rasterise(segs: Seg[], closeFt: number): Grid | null {
  if (segs.length === 0) return null;
  const pad = closeFt * 2 + 2;
  const xs = segs.flatMap((s) => [s.a[0], s.b[0]]);
  const ys = segs.flatMap((s) => [s.a[1], s.b[1]]);
  const minX = Math.min(...xs) - pad;
  const minY = Math.min(...ys) - pad;
  const w = Math.ceil((Math.max(...xs) + pad - minX) / CELL_FT);
  const h = Math.ceil((Math.max(...ys) + pad - minY) / CELL_FT);
  const grid: Grid = { w, h, minX, minY, cells: new Uint8Array(w * h) };
  stamp(segs, grid);
  return grid;
}

/** Draw segments into a grid as a one-cell-wide ribbon. */
function stamp(segs: Seg[], g: Grid): void {
  const { w, h, minX, minY, cells } = g;
  for (const s of segs) {
    const len = Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]);
    const n = Math.max(1, Math.ceil(len / (CELL_FT * 0.5)));
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const x = Math.round((s.a[0] + (s.b[0] - s.a[0]) * t - minX) / CELL_FT);
      const y = Math.round((s.a[1] + (s.b[1] - s.a[1]) * t - minY) / CELL_FT);
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx >= 0 && ny >= 0 && nx < w && ny < h) cells[ny * w + nx] = 1;
        }
      }
    }
  }
}

function morph(src: Uint8Array, w: number, h: number, radius: number, dilate: boolean): Uint8Array {
  const target = dilate ? 1 : 0;
  let cur = src;
  for (let pass = 0; pass < radius; pass++) {
    const next = new Uint8Array(cur.length);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let hit = cur[y * w + x] === target;
        if (!hit) {
          for (let dy = -1; dy <= 1 && !hit; dy++) {
            for (let dx = -1; dx <= 1 && !hit; dx++) {
              const nx = x + dx;
              const ny = y + dy;
              const v = nx < 0 || ny < 0 || nx >= w || ny >= h ? 0 : cur[ny * w + nx];
              if (v === target) hit = true;
            }
          }
        }
        next[y * w + x] = hit ? target : dilate ? 0 : 1;
      }
    }
    cur = next;
  }
  return cur;
}

function fillInterior(cells: Uint8Array, w: number, h: number): Uint8Array {
  const outside = new Uint8Array(cells.length);
  const stack: number[] = [];
  const push = (i: number): void => {
    if (cells[i] === 0 && outside[i] === 0) {
      outside[i] = 1;
      stack.push(i);
    }
  };
  for (let x = 0; x < w; x++) {
    push(x);
    push((h - 1) * w + x);
  }
  for (let y = 0; y < h; y++) {
    push(y * w);
    push(y * w + w - 1);
  }
  while (stack.length > 0) {
    const i = stack.pop()!;
    const x = i % w;
    const y = (i / w) | 0;
    if (x > 0) push(i - 1);
    if (x < w - 1) push(i + 1);
    if (y > 0) push(i - w);
    if (y < h - 1) push(i + w);
  }
  const solid = new Uint8Array(cells.length);
  for (let i = 0; i < cells.length; i++) solid[i] = outside[i] === 1 ? 0 : 1;
  return solid;
}

/**
 * Merge the filled cells into as few axis-aligned rectangles as possible.
 * Classic greedy meshing: grow right, then grow down while the full width stays
 * filled. Typically collapses tens of thousands of cells into a few hundred
 * rectangles.
 */
function greedyRects(solid: Uint8Array, g: Grid): SlabRect[] {
  const { w, h, minX, minY } = g;
  const used = new Uint8Array(solid.length);
  const rects: SlabRect[] = [];

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (solid[i] !== 1 || used[i] === 1) continue;

      let wide = 1;
      while (x + wide < w && solid[i + wide] === 1 && used[i + wide] === 0) wide++;

      let tall = 1;
      outer: while (y + tall < h) {
        const row = (y + tall) * w + x;
        for (let k = 0; k < wide; k++) {
          if (solid[row + k] !== 1 || used[row + k] === 1) break outer;
        }
        tall++;
      }

      for (let dy = 0; dy < tall; dy++) {
        for (let dx = 0; dx < wide; dx++) used[(y + dy) * w + x + dx] = 1;
      }

      const areaSF = wide * tall * CELL_FT * CELL_FT;
      if (areaSF < MIN_RECT_SF) continue;
      rects.push([
        Number((minX + x * CELL_FT).toFixed(3)),
        Number((minY + y * CELL_FT).toFixed(3)),
        Number((wide * CELL_FT).toFixed(3)),
        Number((tall * CELL_FT).toFixed(3)),
      ]);
    }
  }
  return rects;
}


/**
 * Exact boolean operations on rectangle sets, via a shared raster.
 *
 * The rect sets come from separate rasterisations with their own morphological
 * close, so their edges disagree by a cell or two: the deck overlapped the slab
 * by 6 SF across 110 pairs, and the driveway overlapped the deck by 8 SF. Both
 * sit at the same elevation, and coplanar overlapping faces z-fight — a
 * shimmering seam that reads as the model being rough.
 *
 * Rasterising both onto ONE grid and subtracting makes the result exact by
 * construction rather than nearly right.
 */
function rectsToGrid(sets: SlabRect[][], cell = CELL_FT): { g: Grid; masks: Uint8Array[] } | null {
  const all = sets.flat();
  if (all.length === 0) return null;
  const xs = all.flatMap((r) => [r[0], r[0] + r[2]]);
  const ys = all.flatMap((r) => [r[1], r[1] + r[3]]);
  /*
   * Snap the origin to a GLOBAL lattice.
   *
   * Every call would otherwise pick its own origin from its own inputs, so two
   * rectangle sets re-meshed in separate calls land on lattices offset by a
   * fraction of a cell — and then a subtraction that should be exact leaves a
   * sliver. That is where 1.01 SF of coplanar slab-over-deck survived a
   * subtraction whose whole job was removing it. Flooring to a multiple of the
   * cell puts every set on the same grid.
   */
  const minX = Math.floor(Math.min(...xs) / cell) * cell - cell;
  const minY = Math.floor(Math.min(...ys) / cell) * cell - cell;
  const w = Math.ceil((Math.max(...xs) + cell - minX) / cell);
  const h = Math.ceil((Math.max(...ys) + cell - minY) / cell);
  const g: Grid = { w, h, minX, minY, cells: new Uint8Array(w * h) };
  const masks = sets.map((set) => {
    const mask = new Uint8Array(w * h);
    for (const [rx, ry, rw, rh] of set) {
      const x0 = Math.round((rx - minX) / cell);
      const y0 = Math.round((ry - minY) / cell);
      const x1 = Math.round((rx + rw - minX) / cell);
      const y1 = Math.round((ry + rh - minY) / cell);
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          if (x >= 0 && y >= 0 && x < w && y < h) mask[y * w + x] = 1;
        }
      }
    }
    return mask;
  });
  return { g, masks };
}

/** `a` with every cell of `b` removed. */
export function subtractRects(a: SlabRect[], b: SlabRect[]): SlabRect[] {
  if (a.length === 0 || b.length === 0) return a;
  const built = rectsToGrid([a, b]);
  if (!built) return a;
  const [ma, mb] = built.masks as [Uint8Array, Uint8Array];
  const out = new Uint8Array(ma.length);
  for (let i = 0; i < ma.length; i++) out[i] = ma[i] === 1 && mb[i] !== 1 ? 1 : 0;
  return greedyRects(out, built.g);
}

/**
 * Fill voids enclosed by a rectangle set.
 *
 * Unioning the garage floor into the slab left 14 SF of slivers along the seam
 * where the two rasterisations disagreed. They are holes in a floor.
 */
export function fillRectHoles(a: SlabRect[]): SlabRect[] {
  if (a.length === 0) return a;
  const built = rectsToGrid([a]);
  if (!built) return a;
  const filled = fillEnclosedHoles(built.masks[0]!, built.g.w, built.g.h);
  return greedyRects(filled, built.g);
}

/** Every cell present in either. */
export function unionRects(a: SlabRect[], b: SlabRect[]): SlabRect[] {
  if (a.length === 0) return b;
  if (b.length === 0) return a;
  const built = rectsToGrid([a, b]);
  if (!built) return a;
  const [ma, mb] = built.masks as [Uint8Array, Uint8Array];
  const out = new Uint8Array(ma.length);
  for (let i = 0; i < ma.length; i++) out[i] = ma[i] === 1 || mb[i] === 1 ? 1 : 0;
  return greedyRects(out, built.g);
}

/** Cells present in both. */
export function intersectRects(a: SlabRect[], b: SlabRect[]): SlabRect[] {
  if (a.length === 0 || b.length === 0) return [];
  const built = rectsToGrid([a, b]);
  if (!built) return [];
  const [ma, mb] = built.masks as [Uint8Array, Uint8Array];
  const out = new Uint8Array(ma.length);
  for (let i = 0; i < ma.length; i++) out[i] = ma[i] === 1 && mb[i] === 1 ? 1 : 0;
  return greedyRects(out, built.g);
}

/**
 * Re-mesh a rectangle set into as few rectangles as possible.
 *
 * The sets arrive from greedy meshing already, but after a subtraction or a
 * hole fill they fragment. Round-tripping through the grid re-runs the greedy
 * pass over the whole shape: the L1 slab drops from 148 rectangles to well
 * under half that, which is fewer coplanar seams to shimmer and less geometry
 * to merge.
 */
export function remeshRects(a: SlabRect[]): SlabRect[] {
  if (a.length === 0) return a;
  const built = rectsToGrid([a]);
  if (!built) return a;
  return greedyRects(built.masks[0]!, built.g);
}

/**
 * Cells solid in `outer` but not in `inner` — the deck.
 *
 * The deck is bounded by floor edges and guardrails rather than walls, so it
 * falls out as the difference between "everything that encloses floor" and
 * "just the building". Both rasters share one grid so the subtraction is exact.
 */
export function buildDifference(outer: Seg[], inner: Seg[], closeFt = CLOSE_RADIUS_FT): Slab {
  const all = [...outer, ...inner];
  const grid = rasterise(all, closeFt);
  if (!grid) return { rects: [], areaSF: 0 };

  const solidOf = (segs: Seg[]): Uint8Array => {
    const g: Grid = { ...grid, cells: new Uint8Array(grid.cells.length) };
    stamp(segs, g);
    const r = Math.round(closeFt / CELL_FT);
    const closed = morph(morph(g.cells, g.w, g.h, r, true), g.w, g.h, r, false);
    return fillInterior(closed, g.w, g.h);
  };

  const outerSolid = solidOf(outer);
  const innerSolid = solidOf(inner);
  const diff = new Uint8Array(outerSolid.length);
  for (let i = 0; i < diff.length; i++) {
    diff[i] = outerSolid[i] === 1 && innerSolid[i] === 0 ? 1 : 0;
  }

  const rects = greedyRects(diff, grid);
  return { rects, areaSF: rects.reduce((s, [, , rw, rh]) => s + rw * rh, 0) };
}

export function buildSlab(segs: Seg[], closeFt = CLOSE_RADIUS_FT): Slab {
  const grid = rasterise(segs, closeFt);
  if (!grid) return { rects: [], areaSF: 0 };

  const r = Math.round(closeFt / CELL_FT);
  const closed = morph(morph(grid.cells, grid.w, grid.h, r, true), grid.w, grid.h, r, false);
  const solid = fillInterior(closed, grid.w, grid.h);

  const rects = greedyRects(solid, grid);
  const areaSF = rects.reduce((s, [, , rw, rh]) => s + rw * rh, 0);
  return { rects, areaSF };
}

/**
 * Room footprints, by flooding outward from each room's label anchor.
 *
 * Doors and glazing are included in the raster so openings are SEALED —
 * otherwise the fill runs straight through every doorway and the whole floor
 * comes back as one room. This is the same reason the slab raster includes
 * them, for the opposite purpose.
 *
 * Returns rectangles per room id. Rooms whose anchor lands inside a wall, or
 * whose region escapes to the sheet edge, are reported as failures rather than
 * returned — a room that leaked is worse than a room that is missing.
 */

/**
 * Fill voids enclosed by a flooded region.
 *
 * A flood stops at every stamped line, so any linework INSIDE an area punches a
 * hole in it — score joints, leader lines, detail linework and the morphological
 * close that thickens them all. On a room that barely shows; on the driveway it
 * cut ragged slots and notches across the parking pad.
 *
 * Holes are found by flooding the region's own bounding box from its border
 * through non-region cells. Anything that flood cannot reach is enclosed, and
 * is filled. Using the bounding box rather than the whole grid keeps this cheap
 * and stops it swallowing unrelated space.
 */
function fillEnclosedHoles(mask: Uint8Array, w: number, h: number): Uint8Array {
  let x0 = w;
  let y0 = h;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (mask[y * w + x] !== 1) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  if (x1 < x0) return mask;

  // Pad by one so the border ring is always outside the region.
  x0 = Math.max(0, x0 - 1);
  y0 = Math.max(0, y0 - 1);
  x1 = Math.min(w - 1, x1 + 1);
  y1 = Math.min(h - 1, y1 + 1);

  const bw = x1 - x0 + 1;
  const bh = y1 - y0 + 1;
  const outside = new Uint8Array(bw * bh);
  const stack: number[] = [];
  const push = (bx: number, by: number): void => {
    if (bx < 0 || by < 0 || bx >= bw || by >= bh) return;
    const bi = by * bw + bx;
    if (outside[bi] === 1) return;
    if (mask[(by + y0) * w + (bx + x0)] === 1) return;
    outside[bi] = 1;
    stack.push(bi);
  };
  for (let bx = 0; bx < bw; bx++) {
    push(bx, 0);
    push(bx, bh - 1);
  }
  for (let by = 0; by < bh; by++) {
    push(0, by);
    push(bw - 1, by);
  }
  while (stack.length > 0) {
    const bi = stack.pop()!;
    const bx = bi % bw;
    const by = (bi / bw) | 0;
    push(bx - 1, by);
    push(bx + 1, by);
    push(bx, by - 1);
    push(bx, by + 1);
  }

  const out = new Uint8Array(mask.length);
  out.set(mask);
  for (let by = 0; by < bh; by++) {
    for (let bx = 0; bx < bw; bx++) {
      if (outside[by * bw + bx] === 1) continue;
      out[(by + y0) * w + (bx + x0)] = 1;
    }
  }
  return out;
}

export function buildRooms(
  segs: Seg[],
  anchors: { id: string; at: [number, number] }[],
  closeFt = 0.75,
  /**
   * Largest a filled region may be before it is treated as a leak. 900 SF suits
   * rooms; exterior areas like a driveway are legitimately far larger, so they
   * pass their own cap.
   */
  maxAreaSF = 900,
  /**
   * Fill voids enclosed by the region. Wanted for paving, where interior
   * linework punches holes in what is physically a solid slab; NOT wanted for
   * rooms, where a hole is usually a real obstruction such as a stair opening.
   */
  fillHoles = false,
): { rooms: Record<string, SlabRect[]>; failed: string[]; why: Record<string, string> } {
  const grid = rasterise(segs, closeFt);
  const rooms: Record<string, SlabRect[]> = {};
  const failed: string[] = [];
  // Why each anchor failed. Without this a failure is just a room number, and
  // "the fill leaked" and "the label sits on a wall" need opposite fixes.
  const why: Record<string, string> = {};
  if (!grid) {
    for (const a of anchors) why[a.id] = "no grid";
    return { rooms, failed: anchors.map((a) => a.id), why };
  }

  const r = Math.round(closeFt / CELL_FT);
  const walls = morph(morph(grid.cells, grid.w, grid.h, r, true), grid.w, grid.h, r, false);
  const { w, h, minX, minY } = grid;

  // Cap the size: anything larger has leaked through a gap in the boundary.
  const MAX_ROOM_CELLS = Math.round(maxAreaSF / (CELL_FT * CELL_FT));

  for (const a of anchors) {
    const sx = Math.round((a.at[0] - minX) / CELL_FT);
    const sy = Math.round((a.at[1] - minY) / CELL_FT);
    if (sx < 0 || sy < 0 || sx >= w || sy >= h) {
      failed.push(a.id);
      why[a.id] = "anchor outside the drawing";
      continue;
    }
    if (walls[sy * w + sx] === 1) {
      failed.push(a.id);
      why[a.id] = "anchor lands on a wall";
      continue;
    }

    const seen = new Uint8Array(walls.length);
    const stack = [sy * w + sx];
    seen[sy * w + sx] = 1;
    const cells: number[] = [];
    let escaped = false;

    while (stack.length > 0 && cells.length <= MAX_ROOM_CELLS) {
      const i = stack.pop()!;
      cells.push(i);
      const x = i % w;
      const y = (i / w) | 0;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) {
        escaped = true;
        break;
      }
      for (const n of [i - 1, i + 1, i - w, i + w]) {
        if (n < 0 || n >= walls.length) continue;
        if (walls[n] === 1 || seen[n] === 1) continue;
        seen[n] = 1;
        stack.push(n);
      }
    }

    // Under ~12 SF is a leak into a wall cavity, not a room.
    const MIN_ROOM_CELLS = Math.round(12 / (CELL_FT * CELL_FT));
    if (escaped || cells.length > MAX_ROOM_CELLS || cells.length < MIN_ROOM_CELLS) {
      failed.push(a.id);
      why[a.id] = escaped
        ? "fill escaped to the sheet edge"
        : cells.length > MAX_ROOM_CELLS
          ? `fill leaked (${(cells.length * CELL_FT * CELL_FT).toFixed(0)}+ SF)`
          : `too small (${(cells.length * CELL_FT * CELL_FT).toFixed(1)} SF)`;
      continue;
    }

    let mask: Uint8Array = new Uint8Array(walls.length);
    for (const i of cells) mask[i] = 1;
    if (fillHoles) mask = fillEnclosedHoles(mask, w, h);
    rooms[a.id] = greedyRects(mask, grid);
  }

  return { rooms, failed, why };
}

/**
 * How small a disconnected patch has to be before it is raster noise.
 *
 * Both conditions must hold, deliberately. Area alone would be a bare
 * threshold; requiring that the patch ALSO contains no rectangle worth standing
 * on means a genuinely small balcony survives as long as it is a real surface
 * rather than a run of hairlines.
 *
 * The numbers come from this building. Its deck components measure 4.4, 12.4,
 * 34.3, 62.6, 81.7, 86.2, 107.9, 345.1 and 396.8 SF, and their widest single
 * rectangles are 1.88, 2.50, 11.38, 7.50, 14.25, 37.13, 31.50, 78.75 and 70.00
 * SF. Both measures separate the first two from the rest by a factor of about
 * three, and the thresholds sit in that gap.
 */
const SLIVER_MAX_SF = 20;
const SLIVER_MAX_RECT_SF = 5;

/** Connected components of a rectangle set, touching counting as connected. */
export function rectComponents(rects: readonly SlabRect[]): SlabRect[][] {
  const n = rects.length;
  const parent = [...Array(n).keys()];
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i]!)));
  const touches = (a: SlabRect, b: SlabRect): boolean =>
    a[0] <= b[0] + b[2] + 1e-6 &&
    b[0] <= a[0] + a[2] + 1e-6 &&
    a[1] <= b[1] + b[3] + 1e-6 &&
    b[1] <= a[1] + a[3] + 1e-6;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (touches(rects[i]!, rects[j]!)) parent[find(i)] = find(j);
    }
  }
  const groups = new Map<number, SlabRect[]>();
  rects.forEach((r, i) => {
    const k = find(i);
    groups.set(k, [...(groups.get(k) ?? []), r]);
  });
  return [...groups.values()];
}

/**
 * Drop disconnected patches too small to be a real surface.
 *
 * A diagonal edge rasterised at 0.25 ft leaves hairline spurs, and where such a
 * spur is separated from the mass it belongs to it becomes a patch of decking
 * floating in mid air with nothing under it. One was visible west of the
 * garage's south-west corner: four rects totalling 4.4 SF, the largest 1.88 SF,
 * hanging a few inches below the second floor.
 *
 * ⚠️ Several components is NORMAL and must stay so. This house has a rear deck,
 * an entry landing, an ADU terrace and a balcony — six legitimate components
 * across the two levels. Keeping only the largest would delete most of them.
 */
export function dropSlivers(rects: readonly SlabRect[]): {
  kept: SlabRect[];
  dropped: SlabRect[][];
} {
  const kept: SlabRect[] = [];
  const dropped: SlabRect[][] = [];
  for (const group of rectComponents(rects)) {
    const sf = group.reduce((s, r) => s + r[2] * r[3], 0);
    const widest = Math.max(...group.map((r) => r[2] * r[3]));
    if (sf < SLIVER_MAX_SF && widest < SLIVER_MAX_RECT_SF) dropped.push(group);
    else kept.push(...group);
  }
  return { kept, dropped };
}
