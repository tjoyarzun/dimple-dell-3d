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
import { rakeProfile, stairAlong, stairProfile } from "./stairHeight";
import { bearingGap } from "../model/wallId";

export type WallGroup = "exterior" | "interior" | "foundation";

/** How far to grow each end of a wall into the wall it butts against, feet. */
export interface Joint {
  start: number;
  end: number;
}

/**
 * A butt joint leaves a notch, and there are hundreds of them.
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
 *
 * Two conditions, and both exist because getting them wrong makes the corners
 * FLICKER — coplanar faces fight for the depth buffer, and the winner changes
 * as the camera moves. That looks like a different bug entirely.
 *
 * 1. Only into a wall whose own END is here, at an ANGLE. A notch exists
 *    because two faces meet at a corner. A wall that merely lands on another's
 *    side has no notch — the ground beyond its end is inside the wall it landed
 *    on — and two parallel walls have no corner at all.
 * 2. Never past a collinear neighbour's end, measured ALONG the direction of
 *    growth. A through wall split in two where a stem crosses it has both
 *    pieces reaching into that stem, and they grow through EACH OTHER; and
 *    because two collinear walls of different thickness sit offset across,
 *    sharing a flush face, the straight-line distance between their ends
 *    overstates the gap and lets it happen anyway.
 *
 * Between them these take the growing ends from 254 to 47 — and 47 is the right
 * number. It is the count of ends that genuinely terminate at a corner; a wall
 * that continues through a junction never needed filling, because the wall that
 * stops there does the filling.
 */
const TOUCH_FT = 0.4;
/** Nothing needs more than this; a bigger gap is a hole, not a joint. */
const MAX_JOINT_FT = 0.5;
/** Below this the walls count as parallel, so there is no corner to fill. */
const MIN_CORNER_DEG = 20;
/** Clearance left short of a collinear neighbour, so nothing goes coplanar. */
const CLEARANCE_FT = 0.02;

/**
 * A point on a wall's top edge: fraction along the wall, height above its floor.
 *
 * A fraction rather than an index, because the edge is no longer evenly
 * sampled — a roof step inserts two points a hair apart so the wall can break
 * vertically. See `topProfile`.
 */
type TopPoint = [t: number, height: number];

/** Soffit change between adjacent samples that counts as a step, not a slope. */
const STEP_FT = 1;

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
 * Where a roof covers the point, the SOFFIT is the answer — not the greater of
 * the soffit and the storey height.
 *
 * ⚠️ It used to be `Math.max(floorHeight, soffit)`, guarding against a soffit
 * below the ceiling "shortening the wall and opening a gap at the ceiling
 * line". That gap cannot exist: this model has no ceiling geometry at all, so
 * there is no ceiling line to open a gap at. What the guard actually did was
 * push a wall THROUGH the roof above it wherever the roof sits lower than the
 * level's default ceiling — which is exactly what a 10 ft shed roof over a
 * garage does against an 11 ft storey.
 *
 * Seven walls did that, worst 1.83 ft, and the west garage wall was visible
 * standing proud of its own roof. The two sources genuinely disagree there:
 * A402 does not tag the garage, so it inherits the level's 11 ft, while A103
 * and the elevations put that roof plane's underside at 9.17 ft. The roof wins,
 * because a wall cannot be taller than the roof over it.
 *
 * `floorHeight` remains the fallback for a point NO roof plane covers, which is
 * the only case it was ever right for.
 */
