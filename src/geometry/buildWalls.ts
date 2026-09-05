/**
 * Walls -> merged BufferGeometry, one per material group.
 *
 * Each wall is extruded from a 2D THREE.Shape drawn in its own elevation plane
 * (length across, height up), with one THREE.Path hole per opening. That single
 * primitive handles doors and windows correctly — including the header above a
 * door — with no CSG library and no boolean operations.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { HouseModel, Wall } from "../model/schema";
import { frameToWorldXZ, planOffset, type PlanOffset } from "./coords";

export type WallGroup = "exterior" | "interior" | "foundation";

const GROUP_OF: Record<Wall["kind"], WallGroup> = {
  "exterior-2x6": "exterior",
  "interior-2x4": "interior",
  "plumbing-2x6": "interior",
  foundation: "foundation",
  garage: "exterior",
};

/** Height to build a wall to, in order of specificity. */
function wallHeight(model: HouseModel, wall: Wall): number {
  if (wall.height !== null) return wall.height;
  const level = model.levels.find((l) => l.id === wall.level);
  const h = level?.defaultCeilingHeight;
  if (h === null || h === undefined) {
    throw new Error(
      `wall ${wall.id}: no height, and level "${wall.level}" has no defaultCeilingHeight. ` +
        `Read it off the sections rather than guessing.`,
    );
  }
  return h;
}

function wallShape(model: HouseModel, wall: Wall, length: number, height: number): THREE.Shape {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.lineTo(length, 0);
  shape.lineTo(length, height);
  shape.lineTo(0, height);
  shape.closePath();

  for (const o of wall.openings) {
    const spec = model.openings[o.ref];
    if (!spec) continue; // schema already rejected this; belt and braces
    // A `<varies>` sill (A501 types A and W) has no position yet. Skip rather
    // than invent one — an unpunched wall is an honest placeholder.
    if (spec.sill === null) continue;

    // Keep a hair of material around every hole. A hole edge that lies exactly
    // on the shape's boundary makes ExtrudeGeometry's triangulation degenerate
    // -- in practice it hangs rather than throwing, so this is a hard
    // requirement, not a nicety.
    const EPS = 0.02;
    const x0 = Math.max(EPS, o.offset);
    const x1 = Math.min(o.offset + spec.width, length - EPS);
    const y0 = Math.max(EPS, spec.sill);
    const y1 = Math.min(spec.sill + spec.height, height - EPS);
    if (x1 - x0 < 0.05 || y1 - y0 < 0.05) continue;

    const hole = new THREE.Path();
    hole.moveTo(x0, y0);
    hole.lineTo(x1, y0);
    hole.lineTo(x1, y1);
    hole.lineTo(x0, y1);
    hole.closePath();
    shape.holes.push(hole);
  }

  return shape;
}

function wallGeometry(model: HouseModel, wall: Wall, off: PlanOffset): THREE.BufferGeometry | null {
  const frame = model.frames.find((f) => f.id === wall.frame);
  const level = model.levels.find((l) => l.id === wall.level);
  if (!frame || !level) return null;

  const [ax, az] = frameToWorldXZ(wall.start, frame, off);
  const [bx, bz] = frameToWorldXZ(wall.end, frame, off);
  const length = Math.hypot(bx - ax, bz - az);
  if (length <= 0) return null;

  const height = wallHeight(model, wall);
  const geo = new THREE.ExtrudeGeometry(wallShape(model, wall, length, height), {
    depth: wall.thickness,
    bevelEnabled: false,
  });

  // ExtrudeGeometry already gives us what we want: shape X runs along the wall,
  // shape Y is height, and depth is thickness along +Z. So the wall is already
  // standing up — it only needs aiming and placing. (Rotating it onto the XZ
  // plane first, as if it were a floor plate, lays every wall flat.)
  const m = new THREE.Matrix4();
  const angle = Math.atan2(bz - az, bx - ax);

  m.makeRotationY(-angle);
  geo.applyMatrix4(m);
  geo.translate(ax, level.elevation + off.y, az);

  // Extrusion grew from the centreline in one direction; pull it back by half
  // the thickness so the centreline really is the centre.
  const nx = Math.sin(angle) * (wall.thickness / 2);
  const nz = -Math.cos(angle) * (wall.thickness / 2);
  geo.translate(nx, 0, nz);

  return geo;
}

export interface BuiltWalls {
  groups: Partial<Record<WallGroup, THREE.BufferGeometry>>;
  /** Per-level geometry, so a level can be isolated for the dollhouse view. */
  byLevel: Record<string, Partial<Record<WallGroup, THREE.BufferGeometry>>>;
  wallCount: number;
}

export function buildWalls(model: HouseModel, levelFilter?: string): BuiltWalls {
  const off = planOffset(model);
  const buckets = new Map<string, THREE.BufferGeometry[]>();
  let wallCount = 0;

  for (const wall of model.walls) {
    if (levelFilter && wall.level !== levelFilter) continue;
    const geo = wallGeometry(model, wall, off);
    if (!geo) continue;
    wallCount++;

    const group = GROUP_OF[wall.kind];
    for (const key of [group, `${wall.level}:${group}`]) {
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key)!.push(geo.clone());
    }
    geo.dispose();
  }

  const merge = (list: THREE.BufferGeometry[]): THREE.BufferGeometry | undefined => {
    if (list.length === 0) return undefined;
    const merged = mergeGeometries(list, false);
    for (const g of list) g.dispose();
    return merged ?? undefined;
  };

  const groups: BuiltWalls["groups"] = {};
  const byLevel: BuiltWalls["byLevel"] = {};

  for (const [key, list] of buckets) {
    const merged = merge(list);
    if (!merged) continue;
    if (key.includes(":")) {
      const [level, group] = key.split(":") as [string, WallGroup];
      byLevel[level] ??= {};
      byLevel[level]![group] = merged;
    } else {
      groups[key as WallGroup] = merged;
    }
  }

  return { groups, byLevel, wallCount };
}
