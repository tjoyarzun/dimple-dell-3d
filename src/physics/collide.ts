/**
 * Walkthrough collision. Purely 2D, no physics engine.
 *
 * The player is a circle in plan; walls are line segments inflated by half
 * their thickness. Doorways are handled by REMOVING the door's span from the
 * barrier, so a wall with a door becomes two barriers with a walkable gap —
 * the header above the door is visible in the mesh but is not something you can
 * bump into, which is correct for a walker who never leaves the floor.
 *
 * Windows are deliberately not gaps: you cannot walk through a window.
 *
 * This is ~100 lines and directly unit-testable, which a rigid-body engine or
 * mesh raycasting would not be.
 */
import type { HouseModel } from "../model/schema";
import { frameToWorldXZ, planOffset, planToWorldXZ } from "../geometry/coords";
import { RAILING_HEIGHT_FT, drawnRailings } from "../geometry/buildFeatures";
import { BODY_HEIGHT_FT, MAX_STEP_FT } from "./surfaces";

export interface Barrier {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  /** Half the wall thickness — the player must stay this far off the centreline. */
  half: number;
  /**
   * World Y of the barrier's base, sampled from a to b, and how tall it is.
   * Omitted for a wall, which fills its storey. A rail stands on its stair and
   * a raised sill is a wall only up to the sill, so either blocks only a
   * walker whose body it reaches.
   */
  base?: readonly number[];
  height?: number;
}

/** The wall over a door's head, as a barrier: taller than anything walks under it. */
const STOREY_ABOVE_HEAD_FT = 100;

/** Rails are thin; this is half a post. */
const RAIL_HALF_FT = 0.06;

/** Player radius in feet: roughly a shoulder width, so you cannot slip through jambs. */
export const PLAYER_RADIUS_FT = 0.9;
/** Eye height above the floor. */
export const EYE_HEIGHT_FT = 5.5;

/**
 * Barriers for one level, with door openings cut out.
 *
 * A door's gap is widened slightly at each side: the opening in the mesh is the
 * door's nominal width, and a player of finite radius cannot pass through a gap
 * of exactly that width without clipping the jamb.
 */
export function buildBarriers(model: HouseModel, levelId: string): Barrier[] {
  const off = planOffset(model);
  const out: Barrier[] = [];
  const sills: Barrier[] = [];
  const floorY = (model.levels.find((l) => l.id === levelId)?.elevation ?? 0) + off.y;

  for (const wall of model.walls) {
    if (wall.level !== levelId) continue;
    const frame = model.frames.find((f) => f.id === wall.frame);
    if (!frame) continue;

    const [ax, az] = frameToWorldXZ(wall.start, frame, off);
    const [bx, bz] = frameToWorldXZ(wall.end, frame, off);
    const length = Math.hypot(bx - ax, bz - az);
    if (length < 1e-6) continue;

    // Door spans along the wall, as [start, end] fractions of its length.
    const gaps: [number, number][] = [];
    for (const o of wall.openings) {
      const spec = model.openings[o.ref];
      if (!spec || spec.kind !== "door") continue;
      const pad = PLAYER_RADIUS_FT * 0.35;
      const span: [number, number] = [
        Math.max(0, o.offset - pad),
        Math.min(length, o.offset + spec.width + pad),
      ];
      gaps.push(span);
      /*
       * A door off its floor is wall below its sill and above its head.
       * D101A opens 6.7 ft up the basement wall, onto the stair's landing:
       * from the basement floor it is a wall, from the landing a doorway, and
       * the same door placed on the main floor's wall is all header there.
       * The placement's own sill, not the type's, which is 0 for every door.
       */
      const sill = o.sill ?? spec.sill ?? 0;
      if (Math.abs(sill) > 0.1) {
        const seg = {
          ax: ax + ((bx - ax) * span[0]) / length,
          az: az + ((bz - az) * span[0]) / length,
          bx: ax + ((bx - ax) * span[1]) / length,
          bz: az + ((bz - az) * span[1]) / length,
          half: wall.thickness / 2,
        };
        if (sill > 0) sills.push({ ...seg, base: [floorY, floorY], height: sill });
        const head = floorY + sill + spec.height;
        sills.push({ ...seg, base: [head, head], height: STOREY_ABOVE_HEAD_FT });
      }
    }
    gaps.sort((p, q) => p[0] - q[0]);

    // Emit the stretches of wall BETWEEN the gaps.
    let cursor = 0;
    const emit = (from: number, to: number): void => {
      if (to - from < 0.05) return;
      const t0 = from / length;
      const t1 = to / length;
      out.push({
        ax: ax + (bx - ax) * t0,
        az: az + (bz - az) * t0,
        bx: ax + (bx - ax) * t1,
        bz: az + (bz - az) * t1,
        half: wall.thickness / 2,
      });
    };
    for (const [g0, g1] of gaps) {
      emit(cursor, g0);
      cursor = Math.max(cursor, g1);
    }
    emit(cursor, length);
  }

  // The railings the scene draws on this level, standing where it draws them.
  for (const r of drawnRailings(model, levelId)) {
    const [ax, az] = planToWorldXZ([r.a[0], r.a[1]], off);
    const [bx, bz] = planToWorldXZ([r.b[0], r.b[1]], off);
    out.push({
      ax,
      az,
      bx,
      bz,
      half: RAIL_HALF_FT,
      base: r.foot.map((y) => y + off.y),
      height: RAILING_HEIGHT_FT,
    });
  }

  return [...out, ...sills];
}

