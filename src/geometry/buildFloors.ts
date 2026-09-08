/**
 * Floor slabs, one merged geometry per level.
 *
 * The model stores each level's floor as axis-aligned rectangles in plan
 * coordinates (see tools/lib/slab.ts for why rectangles rather than a polygon).
 * Here they become thin boxes at the level's elevation and merge into a single
 * mesh, so ~150 rectangles cost one draw call.
 *
 * Without these the model reads as a scatter of loose panels: walls with
 * nothing underneath them do not look like rooms.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { HouseModel } from "../model/schema";
import { planOffset, type PlanOffset } from "./coords";
import { withoutStairs, SLAB_THICKNESS_FT } from "./buildFeatures";

/** Slab thickness. Thin enough to read as a floor, thick enough to catch light. */


function slabGeometry(
  rects: readonly (readonly [number, number, number, number])[],
  elevation: number,
  off: PlanOffset,
): THREE.BufferGeometry | null {
  const parts: THREE.BufferGeometry[] = [];

  for (const [x, y, w, h] of rects) {
    const geo = new THREE.BoxGeometry(w, SLAB_THICKNESS_FT, h);
    // Plan Y is north; world Z is south. Negate, and take the rectangle's
    // centre because BoxGeometry is centred on the origin.
    geo.translate(x + w / 2 - off.x, elevation + off.y - SLAB_THICKNESS_FT / 2, -(y + h / 2 - off.z));
    parts.push(geo);
  }

  if (parts.length === 0) return null;
  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  return merged ?? null;
}

export type FloorFinish = "floor" | "floorTile" | "floorConcrete";

/**
 * Map the A501 finish string onto a material. The schedule uses three:
 * WOOD LAMINATE, TILE, and SEALED CONCRETE.
 */
export function finishMaterial(finish: string): FloorFinish {
  if (/TILE/i.test(finish)) return "floorTile";
  if (/CONCRETE/i.test(finish)) return "floorConcrete";
  return "floor";
}

export interface BuiltFloors {
  byLevel: Record<string, THREE.BufferGeometry>;
  /** Room floors by level and finish, laid a hair above the slab. */
  finishes: Record<string, Partial<Record<FloorFinish, THREE.BufferGeometry>>>;
  rectCount: number;
}

export function buildFloors(model: HouseModel): BuiltFloors {
  const off = planOffset(model);
  const byLevel: Record<string, THREE.BufferGeometry> = {};
  const finishes: BuiltFloors["finishes"] = {};
  let rectCount = 0;

  for (const level of model.levels) {
    if (level.slab.length > 0) {
      /*
       * The slab, with the stairwells cut out.
       *
       * A floor over a stair is as wrong as a deck over one, and for the same
       * reason: slabs come from the room fills and stairs from `S-STRS`, and
       * neither trace knows about the other. The upper floor was laid straight
       * across the main stairwell, so the flight arrived under it.
       */
      const open = withoutStairs(level.slab, model, level.elevation);
      const geo = slabGeometry(open, level.elevation, off);
      if (geo) {
        byLevel[level.id] = geo;
        rectCount += open.length;
      }
    }

    // Room floors, grouped by finish. Several rooms can share one region, so
    // regions are collected per finish and de-duplicated by index — otherwise
    // an open-plan space is drawn three times.
    const seen = new Map<FloorFinish, Set<number>>();
    for (const room of model.rooms) {
      if (room.level !== level.id || room.regionIndex === null) continue;
      const mat = finishMaterial(room.floorFinish);
      if (!seen.has(mat)) seen.set(mat, new Set());
      seen.get(mat)!.add(room.regionIndex);
    }

    for (const [mat, indices] of seen) {
      const rects = [...indices].flatMap((i) => model.roomRegions[i] ?? []);
      if (rects.length === 0) continue;
      // Cut to match the slab, or the finish plate covers the hole the slab
      // just opened and nothing has changed.
      const open = withoutStairs(rects, model, level.elevation);
      if (open.length === 0) continue;
      // A hair above the slab so the finish wins the depth test.
      const geo = slabGeometry(open, level.elevation + 0.02, off);
      if (!geo) continue;
      finishes[level.id] ??= {};
      finishes[level.id]![mat] = geo;
    }
  }

  return { byLevel, finishes, rectCount };
}