export function topProfile(
  model: HouseModel,
  wall: Wall,
  floorHeight: number,
  ext: Joint = { start: 0, end: 0 },
  samples = 24,
): TopPoint[] {
  const frame = model.frames.find((f) => f.id === wall.frame);
  if (!frame) {
    return [
      [0, floorHeight],
      [1, floorHeight],
    ];
  }

  const a0 = frameToPage(wall.start, frame);
  const b0 = frameToPage(wall.end, frame);
  // Sampled over the EXTENDED span, since that is what gets built.
  const len = Math.hypot(b0[0] - a0[0], b0[1] - a0[1]) || 1;
  const ux = (b0[0] - a0[0]) / len;
  const uy = (b0[1] - a0[1]) / len;
  const a: [number, number] = [a0[0] - ux * ext.start, a0[1] - uy * ext.start];
  const b: [number, number] = [b0[0] + ux * ext.end, b0[1] + uy * ext.end];

  const heightAt = (t: number): number => {
    const at: [number, number] = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    const soffit = roofUndersideAt(model, wall.level, at);
    return soffit === null ? floorHeight : soffit;
  };

  const raw: TopPoint[] = [];
  for (let i = 0; i <= samples; i++) raw.push([i / samples, heightAt(i / samples)]);

  /*
   * Where the roof STEPS, the wall steps with it.
   *
   * Evenly spaced samples joined by straight lines turn a vertical break into
   * a ramp as steep as the sample spacing allows, and no steeper. Beside the
   * entry door the tower's plane ends: the soffit goes from 22.5 ft to 11.7 ft
   * within 0.7 ft of wall, and 24 samples drew that as a 10.8 ft diagonal
   * slash across the facade — a torn wedge where the drawing has a clean
   * vertical return up the side of the tower.
   *
   * So: find the break by bisection and emit two points either side of it.
   * The pair is a hair apart in t, which reads as vertical and keeps the
   * outline a simple monotone-in-x polygon that triangulates cleanly.
   */
  const out: TopPoint[] = [raw[0]!];
  for (let i = 1; i < raw.length; i++) {
    const [t0, h0] = raw[i - 1]!;
    const [t1, h1] = raw[i]!;
    if (Math.abs(h1 - h0) > STEP_FT) {
      let lo = t0;
      let hi = t1;
      for (let k = 0; k < 24; k++) {
        const mid = (lo + hi) / 2;
        const h = heightAt(mid);
        if (Math.abs(h - h0) <= Math.abs(h - h1)) lo = mid;
        else hi = mid;
      }
      out.push([lo, h0], [hi, h1]);
    }
    out.push(raw[i]!);
  }
  return out;
}

function wallShape(
  model: HouseModel,
  wall: Wall,
  length: number,
  height: number,
  profile: TopPoint[] | null,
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
      shape.lineTo(profile[i]![0] * length, profile[i]![1]);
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
  /*
   * A stairwell wall's top follows the stair, not the roof.
   *
   * `height` is the whole storey the stair descends, which is right at its head
   * and 11 ft too tall at its foot. On a walk-out lot the grade falls with the
   * stair, so the wall falls with it, staying the sheet's 36" minimum above the
   * ground — the same line the guardrail beside it takes.
   */
  const rises = wall.risesToRoof;
  const profile = wall.stairwell
    ? stairwellProfile(model, wall, level.elevation, flat)
    : rises
      ? topProfile(model, wall, flat, ext)
      : null;
  // The shape's own height must clear the tallest point of a raked top, or the
  // opening clamps below use a height the wall no longer has.
  const height = profile ? Math.max(flat, ...profile.map((p) => p[1])) : flat;
  const geo = new THREE.ExtrudeGeometry(
    wallShape(model, wall, length, height, profile, ext.start),
    {
      depth: wall.thickness,
      bevelEnabled: false,
    },
  );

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
  /** Restrict the answer to these walls — see `paintableWalls`. */
  only?: ReadonlySet<string>,
): string | null {
  const off = planOffset(model);
  let best: { id: string; d: number } | null = null;

  for (const wall of model.walls) {
    if (only && !only.has(wall.id)) continue;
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
    const t =
      len2 === 0 ? 0 : Math.max(0, Math.min(1, ((point.x - ax) * dx + (point.z - az) * dz) / len2));
    const d = Math.hypot(point.x - (ax + t * dx), point.z - (az + t * dz));
    if (d > maxDistanceFt) continue;
    if (!best || d < best.d) best = { id: wall.id, d };
  }

  return best?.id ?? null;
}

/**
 * @param finishOf wall id -> finish id, for walls the viewer has painted.
 */
/** Guard above the ground a stairwell wall retains. A002: 36" minimum. */
const STAIRWELL_GUARD_FT = 3;

/** How far off a wall's centreline to look for the ground it holds back. */
const RETAIN_PROBE_FT = 2;

/** Endpoints closer than this are the same corner. */
const RUN_JOIN_FT = 1.5;

