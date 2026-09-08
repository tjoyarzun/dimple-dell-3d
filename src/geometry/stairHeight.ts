/**
 * How high the stair is at a point in plan.
 *
 * Two things beside a stair have to follow it down: the guardrail, and — where
 * the stair is a well cut into the slope — the retaining wall holding the
 * ground back. Both were built flat, at their own level's floor plus their own
 * height, which beside a stair that descends a full storey leaves them
 * standing 11 ft proud at one end and buried at the other. The ADU stairwell
 * showed it worst: its rails came out as two flat bands, one at -8 and one at
 * +3, with the stair running diagonally between them.
 *
 * The elevation comes from the treads, which is the one part of a stair the
 * drawing states directly. No interpolation along a path: a stair with a
 * quarter turn has no single path parameter, and the nearest tread is both
 * simpler and exact — a tread IS a level surface at a known height.
 */
import type { HouseModel } from "../model/schema";

/** Top of tread `i` of a flight, in absolute feet. */
function treadTop(model: HouseModel, run: HouseModel["stairs"][number], i: number): number | null {
  const level = model.levels.find((l) => l.id === run.level);
  if (!level) return null;
  // Every flight climbs from treads[0]; `baseOffsetFt` carries the height the
  // flight below reached, so an upper flight starts at its landing.
  return level.elevation + run.baseOffsetFt + (i + 1) * run.riseFt;
}

export interface StairReach {
  /** Absolute elevation of the tread surface, feet. */
  topFt: number;
  /** How far the point is from that tread, feet. */
  distanceFt: number;
  stairId: string;
}

/**
 * The nearest tread to a plan point, within `maxFt`.
 *
 * `only` narrows the search to one stair, which matters where two stairs share
 * a landing: a rail on one of them must not pick up the other's height.
 *
 * `level` narrows it to flights measured from that floor, and is the difference
 * between a stair's own rail and the GUARD around the hole it comes up
 * through. Both sit right beside the same treads. The stair's rail rakes; the
 * guard is a floor edge and stays level — and raking it dragged the main
 * deck's guardrail from +3 down to -4.8, into the stairwell.
 */
export function nearestTread(
  model: HouseModel,
  at: readonly [number, number],
  maxFt = 6,
  only?: string,
  level?: string,
): StairReach | null {
  let best: StairReach | null = null;

  for (const run of model.stairs) {
    if (only !== undefined && run.stairId !== only) continue;
    if (level !== undefined && run.level !== level) continue;
    for (const [i, t] of run.treads.entries()) {
      // Distance to the tread LINE, not to its midpoint: a tread is 3 ft wide
      // and a rail sits at one end of it, half a tread away from the middle.
      const ax = t[0];
      const ay = t[1];
      const bx = t[2];
      const by = t[3];
      const dx = bx - ax;
      const dy = by - ay;
      const l2 = dx * dx + dy * dy;
      const u =
        l2 === 0 ? 0 : Math.max(0, Math.min(1, ((at[0] - ax) * dx + (at[1] - ay) * dy) / l2));
      const d = Math.hypot(at[0] - (ax + u * dx), at[1] - (ay + u * dy));
      if (d > maxFt) continue;
      if (best && d >= best.distanceFt) continue;
      const topFt = treadTop(model, run, i);
      if (topFt === null) continue;
      best = { topFt, distanceFt: d, stairId: run.stairId };
    }
  }

  return best;
}

/**
 * Which stair a run of railing or wall belongs to, if any.
 *
 * `minFraction` is how much of the run has to be near it, and the right value
 * depends on what is asking:
 *
 * - a RAILING on a stair runs along it, so most of the run should be near it.
 *   A low bar let a 39 ft deck rail, which merely ends beside a stair's head,
 *   take that stair's height along its entire length — 39 ft of guardrail at
 *   the elevation of somewhere else.
 * - a stairwell WALL is not so tidy. Those runs carry on past the well along
 *   the ADU's own west side, and the far end of a 14 ft run is nowhere near a
 *   5 ft flight. Requiring the whole run found a stair for only one of the
 *   four. They are gated by `Wall.stairwell` instead, which the extraction sets
 *   deliberately, so they can afford a low bar here.
 *
 * A run that carries on past its stair is not a reason to leave it flat: its
 * top follows the stair where the stair is and holds level beyond it, which is
 * what the ground does either side of a cut — see `stairProfile`.
 */
