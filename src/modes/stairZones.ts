/**
 * The walkthrough's stair surfaces, as data and a pure lookup.
 *
 * Lifted out of WalkMode so it can be tested: vitest runs in node and cannot
 * mount the component, and the question this answers — which stair surface is
 * under the player — is exactly the one that went wrong.
 */
import type { HouseModel } from "../model/schema";
import { planToWorldXZ, type PlanOffset } from "../geometry/coords";

export interface StairZone {
  fromLevel: string;
  toLevel: string;
  /** Foot and head of the climb, in world XZ. */
  bx: number;
  bz: number;
  tx: number;
  tz: number;
  halfWidth: number;
  /** World Y at the foot and head of THIS flight — a floor or a landing. */
  bottomY: number;
  topY: number;
  arrivesAtBottom: boolean;
  arrivesAtTop: boolean;
}

/**
 * How far a stair surface can be from the player's feet and still be the one
 * they are on: a little over a riser. Any further is another storey of the
 * same stair, passing overhead or underfoot.
 */
export const MAX_STEP_FT = 0.75;

/** One zone per stair connection, in world coordinates. */
export function stairZones(model: HouseModel, off: PlanOffset): StairZone[] {
  return model.stairConnections.map((c) => {
    const [bx, bz] = planToWorldXZ(c.bottom, off);
    const [tx, tz] = planToWorldXZ(c.top, off);
    return {
      fromLevel: c.fromLevel,
      toLevel: c.toLevel,
      bx,
      bz,
      tx,
      tz,
      halfWidth: c.widthFt / 2 + 0.5,
      /*
       * This FLIGHT's own ends, not the two levels'.
       *
       * A zone is one flight, so its foot may be a landing rather than a
       * floor. Using the level elevations here would make every flight climb
       * the whole storey, which on a switchback meant walking 4 ft and rising
       * 11 — and the same numbers then teleported the player upstairs from
       * the mid-stair landing.
       */
      bottomY: c.bottomFt + off.y,
      topY: c.topFt + off.y,
      arrivesAtBottom: c.arrivesAtBottom,
      arrivesAtTop: c.arrivesAtTop,
    };
  });
}

/**
 * The stair surface under a point, with how far along its flight it is.
 *
 * Zones are strips in PLAN, and a stair that turns twice stacks itself: the
 * top flight of the main stair passes straight over the bottom step, and its
 * strip covers the downstairs vestibule. Taking the first strip that
 * contained the point lifted a player standing in that vestibule to the
 * upper floor. So the strip has to be at the height of the player's feet —
 * within a step — and the closest such one wins.
 */
export function zoneAt(
  zones: readonly StairZone[],
  x: number,
  z: number,
  footY: number,
  levelId: string,
): { zone: StairZone; t: number } | null {
  let best: { zone: StairZone; t: number } | null = null;
  let bestDy = Infinity;
  for (const zone of zones) {
    if (zone.fromLevel !== levelId && zone.toLevel !== levelId) continue;
    const dx = zone.tx - zone.bx;
    const dz = zone.tz - zone.bz;
    const len2 = dx * dx + dz * dz;
    if (len2 < 1e-6) continue;
    const t = ((x - zone.bx) * dx + (z - zone.bz) * dz) / len2;
    if (t < -0.2 || t > 1.2) continue;
    const c = Math.max(0, Math.min(1, t));
    if (Math.hypot(x - (zone.bx + dx * c), z - (zone.bz + dz * c)) > zone.halfWidth) continue;
    const dy = Math.abs(zone.bottomY + (zone.topY - zone.bottomY) * c - footY);
    if (dy > MAX_STEP_FT || dy >= bestDy) continue;
    bestDy = dy;
    best = { zone, t };
  }
  return best;
}