/** Bearings within this agree, so the walls are one straight run. */
const RUN_BEARING_DEG = 8;

/** A wall's plan segment, or null when its frame is missing. */
function planSegment(
  model: HouseModel,
  wall: Wall,
): { a: [number, number]; b: [number, number] } | null {
  const frame = model.frames.find((f) => f.id === wall.frame);
  if (!frame) return null;
  return { a: frameToPage(wall.start, frame), b: frameToPage(wall.end, frame) };
}

/** Line bearing in 0..180, so a run reversed end for end still matches. */
function lineBearing(a: readonly [number, number], b: readonly [number, number]): number {
  return ((((Math.atan2(b[0] - a[0], b[1] - a[1]) * 180) / Math.PI) % 180) + 180) % 180;
}

/** Is `p` inside any of these plan rectangles? */
function inRects(
  p: readonly [number, number],
  rects: readonly (readonly [number, number, number, number])[],
): boolean {
  return rects.some(
    (r) => p[0] >= r[0] && p[0] <= r[0] + r[2] && p[1] >= r[1] && p[1] <= r[1] + r[3],
  );
}

/**
 * Every wall on the same straight run as this one, itself included.
 *
 * Walks outward through shared endpoints while the bearing holds, and stops at
 * a corner. The extraction splits a single drawn run into several walls
 * wherever the linework breaks, so a property of the RUN — like what it holds
 * back — has to be gathered across all of them.
 */
export function collinearRun(model: HouseModel, wall: Wall): Wall[] {
  const seg = planSegment(model, wall);
  if (!seg) return [wall];
  const bearing = lineBearing(seg.a, seg.b);

  const same = model.walls.filter((w) => {
    if (w.level !== wall.level) return false;
    const s = planSegment(model, w);
    return s !== null && bearingGap(lineBearing(s.a, s.b), bearing) <= RUN_BEARING_DEG;
  });

  const run = [wall];
  const ends: [number, number][] = [seg.a, seg.b];
  let grew = true;
  while (grew) {
    grew = false;
    for (const w of same) {
      if (run.includes(w)) continue;
      const s = planSegment(model, w);
      if (!s) continue;
      for (const e of ends) {
        for (const c of [s.a, s.b]) {
          if (Math.hypot(e[0] - c[0], e[1] - c[1]) > RUN_JOIN_FT) continue;
          run.push(w);
          ends.push(s.a, s.b);
          grew = true;
          break;
        }
        if (grew) break;
      }
    }
  }
  return run;
}

/**
 * Does this wall's run hold back a surface belonging to a HIGHER level?
 *
 * This is the question `stairwellProfile` was getting wrong. It made a wall
 * follow the stair beside it for the wall's whole length — but the stair is
 * what happens INSIDE a cut, and the wall is what holds the earth outside it.
 * Where the far side is the driveway, the driveway is flat (the model carries
 * no spot elevations for it, and says so in the schema), so the wall has to
 * stand its full height however far the stair has descended alongside.
 *
 * The west (ADU) run is the case that found this. It is an L: two collinear
 * walls running west, a 90 degree corner, then two running north down to the
 * ADU. The west leg has the L2 deck against it the whole way, so it holds full
 * height; past the corner nothing upper remains, so it falls with the stair.
 * That is exactly what the drawing shows — the corner is what starts the angle
 * down — and it is derived here rather than typed in.
 *
 * Asked of the RUN, not the wall. The L2 deck raster stops about 4 ft short of
 * the corner, so the last stretch before it has nothing beside it and would
 * rake on its own, leaving a step in the middle of a straight wall.
 */