export function stairAlong(
  model: HouseModel,
  a: readonly [number, number],
  b: readonly [number, number],
  maxFt = 3,
  minFraction = 0.5,
  level?: string,
  samples = 8,
): string | null {
  const near = new Map<string, { count: number; best: number }>();
  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    const at: [number, number] = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    const hit = nearestTread(model, at, maxFt, undefined, level);
    if (!hit) continue;
    const seen = near.get(hit.stairId) ?? { count: 0, best: Infinity };
    seen.count++;
    seen.best = Math.min(seen.best, hit.distanceFt);
    near.set(hit.stairId, seen);
  }

  let winner: string | null = null;
  let bestCount = 0;
  for (const [id, seen] of near) {
    if (seen.count / (samples + 1) < minFraction) continue;
    if (seen.count > bestCount) {
      bestCount = seen.count;
      winner = id;
    }
  }
  return winner;
}

/**
 * Straighten a sampled stair profile into a rake.
 *
 * `stairProfile` answers with the nearest TREAD, so its samples are a
 * staircase: two samples that find the same tread come back at the same
 * height. That is right for asking "how high is the stair here" and wrong for
 * anything that lies along it. A handrail does not zigzag — it is a straight
 * line from the bottom nosing to the top one — and while the guards were solid
 * panels the sawtooth was hidden inside the mass. Drawn as a rail and four
 * cables, it was suddenly the most obvious thing about the stair.
 *
 * The shape is always a flat tail, a climb, and a flat tail: the run may begin
 * or end away from the flight, and `stairProfile` holds the end values across
 * those parts. So the tails are kept and only the climb between them is made
 * linear.
 */
export function rakeProfile(tops: number[]): number[] {
  const n = tops.length;
  if (n < 3) return [...tops];
  const first = tops[0]!;
  const last = tops[n - 1]!;
  if (Math.abs(last - first) < 1e-9) return [...tops];

  // Ends of the flat tails. Tread tops repeat exactly, so equality is sound;
  // the epsilon is only against arithmetic drift.
  let lo = 0;
  while (lo < n - 1 && Math.abs(tops[lo + 1]! - first) < 1e-9) lo++;
  let hi = n - 1;
  while (hi > 0 && Math.abs(tops[hi - 1]! - last) < 1e-9) hi--;
  if (hi <= lo) return [...tops];

  const out = [...tops];
  for (let i = lo; i <= hi; i++) {
    out[i] = first + ((last - first) * (i - lo)) / (hi - lo);
  }
  return out;
}

/**
 * Top of the stair along a run, sampled, as absolute elevations.
 *
 * Where a sample has no tread within reach — the run carries on past the stair
 * — it HOLDS the last height rather than dropping to nothing, and the leading
 * samples are back-filled with the first known one. That is what the ground
 * does either side of a cut: it levels off at the elevation the stair reached.
 *
 * Narrowed to one stair, so a run beside a switchback does not pick up heights
 * from a flight on the other side of the landing.
 */
export function stairProfile(
  model: HouseModel,
  a: readonly [number, number],
  b: readonly [number, number],
  stairId: string,
  level?: string,
  samples = 16,
  maxFt = 6,
): number[] | null {
  const raw: (number | null)[] = [];
  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    const at: [number, number] = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    raw.push(nearestTread(model, at, maxFt, stairId, level)?.topFt ?? null);
  }

  /*
   * Null rather than a profile of zeros when nothing is found.
   *
   * Zeros are not a neutral answer — they are an ELEVATION, and placing a rail
   * at absolute zero puts it at the upper floor wherever it happens to be. It
   * read as correct only because the upper floor of this house is the zero
   * datum. The caller falls back to a flat run instead.
   */
  if (raw.every((v) => v === null)) return null;

  // Hold the last known height where the run carries on past the stair, and
  // back-fill the start with the first, so the ends level off.
  const out: number[] = [];
  let last = raw.find((v) => v !== null)!;
  for (const v of raw) {
    if (v !== null) last = v;
    out.push(last);
  }
  return out;
}
