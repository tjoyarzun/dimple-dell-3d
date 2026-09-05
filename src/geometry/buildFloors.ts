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

/** Slab thickness. Thin enough to read as a floor, thick enough to catch light. */
const SLAB_FT = 0.5;

function slabGeometry(
  rects: readonly (readonly [number, number, number, number])[],
  elevation: number,
  off: PlanOffset,
): THREE.BufferGeometry | null {
  const parts: THREE.BufferGeometry[] = [];

  for (const [x, y, w, h] of rects) {
    const geo = new THREE.BoxGeometry(w, SLAB_FT, h);
    // Plan Y is north; world Z is south. Negate, and take the rectangle's
    // centre because BoxGeometry is centred on the origin.
    geo.translate(x + w / 2 - off.x, elevation + off.y - SLAB_FT / 2, -(y + h / 2 - off.z));
    parts.push(geo);
  }

  if (parts.length === 0) return null;
  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  return merged ?? null;
}

export interface BuiltFloors {
  byLevel: Record<string, THREE.BufferGeometry>;
  rectCount: number;
}

export function buildFloors(model: HouseModel): BuiltFloors {
  const off = planOffset(model);
  const byLevel: Record<string, THREE.BufferGeometry> = {};
  let rectCount = 0;

  for (const level of model.levels) {
    if (level.slab.length === 0) continue;
    const geo = slabGeometry(level.slab, level.elevation, off);
    if (!geo) continue;
    byLevel[level.id] = geo;
    rectCount += level.slab.length;
  }

  return { byLevel, rectCount };
}