export function retainsUpperLevel(model: HouseModel, wall: Wall): boolean {
  const floor = model.levels.find((l) => l.id === wall.level)?.elevation;
  if (floor === undefined) return false;

  // Every plan surface belonging to a level above this one.
  const upper: (readonly [number, number, number, number])[] = [];
  for (const level of model.levels) {
    if (level.elevation <= floor) continue;
    upper.push(...level.deck, ...level.slab);
  }
  if (model.driveway.rects.length > 0) {
    const at = model.levels.find((l) => l.id === model.driveway.level);
    if (at && at.elevation > floor) upper.push(...model.driveway.rects);
  }
  if (upper.length === 0) return false;

  for (const w of collinearRun(model, wall)) {
    const seg = planSegment(model, w);
    if (!seg) continue;
    const len = Math.hypot(seg.b[0] - seg.a[0], seg.b[1] - seg.a[1]);
    if (len < 0.1) continue;
    // Unit normal, so both sides can be probed.
    const nx = -(seg.b[1] - seg.a[1]) / len;
    const ny = (seg.b[0] - seg.a[0]) / len;

    for (const side of [1, -1]) {
      let hits = 0;
      const ts = [0.1, 0.3, 0.5, 0.7, 0.9];
      for (const t of ts) {
        const p: [number, number] = [
          seg.a[0] + (seg.b[0] - seg.a[0]) * t + nx * RETAIN_PROBE_FT * side,
          seg.a[1] + (seg.b[1] - seg.a[1]) * t + ny * RETAIN_PROBE_FT * side,
        ];
        if (inRects(p, upper)) hits++;
      }
      // A majority, so a corner clipping one sample does not decide it.
      if (hits > ts.length / 2) return true;
    }
  }
  return false;
}

/**
 * Heights along a stairwell wall's top, following the stair beside it.
 *
 * Returns heights above the wall's own floor, like `topProfile`, so the same
 * shape builder handles both. Falls back to a flat top when the wall turns out
 * not to run along any one stair — better a wall that is too tall than one
 * whose top wanders to a height nothing supports — and also when the run holds
 * back an upper level, which is `retainsUpperLevel`'s job to say.
 */
function stairwellProfile(
  model: HouseModel,
  wall: Wall,
  floorFt: number,
  flat: number,
): TopPoint[] | null {
  const frame = model.frames.find((f) => f.id === wall.frame);
  if (!frame) return null;
  const a = frameToPage(wall.start, frame);
  const b = frameToPage(wall.end, frame);
  // A low fraction: these are gated by `Wall.stairwell` already, and the
  // runs carry on past the well. See stairAlong.
  /*
   * A run holding back an upper level does not follow the stair down. See
   * `retainsUpperLevel` — this is the whole reason the west stairwell read as
   * a floating railing: the wall fell away with the stair while the driveway
   * it retains stayed flat, so the guard was left standing over nothing.
   */
  if (retainsUpperLevel(model, wall)) return null;

  const stairId = stairAlong(model, a, b, 4, 0.15, wall.level);
  if (stairId === null) return null;

  const raw = stairProfile(model, a, b, stairId, wall.level);
  if (!raw || raw.length < 2) return null;
  // A wall retaining a cut follows the grade, which falls with the stair in a
  // straight line rather than in tread-sized steps.
  const tops = rakeProfile(raw);
  return tops.map((topFt, i): TopPoint => [
    i / (tops.length - 1),
    // Never below the guard alone, never above the flat height the wall was
    // given: the drop it retains is the most it can ever need.
    Math.max(STAIRWELL_GUARD_FT, Math.min(flat, topFt - floorFt + STAIRWELL_GUARD_FT)),
  ]);
}

/**
 * How far each wall's ends grow into their neighbours — see `MAX_JOINT_FT`.
 *
 * Computed once for the whole model rather than per wall, because it is an
 * all-pairs question and the answer for a wall depends on every other.
 */
