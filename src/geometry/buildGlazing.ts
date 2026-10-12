/**
 * Glass and frames in every punched opening.
 *
 * The opening geometry already exists as a hole in the wall; this fills it with
 * a pane and a surround. Nothing new is inferred — position, size and sill all
 * come from the same placement that cut the hole, so the glass cannot drift out
 * of its opening.
 *
 * Windows are glazed, and so are the few doors that are genuinely glass walls.
 *
 * The middle ground took two attempts. Glazing every door whose type matched
 * /GLASS|LITE|GLAZ/ was wrong, because openings are keyed by SIZE and
 * `D-32x84` matches thirteen A501 marks — one exterior full-lite door and
 * twelve interior ones — so it put tinted panels across a dozen doorways.
 * Glazing no door at all was also wrong: the living room's 12 ft bi-fold and
 * the 6 ft double slider are glass walls, and without glass they read as bare
 * holes in the elevation.
 *
 * The model now decides at build time (`Opening.glazed`), where the schedule is
 * in reach: a door is glazed only when its size identifies exactly ONE A501
 * row, that row is exterior, and the row or the block says glass. Everything
 * else gets a frame and an open reveal, which is right — door leaves are not
 * modelled, so an unglazed doorway is something you can walk through.
 *
 * Geometry is grouped BY LEVEL so the level toggles can hide it. Merging the
 * whole house into one glass mesh left panes hanging in mid-air when a level
 * was switched off.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { effectiveGlazed, effectiveSill, type HouseModel } from "../model/schema";
import { frameToWorldXZ, planOffset } from "./coords";
import { wallFaces, wallJoints, wallTop } from "./buildWalls";

const GLASS_INSET_FT = 0.05;
const FRAME_DEPTH_FT = 0.18;
const FRAME_WIDTH_FT = 0.2;

/** Must match `wallShape`'s, or glass and hole disagree about the same edge. */
const EPS = 0.02;

export interface BuiltGlazing {
  /** Glass panes by level id. */
  glass: Record<string, THREE.BufferGeometry>;
  /** Frame surrounds by level id. */
  frames: Record<string, THREE.BufferGeometry>;
}

export function buildGlazing(model: HouseModel): BuiltGlazing {
  const off = planOffset(model);
  // The same joints `buildWalls` uses, because a raked top is sampled over the
  // EXTENDED span and its maximum — the number the hole is clamped to — can
  // differ from the drawn span's.
  const joints = wallJoints(model, off);
  // The same weathered test `buildWalls` uses, or the glass would be clamped to
  // a shorter wall than the one actually built.
  const faces = wallFaces(model, off);
  const glassParts: Record<string, THREE.BufferGeometry[]> = {};
  const frameParts: Record<string, THREE.BufferGeometry[]> = {};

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

    const wallHeight = wallTop(model, wall, joints.get(wall.id), faces.get(wall.id)?.outer != null)
      .height;

    for (const o of wall.openings) {
      const spec = model.openings[o.ref];
      const sill = effectiveSill(spec ?? { sill: null }, o);
      if (!spec || sill === null) continue;

      /*
       * Clamped to the wall, exactly as `wallShape` clamps the hole.
       *
       * An opening that crosses a floor line is placed on both stacked walls
       * and each wall holds its own portion — D101A spans 6.71 to 13.71 ft
       * above L1's floor, so the L1 wall (11 ft) holds 6.71 to 11 and the L2
       * wall holds -4.29 to 2.71, of which its own 0 to 2.71 is in the wall.
       * The hole was already clamped; the glass was not, so before this the
       * pane stood the full 7 ft proud of an 11 ft wall.
       */
      const y0 = Math.max(EPS, sill);
      const y1 = Math.min(sill + spec.height, wallHeight - EPS);
      const visibleHeight = y1 - y0;
      // Wholly outside the wall — the hole is skipped too, so draw nothing
      // rather than a degenerate sliver.
      if (visibleHeight < 0.05) continue;

      // Centre of the visible part, along the wall and up from the floor. `x`
      // is left unclamped: `wallShape` measures it in the EXTENDED span and
      // this measures it in the drawn one, so the two already agree, and
      // reconciling the bounds would be a change with no defect behind it.
      const along = o.offset + spec.width / 2;
      const cx = ax + Math.cos(angle) * along;
      const cz = az + Math.sin(angle) * along;
      const cy = floorY + y0 + visibleHeight / 2;

      const place = (geo: THREE.BufferGeometry): THREE.BufferGeometry => {
        geo.rotateY(-angle);
        geo.translate(cx, cy, cz);
        return geo;
      };

      /*
       * Rails only where the opening actually ends. One that carries on past
       * its wall — D101A, through the L2 floor — is held by two walls, and a
       * full surround on each put a doubled mullion across the door at 11 ft.
       */
      const railBelow = sill >= EPS ? FRAME_WIDTH_FT : 0;
      const railAbove = sill + spec.height <= wallHeight - EPS ? FRAME_WIDTH_FT : 0;

      if (spec.kind === "window" || effectiveGlazed(spec, o)) {
        const pane = new THREE.BoxGeometry(
          Math.max(spec.width - FRAME_WIDTH_FT * 2, 0.1),
          Math.max(visibleHeight - railBelow - railAbove, 0.1),
          GLASS_INSET_FT,
        );
        pane.translate(0, (railBelow - railAbove) / 2, 0);
        (glassParts[level.id] ??= []).push(place(pane));
      }

      // A surround on every opening, glazed or not — it is what reads as a
      // window or door from outside rather than a bare hole.
      // Built from bars rather than a shape with a hole, so an open edge is
      // simply a bar left out — a hole touching its outline is degenerate.
      // Non-indexed, because the merge refuses to mix the two kinds.
      const depth = Math.max(wall.thickness, FRAME_DEPTH_FT);
      const hw = spec.width / 2;
      const hh = visibleHeight / 2;
      const bar = (w: number, h: number, x: number, y: number): void => {
        const g = new THREE.BoxGeometry(w, h, depth).toNonIndexed();
        g.translate(x, y, 0);
        (frameParts[level.id] ??= []).push(place(g));
      };
      bar(FRAME_WIDTH_FT, visibleHeight, -hw + FRAME_WIDTH_FT / 2, 0);
      bar(FRAME_WIDTH_FT, visibleHeight, hw - FRAME_WIDTH_FT / 2, 0);
      if (railBelow) bar(spec.width - FRAME_WIDTH_FT * 2, FRAME_WIDTH_FT, 0, -hh + FRAME_WIDTH_FT / 2);
      if (railAbove) bar(spec.width - FRAME_WIDTH_FT * 2, FRAME_WIDTH_FT, 0, hh - FRAME_WIDTH_FT / 2);
    }
  }

  const mergeByLevel = (
    parts: Record<string, THREE.BufferGeometry[]>,
  ): Record<string, THREE.BufferGeometry> => {
    const out: Record<string, THREE.BufferGeometry> = {};
    for (const [id, list] of Object.entries(parts)) {
      if (list.length === 0) continue;
      const m = mergeGeometries(list, false);
      for (const p of list) p.dispose();
      if (m) out[id] = m;
    }
    return out;
  };

  return { glass: mergeByLevel(glassParts), frames: mergeByLevel(frameParts) };
}
