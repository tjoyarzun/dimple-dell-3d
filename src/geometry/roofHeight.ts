/**
 * How high the roof is above a point in plan.
 *
 * Needed because walls have to STOP at the roof, and the roof slopes. A wall
 * given one flat height either leaves a wedge of daylight where the roof rises
 * away from it, or pokes through where the roof falls — and under the tower the
 * gap was the full 11 ft between an 11 ft wall and a 22 ft soffit.
 */
import type { HouseModel, Roof } from "../model/schema";

/** Height of a roof plane's TOP surface at a plan point. */
export function planeTopAt(plane: Roof, at: readonly [number, number]): number {
  return (
    plane.topFt +
    (at[0] - plane.originAt[0]) * plane.gradient[0] +
    (at[1] - plane.originAt[1]) * plane.gradient[1]
  );
}

/** Does this plane's footprint cover the point? */
function covers(plane: Roof, at: readonly [number, number], slackFt: number): boolean {
  return plane.rects.some(
    (r) =>
      at[0] >= r[0] - slackFt &&
      at[0] <= r[0] + r[2] + slackFt &&
      at[1] >= r[1] - slackFt &&
      at[1] <= r[1] + r[3] + slackFt,
  );
}

/**
 * Underside of the roof above a plan point, in feet above the level's floor —
 * or null where no plane covers it.
 *
 * The HIGHEST plane wins where two overlap. The tower and the plane beside it
 * share a boundary, and a wall on that line must reach the taller of the two or
 * the tower is left open along one side.
 *
 * `slackFt` lets a wall exactly on a plane's edge still find it; without it the
 * walls bounding a plane — which is most of them — fall between planes and get
 * no roof at all.
 */
export function roofUndersideAt(
  model: HouseModel,
  levelId: string,
  at: readonly [number, number],
  slackFt = 2,
): number | null {
  /*
   * Exact coverage first, slack only as a fallback.
   *
   * Taking the max across the slack in one pass was wrong: a wall standing
   * under the 13 ft plane but a foot from the tower took the tower's 22 ft
   * soffit and then poked straight through the roof it was actually under. Five
   * walls did that. So a point inside a plane uses only the planes it is really
   * inside; the slack exists purely for a wall sitting exactly on an edge,
   * which is most of them.
   */
  const pick = (slack: number): number | null => {
    let best: number | null = null;
    for (const plane of model.roof) {
      if (plane.level !== levelId) continue;
      if (!covers(plane, at, slack)) continue;
      const underside = planeTopAt(plane, at) - plane.thicknessFt;
      if (best === null || underside > best) best = underside;
    }
    return best;
  };
  return pick(0) ?? pick(slackFt);
}