export function wallJoints(model: HouseModel, off: PlanOffset): Map<string, Joint> {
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

  const bearing = (a: readonly [number, number], b: readonly [number, number]): number => {
    const d = (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
    return ((d % 180) + 180) % 180;
  };

  const out = new Map<string, Joint>();
  for (const s of seg) {
    const mine = bearing(s.a, s.b);
    const len = Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]) || 1;
    const ux = (s.b[0] - s.a[0]) / len;
    const uy = (s.b[1] - s.a[1]) / len;

    /** Growth at one end, `dir` pointing out of the wall there. */
    const reach = (p: readonly [number, number], dir: readonly [number, number]): number => {
      let best = 0;
      let cap = MAX_JOINT_FT;
      for (const o of seg) {
        if (o.w.id === s.w.id || o.w.level !== s.w.level) continue;
        const delta = Math.abs(mine - bearing(o.a, o.b));
        const angle = Math.min(delta, 180 - delta);

        if (angle >= MIN_CORNER_DEG) {
          // A corner, but only if the neighbour ENDS here too.
          const toEnds = Math.min(
            Math.hypot(p[0] - o.a[0], p[1] - o.a[1]),
            Math.hypot(p[0] - o.b[0], p[1] - o.b[1]),
          );
          if (toEnds > TOUCH_FT) continue;
          // Half the NEIGHBOUR's thickness: centreline to its far face, which
          // is exactly how far this wall must reach to fill the corner.
          best = Math.max(best, o.w.thickness / 2);
          continue;
        }

        // Collinear: cap short of its end, measured along the growth.
        for (const e of [o.a, o.b]) {
          const ahead = (e[0] - p[0]) * dir[0] + (e[1] - p[1]) * dir[1];
          if (ahead < -0.05 || ahead > 1.5) continue;
          cap = Math.min(cap, Math.max(0, ahead / 2 - CLEARANCE_FT));
        }
      }
      return Math.min(best, cap);
    };

    out.set(s.w.id, { start: reach(s.a, [-ux, -uy]), end: reach(s.b, [ux, uy]) });
  }
  return out;
}

/**
 * Which face of a wall looks into a room.
 *
 * A wall is one extrusion with one material, so an exterior wall's INNER face
 * was getting whatever the outer one had: stand in the living room and the
 * walls were clad in siding, or stone, or brick, depending on what had been
 * painted on outside. The room side of a wall is plaster, and this is what
 * tells the builder which side that is.
 *
 * Decided from the room regions rather than from any winding rule, because
 * `Wall.start`/`end` order is an artefact of extraction and must never be
 * load-bearing — the same lesson the elevation registration learned the hard
 * way. Probing the actual room fills either side of the wall cannot be fooled
 * by a wall drawn the other way round.
 */
export interface WallFaces {
  /** World normal of the room-side face, or null if neither side is a room. */
  inner: THREE.Vector3 | null;
  /**
   * World normal of the face that is OUTDOORS, or null if neither clearly is.
   *
   * Not simply the opposite of `inner`. "Not a room" is not the same as
   * "outside": fifteen of the forty rooms have no region, so plenty of faces
   * look into a space the room probe cannot see. This is a positive test —
   * off the floor plate entirely — and it is what makes a wall paintable.
   *
   * It matters because `kind` is not reliable about the envelope. Four walls
   * of the ADU's outer wall are drawn `interior-2x4`, and going by kind alone
   * left them white on the outside of the building with no way to paint them.
   */
  outer: THREE.Vector3 | null;
  /** Rooms on BOTH sides: internal however the wall is classified. */
  internal: boolean;
}

/**
 * Probe distances for deciding a wall is INTERNAL, feet.
 *
 * Close in, because this asks "is the space immediately against this face a
 * room" and a long reach answers a different question. At 1.5 ft the probe
 * steps over a thin partition or across a doorway into the room beyond, and
 * seven envelope walls came back internal on that evidence — including, at one
 * setting, the wall carrying the front door. A wall is internal only when
 * rooms press against both of its faces.
 */
const TIGHT_PROBES_FT = [0.5, 0.9];
/** Probe distances for deciding WHICH side is the room, feet. */
const FACE_PROBES_FT = [0.6, 1.5];
/**
 * Probe distances for the FLOOR SLAB fallback, feet.
 *
 * Deeper than the room probes, and that is the whole trick. Fifteen of the
 * forty rooms have no region — the flood fill leaked or failed — so walls that
 * only bound those rooms get no answer from the rooms at all. The slab covers
 * the whole floor plate including them, but it is drawn out past the exterior
 * face, so at 0.6 ft it reads as floor on BOTH sides of an outside wall and
 * says nothing. That overhang is inches; a room is feet. Probing at 2 and 4 ft
 * steps over the overhang and still lands inside the room.
 */
const SLAB_PROBES_FT = [2, 4];
/**
 * Positions along the wall to probe at.
 *
 * Eleven rather than five, because these walls are MIXED: several run between
 * two rooms for part of their length and along the outside for the rest, and
 * five stations cannot see that. One material per face is still the shape of
 * the answer, so a mixed wall is decided by majority — but it is decided on
 * enough evidence to be the real majority.
 */