/** Does a barrier with a base reach the body of a walker whose feet are at `foot`? */
function reaches(b: Barrier, t: number, foot: number): boolean {
  if (!b.base || b.height === undefined) return true;
  const f = t * (b.base.length - 1);
  const lo = Math.floor(f);
  const hi = Math.min(b.base.length - 1, lo + 1);
  const base = b.base[lo]! + (b.base[hi]! - b.base[lo]!) * (f - lo);
  // Steppable over, or passing overhead, is not in the way.
  return base + b.height > foot + MAX_STEP_FT && base < foot + BODY_HEIGHT_FT;
}

function closestOnSegment(
  px: number,
  pz: number,
  b: Barrier,
): { x: number; z: number; d: number; t: number } {
  const dx = b.bx - b.ax;
  const dz = b.bz - b.az;
  const l2 = dx * dx + dz * dz;
  let t = l2 === 0 ? 0 : ((px - b.ax) * dx + (pz - b.az) * dz) / l2;
  t = Math.max(0, Math.min(1, t));
  const x = b.ax + t * dx;
  const z = b.az + t * dz;
  return { x, z, d: Math.hypot(px - x, pz - z), t };
}

/**
 * Push the player out of any barrier they have entered.
 *
 * Iterated a few times because resolving one wall can push the player into
 * another — which is exactly what happens in a corner, where two walls meet.
 */
export function resolveCollisions(
  x: number,
  z: number,
  barriers: Barrier[],
  radius = PLAYER_RADIUS_FT,
  iterations = 4,
  /** World Y of the walker's feet. Omitted, every barrier is in the way. */
  foot?: number,
): { x: number; z: number } {
  let px = x;
  let pz = z;

  for (let i = 0; i < iterations; i++) {
    let moved = false;
    for (const b of barriers) {
      const need = radius + b.half;
      const c = closestOnSegment(px, pz, b);
      if (c.d >= need) continue;
      if (foot !== undefined && !reaches(b, c.t, foot)) continue;

      if (c.d < 1e-6) {
        // Dead centre on the line: push along the segment's normal.
        const nx = -(b.bz - b.az);
        const nz = b.bx - b.ax;
        const n = Math.hypot(nx, nz) || 1;
        px += (nx / n) * need;
        pz += (nz / n) * need;
      } else {
        const push = (need - c.d) / c.d;
        px += (px - c.x) * push;
        pz += (pz - c.z) * push;
      }
      moved = true;
    }
    if (!moved) break;
  }

  return { x: px, z: pz };
}

/** Does a straight move from A to B cross a barrier? Used only by tests. */
export function blocked(
  fromX: number,
  fromZ: number,
  toX: number,
  toZ: number,
  barriers: Barrier[],
  radius = PLAYER_RADIUS_FT,
): boolean {
  const steps = Math.max(2, Math.ceil(Math.hypot(toX - fromX, toZ - fromZ) / 0.1));
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const x = fromX + (toX - fromX) * t;
    const z = fromZ + (toZ - fromZ) * t;
    const r = resolveCollisions(x, z, barriers, radius);
    if (Math.hypot(r.x - x, r.z - z) > 1e-6) return true;
  }
  return false;
}
