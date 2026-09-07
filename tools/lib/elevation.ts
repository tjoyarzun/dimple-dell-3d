/**
 * Measure the roof against the drawn elevations.
 *
 * The roof planes come from A103 with their extents and slope directions, but
 * A103 does not say how HIGH any of them is. Until now each plane's eave was
 * inferred from what sits under it — a stated ceiling plus the rafter depth —
 * which is only sound where the ceiling follows the roof. Over a flat ceiling
 * the roof can be anywhere above it, and inferring otherwise made the roof hug
 * the ceiling.
 *
 * The elevations draw the roof directly, so this measures it there instead.
 *
 * ## Registering an elevation without the collinearity trap
 *
 * Fitting a view's position from its own tags does not work: an elevation shows
 * one wall, so every mark tag on it lies in that wall and the anchors are
 * collinear — a good residual then says nothing about the view's bearing. See
 * agent-docs/extraction.md.
 *
 * This does not fit anything. An elevation looks square-on at a wall, so its
 * BEARING is that wall's bearing, which is already known from the plan. That
 * leaves one unknown, the origin along the view, and a single door tag fixes
 * it. Two independent checks confirm the result on A202's rear elevation:
 *
 *   - D110, a door on the OTHER level, projects to view x 36.4 against its own
 *     tag at 36.9, and to 0.1 ft of the rear wall's own plane;
 *   - the tower, whose height comes from A201's stated T.O. ROOF and not from
 *     this method at all, matches the drawn silhouette to 0.02 ft.
 *
 * The second is the control that makes the whole measurement trustworthy, and
 * it is the reason A201's front elevation is NOT used: registered the same way,
 * it puts the tower out by up to 11 ft, so something about that view — its
 * anchor tag or its handedness — is wrong, and a measurement taken from it
 * would be worse than the inference it replaces.
 *
 * ## What a silhouette can and cannot say
 *
 * The drawn maximum over a view x is an UPPER BOUND on everything at that x,
 * whatever its depth. So it can prove a plane too high, and it can only fix a
 * plane's height where that plane is the topmost thing in the model across a
 * wide enough band to be sure the bound belongs to it.
 */
import { readDxf, toFeet } from "./dxf.ts";
import type { SlabRect } from "./slab.ts";

export interface ElevationView {
  /** Sheet basename under tools/out, without the extension. */
  sheet: string;
  /** Human name, for the build log. */
  name: string;
  /** Opening whose mark tag anchors the origin. */
  anchorRef: string;
  /** View x of that tag, feet, read off the sheet. */
  anchorViewX: number;
  /**
   * Plan bearing of INCREASING view x, degrees.
   *
   * Stated, not inherited. This was originally taken from the anchor's host
   * wall — until that wall was replaced by one drawn the other way round, which
   * silently mirrored the whole view and "measured" the tower 7.14 ft out. A
   * wall's start-to-end direction is an artefact of extraction order and must
   * never be load-bearing.
   */
  bearingDeg: number;
  /** View x range this elevation occupies; other views on the sheet are cut. */
  band: [number, number];
}

/**
 * The rear elevation on A202, and only it.
 *
 * `anchorViewX` is where A202 puts the D202 door tag. The other three views on
 * A201/A202 are deliberately absent: A201's fails its own control (see above)
 * and the two side views have no anchor whose plan position is certain.
 */
export const ELEVATION_VIEWS: ElevationView[] = [
  {
    sheet: "a202",
    name: "A202 rear",
    anchorRef: "D-144x100",
    anchorViewX: 23.8,
    // The rear wall's own bearing, which is also the bi-fold block's rotation.
    bearingDeg: 159.7,
    band: [-12, 60],
  },
];

interface WallLike {
  frame: string;
  start: readonly [number, number];
  end: readonly [number, number];
  openings: { ref: string; offset: number }[];
}

interface FrameLike {
  id: string;
  rotationDeg: number;
  origin?: readonly [number, number];
}

/**
 * Plan point -> view x, or null when the anchor opening is not in the model.
 *
 * The view's BEARING is stated in the config; the anchor opening supplies only
 * the ORIGIN — its centre in plan, which is invariant under the host wall being
 * drawn either way round (the offset is measured from whichever end is `start`,
 * so the two cancel).
 */