const FACE_STATIONS = 11;
/** Fraction of stations that must hit before a side counts as a room side. */
const FACE_FRACTION = 0.3;
/**
 * Fraction of probes that must fall OFF the floor plate for a face to be
 * outdoors. Higher than FACE_FRACTION: a room needs only to be found, whereas
 * being outside is a claim about the whole face and should need most of it.
 */
const OUTDOOR_FRACTION = 0.6;

export function wallFaces(model: HouseModel, off: PlanOffset): Map<string, WallFaces> {
  /*
   * Room regions per level, in world XZ.
   *
   * De-duplicated by region index first: an open-plan space is named by
   * several rooms that all point at one region, and counting its rectangles
   * three times would only slow the probe down.
   */
  const indices = new Map<string, Set<number>>();
  for (const room of model.rooms) {
    if (room.regionIndex === null) continue;
    const set = indices.get(room.level) ?? new Set<number>();
    set.add(room.regionIndex);
    indices.set(room.level, set);
  }
  const byLevel = new Map<string, { x0: number; x1: number; z0: number; z1: number }[]>();
  for (const [levelId, set] of indices) {
    const rects: { x0: number; x1: number; z0: number; z1: number }[] = [];
    for (const i of set) {
      for (const [x, y, w, h] of model.roomRegions[i] ?? []) {
        // Plan Y is north and world Z is south, so the z range flips.
        rects.push({ x0: x - off.x, x1: x + w - off.x, z0: -(y + h - off.z), z1: -(y - off.z) });
      }
    }
    byLevel.set(levelId, rects);
  }

  const hit = (
    rects: { x0: number; x1: number; z0: number; z1: number }[],
    x: number,
    z: number,
  ): boolean => rects.some((r) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1);

  // Floor plate per level, in world XZ — the fallback for walls the room
  // regions cannot see.
  const slabOf = new Map<string, { x0: number; x1: number; z0: number; z1: number }[]>();
  for (const level of model.levels) {
    slabOf.set(
      level.id,
      level.slab.map(([x, y, w, h]) => ({
        x0: x - off.x,
        x1: x + w - off.x,
        z0: -(y + h - off.z),
        z1: -(y - off.z),
      })),
    );
  }

  const out = new Map<string, WallFaces>();
  for (const wall of model.walls) {
    const frame = model.frames.find((f) => f.id === wall.frame);
    if (!frame) {
      out.set(wall.id, { inner: null, outer: null, internal: false });
      continue;
    }
    const [ax, az] = frameToWorldXZ(wall.start, frame, off);
    const [bx, bz] = frameToWorldXZ(wall.end, frame, off);
    const angle = Math.atan2(bz - az, bx - ax);
    // The extrusion's local +Z cap, after `makeRotationY(-angle)` in
    // `wallGeometry`. Taken from the same angle so the two cannot drift.
    const n = new THREE.Vector3(-Math.sin(angle), 0, Math.cos(angle));
    const half = wall.thickness / 2;

    const count = (
      rects: { x0: number; x1: number; z0: number; z1: number }[],
      probes: number[],
    ): { plus: number; minus: number; offPlus: number; offMinus: number; need: number } => {
      let plus = 0;
      let minus = 0;
      let offPlus = 0;
      let offMinus = 0;
      for (let i = 1; i <= FACE_STATIONS; i++) {
        const t = i / (FACE_STATIONS + 1);
        const cx = ax + (bx - ax) * t;
        const cz = az + (bz - az) * t;
        for (const d of probes) {
          const r = half + d;
          if (hit(rects, cx + n.x * r, cz + n.z * r)) plus++;
          else offPlus++;
          if (hit(rects, cx - n.x * r, cz - n.z * r)) minus++;
          else offMinus++;
        }
      }
      return {
        plus,
        minus,
        offPlus,
        offMinus,
        need: Math.max(2, Math.round(FACE_STATIONS * probes.length * FACE_FRACTION)),
      };
    };

    /*
     * Which face is OUTDOORS, from the floor plate.
     *
     * A positive test, and deliberately a different one from the room probe:
     * off the slab means outside the building, whereas "no room here" only
     * means the room fill did not reach. The slab overhangs the exterior face
     * by inches, so this uses the deep probes — at 0.6 ft it reads as floor on
     * both sides of a perimeter wall and settles nothing.
     */
    const slab = count(slabOf.get(wall.level) ?? [], SLAB_PROBES_FT);
    const outNeed = Math.round(FACE_STATIONS * SLAB_PROBES_FT.length * OUTDOOR_FRACTION);
    const outside =
      slab.offPlus >= outNeed && slab.offMinus < outNeed
        ? n
        : slab.offMinus >= outNeed && slab.offPlus < outNeed
          ? n.clone().negate()
          : null;

    /*
     * Adjacency decides INTERNAL; reach decides WHICH SIDE.
     *
     * Two probes rather than one, because the two questions want different
     * distances. "Is this wall internal" needs rooms pressed against both
     * faces, or a doorway lets the probe through and an envelope wall reads as
     * a partition. "Which side is the room" wants the longer reach, because
     * the region raster leaves gaps at wall faces and a short probe alone
     * leaves walls undecided.
     */
    const rooms = byLevel.get(wall.level) ?? [];
    const tight = count(rooms, TIGHT_PROBES_FT);
    if (tight.plus >= tight.need && tight.minus >= tight.need) {
      out.set(wall.id, { inner: null, outer: outside, internal: true });
      continue;
    }

    const wide = count(rooms, FACE_PROBES_FT);
    const p = wide.plus >= wide.need;
    const m = wide.minus >= wide.need;
    if (p || m) {
      // Rooms within reach of both faces but pressed against only one: the
      // tight count breaks the tie, and it is the better evidence.
      const side =
        p && m
          ? tight.plus === tight.minus
            ? null
            : tight.plus > tight.minus
              ? n
              : n.clone().negate()
          : p
            ? n
            : n.clone().negate();
      out.set(wall.id, { inner: side, outer: outside, internal: false });
      continue;
    }

    /*
     * Nothing from the rooms — try the slab, but only accept a ONE-SIDED
     * answer.
     *
     * A slab reading on both sides means the overhang beat the probe, not that
     * the wall is internal, and whitening an envelope wall on that evidence
     * would strip the cladding off the outside of the house. Where the slab
     * cannot decide, the wall is left exactly as it was.
     */
    const sp = slab.plus >= slab.need;
    const sm = slab.minus >= slab.need;
    out.set(wall.id, {
      internal: false,
      inner: sp && sm ? null : sp ? n : sm ? n.clone().negate() : null,
      outer: outside,
    });
  }

  return out;
}

