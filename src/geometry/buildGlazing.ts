/**
 * Glass and frames in every punched opening.
 *
 * The opening geometry already exists as a hole in the wall; this fills it with
 * a pane and a surround. Nothing new is inferred — position, size and sill all
 * come from the same placement that cut the hole, so the glass cannot drift out
 * of its opening.
 *
 * Doors are glazed only where the schedule says so. A501 records the door type
 * verbatim, and a solid-core interior door with a glass pane in it would be a
 * lie about the house.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { HouseModel } from "../model/schema";
import { frameToWorldXZ, planOffset } from "./coords";

const GLASS_INSET_FT = 0.05;
const FRAME_DEPTH_FT = 0.18;
const FRAME_WIDTH_FT = 0.2;

/** Door types from A501 that actually carry glass. */
const GLAZED_DOOR = /GLASS|LITE|GLAZ/i;

export interface BuiltGlazing {
  glass: THREE.BufferGeometry | null;
  frames: THREE.BufferGeometry | null;
}

export function buildGlazing(model: HouseModel): BuiltGlazing {
  const off = planOffset(model);
  const glassParts: THREE.BufferGeometry[] = [];
  const frameParts: THREE.BufferGeometry[] = [];

  for (const wall of model.walls) {
    const frame = model.frames.find((f) => f.id === wall.frame);
    const level = model.levels.find((l) => l.id === wall.level);
    if (!frame || !level || wall.openings.length === 0) continue;

    const [ax, az] = frameToWorldXZ(wall.start, frame, off);
    const [bx, bz] = frameToWorldXZ(wall.end, frame, off);
    const length = Math.hypot(bx - ax, bz - az);
    if (length < 1e-6) continue;
    const angle = Math.atan2(bz - az, bx - ax);
    const floorY = level.elevation + off.y;

    for (const o of wall.openings) {
      const spec = model.openings[o.ref];
      if (!spec || spec.sill === null) continue;
      const glazed = spec.kind === "window" || GLAZED_DOOR.test(spec.type);

      // Centre of the opening, along the wall and up from the floor.
      const along = o.offset + spec.width / 2;
      const cx = ax + Math.cos(angle) * along;
      const cz = az + Math.sin(angle) * along;
      const cy = floorY + spec.sill + spec.height / 2;

      const place = (geo: THREE.BufferGeometry): THREE.BufferGeometry => {
        geo.rotateY(-angle);
        geo.translate(cx, cy, cz);
        return geo;
      };

      if (glazed) {
        const pane = new THREE.BoxGeometry(
          Math.max(spec.width - FRAME_WIDTH_FT * 2, 0.1),
          Math.max(spec.height - FRAME_WIDTH_FT * 2, 0.1),
          GLASS_INSET_FT,
        );
        glassParts.push(place(pane));
      }

      // A surround on every opening, glazed or not — it is what reads as a
      // window or door from outside rather than a bare hole.
      const outer = new THREE.Shape();
      const hw = spec.width / 2;
      const hh = spec.height / 2;
      outer.moveTo(-hw, -hh);
      outer.lineTo(hw, -hh);
      outer.lineTo(hw, hh);
      outer.lineTo(-hw, hh);
      outer.closePath();
      const hole = new THREE.Path();
      const iw = Math.max(hw - FRAME_WIDTH_FT, 0.05);
      const ih = Math.max(hh - FRAME_WIDTH_FT, 0.05);
      hole.moveTo(-iw, -ih);
      hole.lineTo(iw, -ih);
      hole.lineTo(iw, ih);
      hole.lineTo(-iw, ih);
      hole.closePath();
      outer.holes.push(hole);

      const surround = new THREE.ExtrudeGeometry(outer, {
        depth: Math.max(wall.thickness, FRAME_DEPTH_FT),
        bevelEnabled: false,
      });
      surround.translate(0, 0, -Math.max(wall.thickness, FRAME_DEPTH_FT) / 2);
      frameParts.push(place(surround));
    }
  }

  const merge = (parts: THREE.BufferGeometry[]): THREE.BufferGeometry | null => {
    if (parts.length === 0) return null;
    const m = mergeGeometries(parts, false);
    for (const p of parts) p.dispose();
    return m ?? null;
  };

  return { glass: merge(glassParts), frames: merge(frameParts) };
}