export function registerElevation(
  view: ElevationView,
  walls: WallLike[],
  frames: FrameLike[],
  openings: Record<string, { width: number }>,
): ((at: readonly [number, number]) => number) | null {
  const host = walls.find((w) => w.openings.some((o) => o.ref === view.anchorRef));
  const ref = host?.openings.find((o) => o.ref === view.anchorRef);
  const spec = openings[view.anchorRef];
  const frame = frames.find((f) => f.id === host?.frame);
  if (!host || !ref || !spec || !frame) return null;

  const rad = (frame.rotationDeg * Math.PI) / 180;
  const ox = frame.origin?.[0] ?? 0;
  const oy = frame.origin?.[1] ?? 0;
  const toPlan = (p: readonly [number, number]): [number, number] => [
    p[0] * Math.cos(rad) - p[1] * Math.sin(rad) + ox,
    p[0] * Math.sin(rad) + p[1] * Math.cos(rad) + oy,
  ];
  const a = toPlan(host.start);
  const b = toPlan(host.end);
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (len < 1e-6) return null;

  // The anchor's centre in plan, along its own wall.
  const along = ref.offset + spec.width / 2;
  const cx = a[0] + ((b[0] - a[0]) / len) * along;
  const cy = a[1] + ((b[1] - a[1]) / len) * along;

  const vr = (view.bearingDeg * Math.PI) / 180;
  const ux = Math.cos(vr);
  const uy = Math.sin(vr);

  return (at) => view.anchorViewX + ((at[0] - cx) * ux + (at[1] - cy) * uy);
}

/** Highest drawn roof line at a view x, or null where the sheet draws none. */
export function drawnRoofTop(
  view: ElevationView,
  dxfDir: string,
): (viewX: number) => number | null {
  const lines = readDxf(`${dxfDir}/${view.sheet}.dxf`)
    .filter((e) => e.type === "LINE" && e.a && e.b && e.layer.startsWith("A-ROOF"))
    .map((e) => ({
      x1: toFeet(e.a![0]),
      y1: toFeet(e.a![1]),
      x2: toFeet(e.b![0]),
      y2: toFeet(e.b![1]),
    }))
    .filter((s) => Math.max(s.x1, s.x2) > view.band[0] && Math.min(s.x1, s.x2) < view.band[1]);

  return (viewX) => {
    let best: number | null = null;
    for (const s of lines) {
      const lo = Math.min(s.x1, s.x2);
      const hi = Math.max(s.x1, s.x2);
      if (viewX < lo - 0.01 || viewX > hi + 0.01) continue;
      const t = Math.abs(s.x2 - s.x1) < 1e-9 ? 0 : (viewX - s.x1) / (s.x2 - s.x1);
      const y = s.y1 + t * (s.y2 - s.y1);
      if (best === null || y > best) best = y;
    }
    return best;
  };
}

export interface PlaneLike {
  id: string;
  /** Height fixed independently of the elevations, so it can act as control. */
  tower?: boolean;
  topFt: number;
  gradient: readonly [number, number];
  originAt: readonly [number, number];
  rects: SlabRect[];
}

export interface PlaneMeasurement {
  id: string;
  /** This plane's height is independent, so it checks the registration. */
  isControl: boolean;
  /** Feet of view x over which this plane is the model's topmost. */
  topmostFt: number;
  /** Median (model - drawn) over that band, feet. Positive means too high. */
  deltaFt: number;
  view: string;
}

const heightAt = (p: PlaneLike, at: readonly [number, number]): number =>
  p.topFt + (at[0] - p.originAt[0]) * p.gradient[0] + (at[1] - p.originAt[1]) * p.gradient[1];

/** Sample step across a plane's rects, feet. Fine enough for a 0.25 ft raster. */
const SAMPLE_FT = 0.25;

/**
 * Compare each plane against the drawn silhouette where it is topmost.
 *
 * One measurement per plane per view. A plane that is never the topmost thing
 * gets no measurement at all rather than a misleading one, because the bound it
 * would be compared against belongs to whatever is above it.
 */