/**
 * Split an extrusion's triangles by how nearly their normal points along `dir`.
 *
 * Returns [matching, rest]. Used to peel a wall's room-side face off so it can
 * take a different material from the rest of the same wall. The threshold only
 * has to separate a flat cap from the extruded sides, which are perpendicular
 * to it, so it is not delicate.
 *
 * The opening reveals stay with `rest` on purpose: a jamb and a head are
 * perpendicular to both faces, and a window reveal finished in the wall's own
 * cladding is what the real detail does.
 */
function splitByNormal(
  geo: THREE.BufferGeometry,
  dir: THREE.Vector3,
  minDot = 0.9,
): [THREE.BufferGeometry | null, THREE.BufferGeometry | null] {
  const src = geo.index ? geo.toNonIndexed() : geo;
  const pos = src.getAttribute("position");
  const nrm = src.getAttribute("normal");
  const uv = src.getAttribute("uv");
  if (!pos || !nrm) return [null, null];

  const keep: [number[], number[], number[]] = [[], [], []];
  const rest: [number[], number[], number[]] = [[], [], []];
  for (let t = 0; t + 2 < pos.count; t += 3) {
    const d = nrm.getX(t) * dir.x + nrm.getY(t) * dir.y + nrm.getZ(t) * dir.z;
    const into = d > minDot ? keep : rest;
    for (let k = 0; k < 3; k++) {
      const i = t + k;
      into[0].push(pos.getX(i), pos.getY(i), pos.getZ(i));
      into[1].push(nrm.getX(i), nrm.getY(i), nrm.getZ(i));
      if (uv) into[2].push(uv.getX(i), uv.getY(i));
    }
  }

  const build = (parts: [number[], number[], number[]]): THREE.BufferGeometry | null => {
    if (parts[0].length === 0) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(parts[0], 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(parts[1], 3));
    if (parts[2].length > 0) g.setAttribute("uv", new THREE.Float32BufferAttribute(parts[2], 2));
    return g;
  };

  const a = build(keep);
  const b = build(rest);
  if (src !== geo) src.dispose();
  return [a, b];
}

