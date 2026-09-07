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
import { frameToWorldXZ, frameToPage, planOffset, type PlanOffset } from "./coords";
import { roofUndersideAt } from "./roofHeight";

export type WallGroup = "exterior" | "interior" | "foundation";

/** How far to grow each end of a wall into the wall it butts against, feet. */
interface Joint {
  start: number;
  end: number;
}

/**
 * A butt joint leaves a notch, and there are 254 of them.
 *
 * A wall is extruded from its centreline endpoints outward by half its
 * thickness, so where wall A ends against wall B, the square beyond A's end and
 * outside B's centreline belongs to neither: a t/2 by t/2 nick — 3 1/4" on a
 * 2x6 — at the OUTER corner of every junction in the house. Small on a
 * 40 ft elevation, and impossible to miss standing next to one.
 *
 * The cure is to grow each end into the wall it meets, by half THAT wall's
 * thickness, which is exactly the distance from its centreline to its far face.
 * The model's centrelines are untouched — they are the drawing's own numbers —
 * and the openings shift with the extension so nothing moves relative to the
 * wall it is cut into.
 */
const TOUCH_FT = 0.4;
/** Nothing needs more than this; a bigger gap is a hole, not a joint. */
const MAX_JOINT_FT = 0.5;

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

/**
 * Heights along a wall's top edge, at `samples + 1` evenly spaced points.
 *
 * A raked top rather than a flat one. Under a sloping roof a flat wall either
 * leaves a wedge of daylight or pokes through the slope; following the soffit
 * does neither. Under the tower the difference is the whole storey between an
 * 11 ft wall and a 22 ft soffit.
 *
 * Never returns below `floorHeight`: a roof soffit lower than the ceiling would
 * otherwise SHORTEN the wall and open a gap at the ceiling line instead.
 */
function topProfile(
  model: HouseModel,
  wall: Wall,
  floorHeight: number,
  ext: Joint = { start: 0, end: 0 },
  samples = 24,
): number[] {
  const frame = model.frames.find((f) => f.id === wall.frame);
  if (!frame) return [floorHeight, floorHeight];

  const a0 = frameToPage(wall.start, frame);
  const b0 = frameToPage(wall.end, frame);
  // Sampled over the EXTENDED span, since that is what gets built.
  const len = Math.hypot(b0[0] - a0[0], b0[1] - a0[1]) || 1;
  const ux = (b0[0] - a0[0]) / len;
  const uy = (b0[1] - a0[1]) / len;
  const a: [number, number] = [a0[0] - ux * ext.start, a0[1] - uy * ext.start];
  const b: [number, number] = [b0[0] + ux * ext.end, b0[1] + uy * ext.end];
  const out: number[] = [];
  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    const at: [number, number] = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    const soffit = roofUndersideAt(model, wall.level, at);
    out.push(soffit === null ? floorHeight : Math.max(floorHeight, soffit));
  }
  return out;
}

