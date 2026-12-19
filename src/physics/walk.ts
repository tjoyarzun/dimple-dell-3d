/**
 * One frame of walking, as a pure function: WalkMode calls it, and the tests
 * walk the stairs with it, which a mounted component in node could not.
 */
import type { HouseModel } from "../model/schema";
import type { PlanOffset } from "../geometry/coords";
import { buildBarriers, resolveCollisions, PLAYER_RADIUS_FT, type Barrier } from "./collide";
import { buildSurfaces, levelOfFoot, standAt, type Surfaces } from "./surfaces";

/**
 * Collision radius on a stair or landing. At full radius the walker is pinned
 * between a stairwell's walls, which are barely wider than the flight.
 */
const STAIR_RADIUS_FT = 0.3;

export interface Walker {
  x: number;
  z: number;
  /** World Y of the feet. */
  foot: number;
  level: string;
}

export interface WalkWorld {
  model: HouseModel;
  off: PlanOffset;
  surfaces: Surfaces;
  barriers: (levelId: string) => Barrier[];
}

export function walkWorld(model: HouseModel, off: PlanOffset): WalkWorld {
  const cache = new Map<string, Barrier[]>();
  return {
    model,
    off,
    surfaces: buildSurfaces(model, off),
    barriers: (id) => {
      let b = cache.get(id);
      if (!b) cache.set(id, (b = buildBarriers(model, id)));
      return b;
    },
  };
}

/** Move by (dx, dz) in world feet, then settle onto whatever is underfoot. */
export function stepWalker(w: WalkWorld, me: Walker, dx: number, dz: number): Walker {
  const barriers = w.barriers(me.level);
  let { x, z, foot } = me;
  const under = standAt(w.surfaces, x, z, foot);

  if (dx !== 0 || dz !== 0) {
    const radius = under && under.kind !== "floor" ? STAIR_RADIUS_FT : PLAYER_RADIUS_FT;
    const tryAt = (tx: number, tz: number) => {
      const p = resolveCollisions(tx, tz, barriers, radius, 4, foot);
      const s = standAt(w.surfaces, p.x, p.z, foot);
      return s ? { ...p, y: s.y } : null;
    };
    // The whole move, else each axis alone, so a blocked step slides along it.
    const to = tryAt(x + dx, z + dz) ?? tryAt(x + dx, z) ?? tryAt(x, z + dz);
    if (to) {
      x = to.x;
      z = to.z;
      foot = to.y;
    }
  } else if (under) {
    foot = under.y;
  }

  return { x, z, foot, level: levelOfFoot(w.model, w.off, foot) };
}