/**
 * Walls worth painting: EVERY wall the drawing classifies as envelope.
 *
 * Decided by the wall's own kind and nothing else. An earlier version also
 * excluded walls the room probe called internal, and that was wrong twice
 * over: it took seven envelope walls 15 to 23 ft long out of the palette, and
 * it made paintability depend on a heuristic, so a probe that misjudged one
 * wall silently removed it from the model the viewer can edit.
 *
 * A wall's kind comes from the drawing — 2x6 and foundation are the envelope,
 * 2x4 is a partition — and that is the classification to trust. Interior
 * partitions stay out: both their faces are room surfaces and both are white,
 * so offering to clad one is offering something the model will not do.
 */
export function paintableWalls(model: HouseModel): Set<string> {
  const faces = wallFaces(model, planOffset(model));
  const out = new Set<string>();
  for (const wall of model.walls) {
    // Envelope by the drawing's own classification, OR any wall with a face
    // that is actually outdoors. Kind alone was still too narrow: four walls
    // of the ADU's outer wall are drawn `interior-2x4`, and they were showing
    // white on the outside of the building with no way to paint them.
    if (GROUP_OF[wall.kind] !== "interior" || faces.get(wall.id)?.outer) out.add(wall.id);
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
  const faces = wallFaces(model, off);

  /** File a geometry under a material key, once whole and once per level. */
  const push = (
    target: Map<string, THREE.BufferGeometry[]>,
    base: string,
    levelId: string,
    g: THREE.BufferGeometry,
  ): void => {
    for (const key of [base, `${levelId}:${base}`]) {
      const list = target.get(key) ?? [];
      list.push(g.clone());
      target.set(key, list);
    }
    g.dispose();
  };

  for (const wall of model.walls) {
    if (levelFilter && wall.level !== levelFilter) continue;
    const geo = wallGeometry(model, wall, off, joints.get(wall.id));
    if (!geo) continue;
    wallCount++;

    const group = GROUP_OF[wall.kind];
    const face = faces.get(wall.id);

    /*
     * A partition with no face outdoors is white on both sides, always.
     *
     * The `outer` test is what saves the ADU: four of its outer walls are
     * drawn `interior-2x4`, so going by kind alone painted the outside of the
     * building white. A wall with a face on the weather is envelope however
     * the drawing labels its studs, and it gets the exterior material when
     * nothing has been chosen for it.
     */
    if (group === "interior" && !face?.outer) {
      push(buckets, "interior", wall.level, geo);
      continue;
    }
    const effective: WallGroup = group === "interior" ? "exterior" : group;

    const finish = finishOf[wall.id];
    const target = finish ? finishBuckets : buckets;
    const base = finish ?? effective;

    /*
     * An envelope wall with rooms pressed against BOTH faces.
     *
     * Left alone it is white all over, like any other room surface — that is
     * the default and it is right. But if the viewer has deliberately picked a
     * finish for it, the choice wins and shows on both faces. Silently
     * refusing was the worse answer: an interior stone or brick feature wall
     * is a real thing to want, and a click that changes nothing reads as a
     * bug. "Interiors are white" is a default, not a prohibition.
     */
    if (face?.internal === true) {
      push(target, finish ?? "interior", wall.level, geo);
      continue;
    }

    // Peel the room-side face off so it stays plaster while the outside takes
    // the cladding.
    if (face?.inner) {
      const [innerFace, outer] = splitByNormal(geo, face.inner);
      if (innerFace && outer) {
        push(buckets, "interior", wall.level, innerFace);
        push(target, base, wall.level, outer);
        geo.dispose();
        continue;
      }
      innerFace?.dispose();
      outer?.dispose();
    }

    push(target, base, wall.level, geo);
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
