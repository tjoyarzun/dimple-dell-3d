/**
 * Ceiling heights from the reflected ceiling plans (A401, A402).
 *
 * The RCP is the right source for this and the elevations are the wrong one.
 * An RCP is a plan view of the same building, so once its view is registered it
 * needs no projection maths at all — a callout at (x, y) is simply the ceiling
 * height at that point in the plan.
 *
 * Registration. Revit lays the RCP view out on the sheet at an offset from the
 * model origin, but it offsets X only: the wall extents of a101/a401 and
 * a102/a402 share their Y bounds to 13 decimal places. So the transform is a
 * single number, found by voting: for every pair of wall segments that agree in
 * length, bearing and Y, record the X difference. On A402 the vote is
 * overwhelming — 44 of 44 matching pairs inside a 0.16 ft spread.
 *
 * Why not the elevations. They also carry heights, but every window on an
 * elevation lies in the one wall being viewed, so the mark tags are collinear in
 * plan and cannot determine the view's bearing — a fit through them looks
 * excellent (0.03 ft RMS) while being degenerate. The RCP has no such problem.
 */
import { readDxf, segmentsOnLayers, segLen, segBear, toFeet, type DxfEntity } from "./dxf.ts";

/** Layers whose geometry appears identically on the plan and its RCP. */
const WALL_LAYERS = new Set(["A-WALL", "I-WALL", "S-FNDN"]);

/**
 * The RCP view is placed to the +X side of the model geometry; the plan sits at
 * the model's own (negative) coordinates. This splits the two bands.
 */
const BAND_X = -100;

export interface Registration {
  /** Add to a plan X to reach the RCP view; subtract to come back. */
  dx: number;
  /** Segment pairs supporting it, and their spread in feet. */
  matches: number;
  spreadFt: number;
}

/**
 * Solve the RCP view's X offset by voting over wall segments that agree in
 * length, bearing and Y. Returns null when too few pairs agree to trust it.
 */
export function registerRcp(planPath: string, rcpPath: string): Registration | null {
  const plan = segmentsOnLayers(readDxf(planPath), WALL_LAYERS).filter((s) => s.a[0] < BAND_X);
  const rcp = segmentsOnLayers(readDxf(rcpPath), WALL_LAYERS).filter((s) => s.a[0] >= BAND_X);

  const deltas: number[] = [];
  for (const r of rcp) {
    const rl = segLen(r);
    if (rl < 1) continue;
    const rb = segBear(r);
    for (const p of plan) {
      if (Math.abs(segLen(p) - rl) > 0.05) continue;
      if (Math.abs(segBear(p) - rb) > 1) continue;
      if (Math.abs(p.a[1] - r.a[1]) > 0.05 || Math.abs(p.b[1] - r.b[1]) > 0.05) continue;
      deltas.push(r.a[0] - p.a[0]);
    }
  }
  if (deltas.length < 8) return null;

  // Cluster around the median: stray coincidental matches sit far away.
  deltas.sort((a, b) => a - b);
  const median = deltas[Math.floor(deltas.length / 2)]!;
  const near = deltas.filter((d) => Math.abs(d - median) < 0.3);
  if (near.length < 8) return null;

  return {
    dx: near.reduce((a, b) => a + b, 0) / near.length,
    matches: near.length,
    spreadFt: Math.max(...near) - Math.min(...near),
  };
}

/** A ceiling height stated on the RCP, in PLAN coordinates. */
export interface CeilingCallout {
  heightFt: number;
  at: [number, number];
}

/** `11' - 0"` and `8' - 11 1/2"`. */
const FEET_INCHES = /^(\d+)' - (\d+)(?:\s+(\d+)\/(\d+))?"$/;

/**
 * Ceiling-height callouts, moved into plan coordinates.
 *
 * The RCP is dense with ordinary dimension strings — soffit widths, fixture
 * setbacks — in the same format, so the height range does the filtering. A
 * ceiling under 8 ft is not one in this house (the lowest stated is 9'-0"), and
 * nothing above 30 ft is a ceiling.
 */
export function ceilingCallouts(
  entities: DxfEntity[],
  dx: number,
  minFt = 8,
  maxFt = 30,
): CeilingCallout[] {
  const out: CeilingCallout[] = [];
  for (const e of entities) {
    if (e.type !== "TEXT" && e.type !== "MTEXT") continue;
    if (!e.text) continue;
    const m = FEET_INCHES.exec(e.text);
    if (!m) continue;
    const ft = Number(m[1]) + Number(m[2]) / 12 + (m[3] ? Number(m[3]) / Number(m[4]) / 12 : 0);
    if (ft < minFt || ft > maxFt) continue;
    // MTEXT carries its position in `a`; only INSERT populates `at`.
    const p = e.at ?? e.a;
    if (!p) continue;
    out.push({ heightFt: ft, at: [toFeet(p[0]) - dx, toFeet(p[1])] });
  }
  return out;
}

/**
 * Assign each callout to its nearest room label.
 *
 * A callout sits inside the room it describes, a few feet from the room tag, so
 * nearest-label is unambiguous in practice — the worst match on A402 is 8.9 ft
 * and every one lands in the right room. `maxDistanceFt` rejects a callout that
 * belongs to a room this level does not have a label for.
 */
export function assignCeilings(
  callouts: CeilingCallout[],
  labels: { num: string; at: [number, number] }[],
  maxDistanceFt = 12,
): Map<string, number> {
  const out = new Map<string, number>();
  for (const c of callouts) {
    let best: { num: string; d: number } | null = null;
    for (const l of labels) {
      const d = Math.hypot(l.at[0] - c.at[0], l.at[1] - c.at[1]);
      if (!best || d < best.d) best = { num: l.num, d };
    }
    if (!best || best.d > maxDistanceFt) continue;
    // Where a room carries two callouts they agree; keep the lower if not.
    const prev = out.get(best.num);
    out.set(best.num, prev === undefined ? c.heightFt : Math.min(prev, c.heightFt));
  }
  return out;
}