function wallShape(
  model: HouseModel,
  wall: Wall,
  length: number,
  height: number,
  profile: number[] | null,
  /** Feet the start was grown by, so openings keep their drawn position. */
  shiftFt = 0,
): THREE.Shape {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.lineTo(length, 0);
  if (profile && profile.length >= 2) {
    // Walk the top edge back from the far end, so the outline stays a single
    // anticlockwise loop; reversing it makes ExtrudeGeometry triangulate wrong.
    for (let i = profile.length - 1; i >= 0; i--) {
      shape.lineTo((i / (profile.length - 1)) * length, profile[i]!);
    }
  } else {
    shape.lineTo(length, height);
    shape.lineTo(0, height);
  }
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
    const x0 = Math.max(EPS, o.offset + shiftFt);
    const x1 = Math.min(o.offset + shiftFt + spec.width, length - EPS);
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

function wallGeometry(
  model: HouseModel,
  wall: Wall,
  off: PlanOffset,
  ext: Joint = { start: 0, end: 0 },
): THREE.BufferGeometry | null {
  const frame = model.frames.find((f) => f.id === wall.frame);
  const level = model.levels.find((l) => l.id === wall.level);
  if (!frame || !level) return null;

  const [ax0, az0] = frameToWorldXZ(wall.start, frame, off);
  const [bx, bz] = frameToWorldXZ(wall.end, frame, off);
  const drawn = Math.hypot(bx - ax0, bz - az0);
  if (drawn <= 0) return null;

  // Grown into its neighbours at each end; the drawn centreline is unchanged.
  const ux = (bx - ax0) / drawn;
  const uz = (bz - az0) / drawn;
  const ax = ax0 - ux * ext.start;
  const az = az0 - uz * ext.start;
  const length = drawn + ext.start + ext.end;

  const flat = wallHeight(model, wall);
  /*
   * A wall rises to the roof when it is part of the envelope, or when it stands
   * under the tower.
   *
   * Exterior and foundation walls carry the roof, so they always run up to the
   * soffit. Interior walls normally stop at the ceiling — but every wall of the
   * tower goes up, because a tower over a stairwell is an open shaft, and that
   * is what makes it a tower rather than a box on the roof.
   */
  const rises = wall.risesToRoof;
  const profile = rises ? topProfile(model, wall, flat, ext) : null;
  // The shape's own height must clear the tallest point of a raked top, or the
  // opening clamps below use a height the wall no longer has.
  const height = profile ? Math.max(flat, ...profile) : flat;
  const geo = new THREE.ExtrudeGeometry(wallShape(model, wall, length, height, profile, ext.start), {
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
  /**
   * Walls carrying a hand-assigned finish, merged one bucket per finish id, and
   * again per level. Kept apart from `groups` so painting a wall costs one
   * re-merge rather than re-extruding all 123.
   */
  finishes: Record<string, THREE.BufferGeometry>;
  finishesByLevel: Record<string, Record<string, THREE.BufferGeometry>>;
  wallCount: number;
}

/**
 * Which wall is under this world-space point?
 *
 * Used to turn a raycast hit on the merged geometry back into a wall id. The
 * alternative — tracking each wall's face range through `mergeGeometries` and
 * binary-searching `faceIndex` — is more code and more fragile, and buys
 * nothing: a hit lies ON a wall face, which is at most half a thickness from
 * that wall's own centreline, so nearest-centreline is unambiguous except at
 * corners, where either answer is defensible.
 *
 * Y is matched to the level first, so a point on the upper floor cannot select
 * the wall directly beneath it.
 */
export function wallAtPoint(
  model: HouseModel,
  point: THREE.Vector3,
  maxDistanceFt = 1.5,
): string | null {
  const off = planOffset(model);
  let best: { id: string; d: number } | null = null;

  for (const wall of model.walls) {
    const frame = model.frames.find((f) => f.id === wall.frame);
    const level = model.levels.find((l) => l.id === wall.level);
    if (!frame || !level) continue;

    const floor = level.elevation + off.y;
    const top = floor + wallHeight(model, wall);
    // A little slack: the hit can sit exactly on the top or bottom face.
    if (point.y < floor - 0.5 || point.y > top + 0.5) continue;

    const [ax, az] = frameToWorldXZ(wall.start, frame, off);
    const [bx, bz] = frameToWorldXZ(wall.end, frame, off);
    const dx = bx - ax;
    const dz = bz - az;
    const len2 = dx * dx + dz * dz;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((point.x - ax) * dx + (point.z - az) * dz) / len2));
    const d = Math.hypot(point.x - (ax + t * dx), point.z - (az + t * dz));
    if (d > maxDistanceFt) continue;
    if (!best || d < best.d) best = { id: wall.id, d };
  }

  return best?.id ?? null;
}

/**
 * @param finishOf wall id -> finish id, for walls the viewer has painted.
 */
/**
 * How far each wall's ends grow into their neighbours — see `MAX_JOINT_FT`.
 *
 * Computed once for the whole model rather than per wall, because it is an
 * all-pairs question and the answer for a wall depends on every other.
 */
function wallJoints(model: HouseModel, off: PlanOffset): Map<string, Joint> {
  const seg = model.walls
    .map((w) => {
      const frame = model.frames.find((f) => f.id === w.frame);
      if (!frame) return null;
      return {
        w,
        a: frameToWorldXZ(w.start, frame, off),
        b: frameToWorldXZ(w.end, frame, off),
      };
    })
    .filter((s): s is NonNullable<typeof s> => s !== null);

  const distToSeg = (p: readonly [number, number], a: number[], b: number[]): number => {
    const dx = b[0]! - a[0]!;
    const dy = b[1]! - a[1]!;
    const l2 = dx * dx + dy * dy;
    const t =
      l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]!) * dx + (p[1] - a[1]!) * dy) / l2));
    return Math.hypot(p[0] - (a[0]! + t * dx), p[1] - (a[1]! + t * dy));
  };

  const out = new Map<string, Joint>();
  for (const s of seg) {
    const reach = (p: readonly [number, number]): number => {
      let best = 0;
      for (const o of seg) {
        if (o.w.id === s.w.id || o.w.level !== s.w.level) continue;
        if (distToSeg(p, o.a, o.b) > TOUCH_FT) continue;
        // Half the NEIGHBOUR's thickness: centreline to its far face, which is
        // exactly how far this wall has to reach to fill the corner.
        best = Math.max(best, o.w.thickness / 2);
      }
      return Math.min(best, MAX_JOINT_FT);
    };
    out.set(s.w.id, { start: reach(s.a), end: reach(s.b) });
  }
  return out;
}

export function buildWalls(
  model: HouseModel,
  levelFilter?: string,
  finishOf: Readonly<Record<string, string>> = {},
): BuiltWalls {
  const off = planOffset(model);
  const buckets = new Map<string, THREE.BufferGeometry[]>();
  const finishBuckets = new Map<string, THREE.BufferGeometry[]>();
  let wallCount = 0;

  const joints = wallJoints(model, off);

  for (const wall of model.walls) {
    if (levelFilter && wall.level !== levelFilter) continue;
    const geo = wallGeometry(model, wall, off, joints.get(wall.id));
    if (!geo) continue;
    wallCount++;

    const finish = finishOf[wall.id];
    const target = finish ? finishBuckets : buckets;
    const group = GROUP_OF[wall.kind];
    const base = finish ?? group;
    for (const key of [base, `${wall.level}:${base}`]) {
      if (!target.has(key)) target.set(key, []);
      target.get(key)!.push(geo.clone());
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

  const finishes: BuiltWalls["finishes"] = {};
  const finishesByLevel: BuiltWalls["finishesByLevel"] = {};
  for (const [key, list] of finishBuckets) {
    const merged = merge(list);
    if (!merged) continue;
    // Finish ids contain hyphens, never colons, so the first colon is the
    // level separator. Splitting on the last one would break "siding-lap".
    const colon = key.indexOf(":");
    if (colon >= 0) {
      const level = key.slice(0, colon);
      const finish = key.slice(colon + 1);
      finishesByLevel[level] ??= {};
      finishesByLevel[level]![finish] = merged;
    } else {
      finishes[key] = merged;
    }
  }

  return { groups, byLevel, finishes, finishesByLevel, wallCount };
}
