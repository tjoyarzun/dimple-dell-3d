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
import { withoutDoorways, withoutStairs, SLAB_THICKNESS_FT } from "./buildFeatures";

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

/** Area-weighted centre of a region's rectangles, or null if it has none. */
function regionCentroid(
  rects: readonly (readonly [number, number, number, number])[] | undefined,
): [number, number] | null {
  if (!rects || rects.length === 0) return null;
  let sx = 0;
  let sy = 0;
  let area = 0;
  for (const [x, y, w, h] of rects) {
    const a = w * h;
    sx += (x + w / 2) * a;
    sy += (y + h / 2) * a;
    area += a;
  }
  return area > 0 ? [sx / area, sy / area] : null;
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
      const open = withoutDoorways(withoutStairs(level.slab, model, level.elevation), model, level.elevation);
      const geo = slabGeometry(open, level.elevation, off);
      if (geo) {
        byLevel[level.id] = geo;
        rectCount += open.length;
      }
    }

    /*
     * Room floors, ONE material per region.
     *
     * Several rooms can share a region, and de-duplicating per finish — which
     * is what this did — only stops an open-plan space being drawn once per
     * ROOM. It does nothing when the rooms sharing a region disagree about the
     * finish, and then the same 473 SF was drawn twice, as wood for the living
     * room and as tile for the bath beside it, both at the same height. Two
     * identical up-facing surfaces at one depth: the living-room floor
     * flickered underfoot in walk mode, where the camera is close enough that
     * depth precision is not the explanation.
     *
     * They disagree because the fill LEAKED — BATH 114 and LIVING ROOM 109 are
     * separate rooms with a wall between them, and one fill ran into the
     * other. So the finish for such a region is genuinely ambiguous and
     * something has to break the tie.
     *
     * The nearest room LABEL wins. A label sits inside its own room, so for a
     * leaked region the label of the room that dominates it by area lands
     * closest to the blob's centre: living room 4.9 ft against the bath's
     * 10.6, and on the other leak the garage 2.2 ft against a bath's 8.6.
     * Both give the answer you would pick by eye, from the model rather than
     * from a hand-written exception.
     */
    const claim = new Map<number, { mat: FloorFinish; distance: number }>();
    for (const room of model.rooms) {
      if (room.level !== level.id || room.regionIndex === null) continue;
      const centre = regionCentroid(model.roomRegions[room.regionIndex]);
      const distance =
        room.labelAt && centre
          ? Math.hypot(room.labelAt[0] - centre[0], room.labelAt[1] - centre[1])
          : Infinity;
      const prev = claim.get(room.regionIndex);
      // Ties broken by material name so the result never depends on room order.
      const mat = finishMaterial(room.floorFinish);
      if (!prev || distance < prev.distance || (distance === prev.distance && mat < prev.mat)) {
        claim.set(room.regionIndex, { mat, distance });
      }
    }

    const seen = new Map<FloorFinish, Set<number>>();
    for (const [index, c] of claim) {
      if (!seen.has(c.mat)) seen.set(c.mat, new Set());
      seen.get(c.mat)!.add(index);
    }

    for (const [mat, indices] of seen) {
      const rects = [...indices].flatMap((i) => model.roomRegions[i] ?? []);
      if (rects.length === 0) continue;
      // Cut to match the slab, or the finish plate covers the hole the slab
      // just opened and nothing has changed.
      const open = withoutDoorways(withoutStairs(rects, model, level.elevation), model, level.elevation);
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