export function measureRoofPlanes(
  views: ElevationView[],
  planes: PlaneLike[],
  walls: WallLike[],
  frames: FrameLike[],
  openings: Record<string, { width: number }>,
  dxfDir: string,
): PlaneMeasurement[] {
  const out: PlaneMeasurement[] = [];

  for (const view of views) {
    const viewX = registerElevation(view, walls, frames, openings);
    if (!viewX) continue;
    const drawn = drawnRoofTop(view, dxfDir);

    // Highest point of each plane in each 1 ft column of the view.
    const columns = new Map<number, Map<string, number>>();
    for (const p of planes) {
      for (const [rx, ry, rw, rh] of p.rects) {
        for (let sx = rx + SAMPLE_FT / 2; sx < rx + rw; sx += SAMPLE_FT) {
          for (let sy = ry + SAMPLE_FT / 2; sy < ry + rh; sy += SAMPLE_FT) {
            const col = Math.round(viewX([sx, sy]));
            const h = heightAt(p, [sx, sy]);
            const byPlane = columns.get(col) ?? new Map<string, number>();
            byPlane.set(p.id, Math.max(byPlane.get(p.id) ?? -Infinity, h));
            columns.set(col, byPlane);
          }
        }
      }
    }

    const deltas = new Map<string, number[]>();
    for (const [col, byPlane] of columns) {
      const d = drawn(col);
      if (d === null) continue;
      let top: [string, number] | null = null;
      for (const entry of byPlane) if (!top || entry[1] > top[1]) top = entry;
      if (!top) continue;
      const list = deltas.get(top[0]) ?? [];
      list.push(top[1] - d);
      deltas.set(top[0], list);
    }

    const measured: PlaneMeasurement[] = [];
    for (const [id, list] of deltas) {
      const sorted = [...list].sort((a, b) => a - b);
      measured.push({
        id,
        isControl: planes.find((p) => p.id === id)?.tower === true,
        topmostFt: list.length,
        deltaFt: sorted[Math.floor(sorted.length / 2)]!,
        view: view.name,
      });
    }

    /*
     * The control decides whether ANY of this view is usable.
     *
     * A gate, not a report. The tower's height comes from A201's stated
     * T.O. ROOF rather than from here, so its delta measures the registration.
     * When a change to wall detection silently mirrored this view, the tower
     * read 7.14 ft out and every other number was equally worthless — and they
     * were applied anyway, because the control was only being printed.
     */
    const control = measured.find((m) => m.isControl && m.topmostFt >= MIN_TOPMOST_FT);
    if (!control) {
      out.push(...measured.map((m) => ({ ...m, topmostFt: 0 })));
      continue;
    }
    if (Math.abs(control.deltaFt) > CONTROL_TOLERANCE_FT) {
      out.push({ ...control, topmostFt: 0 });
      continue;
    }
    out.push(...measured);
  }

  return out;
}

/**
 * Least topmost band that makes a measurement usable, feet of view x.
 *
 * A plane topmost over only a few feet is usually topmost by a hair, at the very
 * edge of a neighbour, where a one-column registration error changes the
 * answer. The two planes that clear this on A202 are the tower, which agrees to
 * 0.02 ft and so acts as the control, and the vaulted plane over the living
 * room, which agrees to 0.05 ft.
 */
export const MIN_TOPMOST_FT = 8;

/** Delta below which a plane is left alone, feet. Roughly the roof's own depth. */
export const HEIGHT_TOLERANCE_FT = 0.5;

/**
 * How far the CONTROL may be out before the whole view is discarded.
 *
 * The tower's height comes from A201's stated `T.O. ROOF`, not from any of
 * this, so its delta measures the registration rather than the roof. When the
 * registration was right it read 0.02 ft.
 *
 * This is a gate, not a report. A mirrored view once read the tower 7.14 ft out
 * and every other number from it was equally meaningless — but the corrections
 * were applied anyway, because the control was only being printed. Nothing is
 * applied from a view that fails here.
 */
export const CONTROL_TOLERANCE_FT = 0.35;
