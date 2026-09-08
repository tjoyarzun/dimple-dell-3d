/**
 * Decks, guardrails and stairs.
 *
 * All three come straight from the drawing's own layers (A-FLOR, A-FLOR-HRAL,
 * S-STRS), so unlike the walls there is little inference here — the work is
 * turning stated 2D geometry into solids at the right heights.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { HouseModel } from "../model/schema";
import { planOffset, planToWorldXZ, type PlanOffset } from "./coords";
import { rakeProfile, stairAlong, stairProfile } from "./stairHeight";

const DECK_THICKNESS_FT = 0.5;
/** A101/A102 sheet notes: "36" MIN. ... GUARDRAIL". */
const RAILING_HEIGHT_FT = 3;

/**
 * How close a railing must be to a tread to count as being ON the stair.
 *
 * Distance is measured to the tread LINE, which spans the stair's full width,
 * so a rail at the edge of a tread is almost touching it. Tight on purpose: at
 * 4 ft the terrace rails beside the ADU stair's head were raked as well.
 */
const RAIL_ON_STAIR_FT = 1.5;
/** Fallback going, for a flight of one step where none can be measured. */
const TREAD_DEPTH_FT = 0.9;
/**
 * Overlap between one step and the next, as a fraction of the going.
 *
 * Adjacent blocks that merely touch leave a hairline of z-fighting along every
 * nosing. Two per cent of a 11" going is about an eighth of an inch.
 */
const STEP_OVERLAP = 1.02;
/** Two flights further apart than this do not share a landing. */
const LANDING_REACH_FT = 10;
/** Least thickness for a landing slab, feet. */
const LANDING_THICKNESS_FT = 0.75;

/**
 * Merge, normalising index-ness first.
 *
 * `mergeGeometries` returns NULL — with a console error and nothing else — if
 * some inputs are indexed and some are not. `BoxGeometry` is indexed and
 * `ExtrudeGeometry` is not, so the moment railings came in two kinds, flat
 * boxes and raked extrusions, every railing on the level disappeared. Not the
 * raked ones: ALL of them, because one merge produces one geometry.
 *
 * That is a nasty failure to debug, because a null merge looks exactly like
 * geometry that was never built. Converting to non-indexed costs some vertices
 * — a box goes from 24 to 36 — and buys immunity from ever hitting it again.
 */
function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry | null {
  if (parts.length === 0) return null;
  const mixed = parts.some((p) => p.index !== null) && parts.some((p) => p.index === null);
  const ready = mixed ? parts.map((p) => (p.index ? p.toNonIndexed() : p)) : parts;
  const m = mergeGeometries(ready, false);
  for (const p of parts) p.dispose();
  if (mixed) for (const p of ready) p.dispose();
  return m ?? null;
}

function rectsGeometry(
  rects: readonly (readonly [number, number, number, number])[],
  y: number,
  thickness: number,
  off: PlanOffset,
): THREE.BufferGeometry | null {
  const parts: THREE.BufferGeometry[] = [];
  for (const [x, py, w, h] of rects) {
    const geo = new THREE.BoxGeometry(w, thickness, h);
    geo.translate(x + w / 2 - off.x, y - thickness / 2, -(py + h / 2 - off.z));
    parts.push(geo);
  }
  return merge(parts);
}

/** A vertical panel standing on the floor, from a to b in plan. */
/**
 * A panel whose bottom AND top follow a stair, at a constant height above it.
 *
 * A guardrail beside a stair sits ON the stair, so both its edges rake. Built
 * flat — one box at its level's floor plus 3 ft — the ADU stairwell's rails
 * came out as two bands, one at -8 and one at +3, with the stair running
 * diagonally between them and through both.
 *
 * `tops` are absolute elevations sampled along the run, so the outline is that
 * profile and the same profile lifted by `height`.
 */
function rakedPanel(
  a: readonly [number, number],
  b: readonly [number, number],
  tops: number[],
  height: number,
  thickness: number,
  off: PlanOffset,
): THREE.BufferGeometry | null {
  const [ax, az] = planToWorldXZ([a[0], a[1]], off);
  const [bx, bz] = planToWorldXZ([b[0], b[1]], off);
  const length = Math.hypot(bx - ax, bz - az);
  if (length < 0.1 || tops.length < 2) return null;

  // Relative to the lowest point, so the shape sits at y >= 0 and one
  // translate puts it in place.
  const baseY = Math.min(...tops);
  const shape = new THREE.Shape();
  const xAt = (i: number): number => (i / (tops.length - 1)) * length;
  shape.moveTo(0, tops[0]! - baseY);
  for (let i = 1; i < tops.length; i++) shape.lineTo(xAt(i), tops[i]! - baseY);
  for (let i = tops.length - 1; i >= 0; i--) shape.lineTo(xAt(i), tops[i]! - baseY + height);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false });
  geo.applyMatrix4(new THREE.Matrix4().makeRotationY(-Math.atan2(bz - az, bx - ax)));
  geo.translate(ax, baseY + off.y, az);
  // Extrusion grew one way from the centreline; centre it.
  const angle = Math.atan2(bz - az, bx - ax);
  geo.translate(Math.sin(angle) * (thickness / 2), 0, -Math.cos(angle) * (thickness / 2));
  return geo;
}

function panel(
  a: readonly [number, number],
  b: readonly [number, number],
  baseY: number,
  height: number,
  thickness: number,
  off: PlanOffset,
): THREE.BufferGeometry | null {
  const [ax, az] = planToWorldXZ([a[0], a[1]], off);
  const [bx, bz] = planToWorldXZ([b[0], b[1]], off);
  const length = Math.hypot(bx - ax, bz - az);
  if (length < 0.1) return null;

  const geo = new THREE.BoxGeometry(length, height, thickness);
  geo.rotateY(-Math.atan2(bz - az, bx - ax));
  geo.translate((ax + bx) / 2, baseY + height / 2, (az + bz) / 2);
  return geo;
}

/**
 * A guardrail as a rail, not a wall.
 *
 * Every railing was one solid 1.8" panel three feet tall, which beside a stair
 * reads as a parapet and hides the flight behind it — in the stairwell the
 * guards were heavier than the stair they protect. The drawings call for
 * something you can see through: A002 asks for a 36" metal stair handrail, and
 * the general notes specify cable rail at the decks.
 *
 * So: a top rail, four cables under it, and posts at about 4 ft. All of it
 * follows `footAt`, which is the rail's base sampled along the run — constant
 * on a floor, the stair's own profile beside a flight — so a raked rail rakes
 * as one piece instead of stepping.
 */
const RAIL_BAR_FT = 0.14;
const RAIL_CABLE_FT = 0.06;
const RAIL_CABLE_COUNT = 4;
const RAIL_POST_FT = 0.12;
const RAIL_POST_SPACING_FT = 4;

function railingParts(
  a: readonly [number, number],
  b: readonly [number, number],
  footAt: number[],
  off: PlanOffset,
): THREE.BufferGeometry[] {
  const parts: THREE.BufferGeometry[] = [];
  const lift = (d: number): number[] => footAt.map((v) => v + d);

  const top = rakedPanel(
    a,
    b,
    lift(RAILING_HEIGHT_FT - RAIL_BAR_FT),
    RAIL_BAR_FT,
    RAIL_BAR_FT,
    off,
  );
  if (top) parts.push(top);

  for (let i = 1; i <= RAIL_CABLE_COUNT; i++) {
    const at = (i / (RAIL_CABLE_COUNT + 1)) * (RAILING_HEIGHT_FT - RAIL_BAR_FT);
    const cable = rakedPanel(a, b, lift(at), RAIL_CABLE_FT, RAIL_CABLE_FT, off);
    if (cable) parts.push(cable);
  }

  const [ax, az] = planToWorldXZ([a[0], a[1]], off);
  const [bx, bz] = planToWorldXZ([b[0], b[1]], off);
  const length = Math.hypot(bx - ax, bz - az);
  if (length < 0.1) return parts;
  const posts = Math.max(1, Math.round(length / RAIL_POST_SPACING_FT));
  for (let i = 0; i <= posts; i++) {
    const s = i / posts;
    // Sample the foot at the same parameter the bars use.
    const f = s * (footAt.length - 1);
    const lo = Math.floor(f);
    const hi = Math.min(footAt.length - 1, lo + 1);
    const base = footAt[lo]! + (footAt[hi]! - footAt[lo]!) * (f - lo);
    const geo = new THREE.BoxGeometry(RAIL_POST_FT, RAILING_HEIGHT_FT, RAIL_POST_FT);
    geo.translate(ax + (bx - ax) * s, base + off.y + RAILING_HEIGHT_FT / 2, az + (bz - az) * s);
    parts.push(geo);
  }
  return parts;
}

/** Midpoint of a drawn tread line. */
const treadMid = (t: readonly number[]): [number, number] => [
  (t[0]! + t[2]!) / 2,
  (t[1]! + t[3]!) / 2,
];

/**
 * A flight's going, measured from its own treads rather than assumed.
 *
 * The drawing gives tread lines, not depths, so the going is the spacing
 * between them — 10" on the main stair, 11" on the site stairs. Using one
 * constant for both left a gap on the coarser flights and an overlap on the
 * finer ones.
 */
function flightGoing(treads: readonly (readonly number[])[]): number {
  if (treads.length < 2) return TREAD_DEPTH_FT;
  let sum = 0;
  for (let i = 1; i < treads.length; i++) {
    const a = treadMid(treads[i - 1]!);
    const b = treadMid(treads[i]!);
    sum += Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  const going = sum / (treads.length - 1);
  return going > 0.1 ? going : TREAD_DEPTH_FT;
}

/**
 * The landing where one flight turns into the next.
 *
 * Every stair in this house that changes direction does it on a landing — the
 * main stair, the ADU stair down from the garage, and the east site stair all
 * switch back — and the flights were being drawn with nothing between them, so
 * each one climbed to its top step and stopped in mid air.
 *
 * The slab spans the last tread of the lower flight and the first tread of the
 * upper one. Its top sits at the upper flight's own base, which is one riser
 * above the lower flight's last tread — so the two flights meet on it exactly,
 * without needing a landing to be stated anywhere in the model.
 */
function landings(
  model: HouseModel,
  levelId: string,
  floorY: number,
  off: PlanOffset,
): THREE.BufferGeometry[] {
  const byStair = new Map<string, HouseModel["stairs"]>();
  for (const run of model.stairs) {
    if (run.level !== levelId) continue;
    byStair.set(run.stairId, [...(byStair.get(run.stairId) ?? []), run]);
  }

  const out: THREE.BufferGeometry[] = [];
  for (const flights of byStair.values()) {
    const sorted = [...flights].sort((p, q) => p.baseOffsetFt - q.baseOffsetFt);
    for (let i = 1; i < sorted.length; i++) {
      const lower = sorted[i - 1]!;
      const upper = sorted[i]!;
      const last = lower.treads[lower.treads.length - 1];
      const first = upper.treads[0];
      if (!last || !first) continue;
      const lowerEnd = treadMid(last);
      const upperStart = treadMid(first);
      if (Math.hypot(upperStart[0] - lowerEnd[0], upperStart[1] - lowerEnd[1]) > LANDING_REACH_FT) {
        continue;
      }

      // Order the quad so it does not cross itself: join each end of the lower
      // tread to the nearer end of the upper one.
      const a1: [number, number] = [last[0]!, last[1]!];
      const a2: [number, number] = [last[2]!, last[3]!];
      const b1: [number, number] = [first[0]!, first[1]!];
      const b2: [number, number] = [first[2]!, first[3]!];
      const straight =
        Math.hypot(a2[0] - b1[0], a2[1] - b1[1]) + Math.hypot(a1[0] - b2[0], a1[1] - b2[1]);
      const crossed =
        Math.hypot(a2[0] - b2[0], a2[1] - b2[1]) + Math.hypot(a1[0] - b1[0], a1[1] - b1[1]);
      const quad = straight <= crossed ? [a1, a2, b1, b2] : [a1, a2, b2, b1];

      const top = floorY + upper.baseOffsetFt;
      const thickness = Math.max(LANDING_THICKNESS_FT, upper.riseFt);
      /*
       * Built in world XZ and laid flat.
       *
       * ExtrudeGeometry works in the shape's XY and pushes along +Z, so the
       * shape carries (worldX, -worldZ) and a quarter turn about X brings the
       * extrusion onto the vertical. Negating Z in the shape is what keeps the
       * turn from mirroring the landing.
       */
      const shape = new THREE.Shape();
      quad.forEach((p, k) => {
        const [wx, wz] = planToWorldXZ(p, off);
        if (k === 0) shape.moveTo(wx, -wz);
        else shape.lineTo(wx, -wz);
      });
      shape.closePath();
      const geo = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false });
      geo.rotateX(-Math.PI / 2);
      geo.translate(0, top - thickness, 0);
      out.push(geo);
    }
  }
  return out;
}

export interface BuiltFeatures {
  decks: Record<string, THREE.BufferGeometry>;
  railings: Record<string, THREE.BufferGeometry>;
  stairs: Record<string, THREE.BufferGeometry>;
  roof: THREE.BufferGeometry | null;
  /** Driveway paving, and the graded fill holding it up. */
  driveway: THREE.BufferGeometry | null;
  grade: THREE.BufferGeometry | null;
  /** Level the driveway sits on, for the visibility toggles. */
  drivewayLevel: string;
}

export function buildFeatures(model: HouseModel): BuiltFeatures {
  const off = planOffset(model);
  const decks: Record<string, THREE.BufferGeometry> = {};
  const railings: Record<string, THREE.BufferGeometry> = {};
  const stairs: Record<string, THREE.BufferGeometry> = {};

  for (const level of model.levels) {
    const floorY = level.elevation + off.y;

    const deck = rectsGeometry(level.deck, floorY, DECK_THICKNESS_FT, off);
    if (deck) decks[level.id] = deck;

    const railParts: THREE.BufferGeometry[] = [];
    for (const r of model.railings) {
      if (r.level !== level.id) continue;
      /*
       * On a stair, the rail rakes with it; anywhere else it is flat.
       *
       * A tight reach on purpose: distance is measured to the tread LINE, which
       * spans the stair's width, so a rail at the edge of a tread is almost
       * touching it while a terrace rail a couple of feet outboard is not. At
       * 4 ft the deck rails beside the stair's head were being raked too.
       */
      const onStair = stairAlong(model, r.a, r.b, RAIL_ON_STAIR_FT, 0.6, level.id);
      const raw = onStair ? stairProfile(model, r.a, r.b, onStair, level.id) : null;
      // Straightened: a handrail rakes, it does not follow tread by tread.
      const tops = raw ? rakeProfile(raw) : null;
      // `rakedPanel` works in model elevations and adds off.y itself, so the
      // foot of a flat rail is the level's own elevation, not `floorY`.
      const foot = tops ?? [level.elevation, level.elevation];
      for (const g of railingParts(r.a, r.b, foot, off)) railParts.push(g);
    }
    const rail = merge(railParts);
    if (rail) railings[level.id] = rail;

    /*
     * Steps as SOLIDS, not floating slabs.
     *
     * A tread was drawn as a 3" plate at its own height, which from outside
     * read as a ladder: daylight between every step, and the ADU stairwell a
     * black gash in the ground. A stair is a mass with risers. Each step is a
     * block one riser tall whose top is the tread, so it lands exactly on the
     * step below and the flight comes out continuous, closed, and with a
     * stepped soffit — which is what a poured concrete site stair is, and near
     * enough to a boxed interior one.
     */
    const stepParts: THREE.BufferGeometry[] = [];
    for (const run of model.stairs) {
      if (run.level !== level.id) continue;
      const going = flightGoing(run.treads);
      run.treads.forEach((t, i) => {
        // Every flight climbs from treads[0]. `baseOffsetFt` carries the height
        // reached by the flight below, so a switchback's upper flight starts at
        // its landing rather than back down at the floor.
        const y = floorY + run.baseOffsetFt + (i + 1) * run.riseFt;
        const g = panel(
          [t[0], t[1]],
          [t[2], t[3]],
          y - run.riseFt,
          run.riseFt,
          going * STEP_OVERLAP,
          off,
        );
        if (g) stepParts.push(g);
      });
    }
    for (const g of landings(model, level.id, floorY, off)) stepParts.push(g);
    const step = merge(stepParts);
    if (step) stairs[level.id] = step;
  }

  /*
   * UVs in FEET, along the building's own axes, so the roof can carry relief.
   *
   * BoxGeometry's UVs run 0..1 per face, which for a texture whose repeat is
   * set from a tile size in feet means one rectangle shows a smeared fraction
   * of a tile. Walls avoid this because ExtrudeGeometry generates UVs from the
   * shape's own feet-valued coordinates; a box has to be told.
   *
   * Rotated into the main frame rather than left on the world axes: the house
   * sits about 70 degrees off north, and standing seams have to run up the
   * slope, not diagonally across it.
   *
   * ONLY the up-and-down faces. A box's side faces are vertical, so projecting
   * them onto XZ collapses each one's UV quad to a line — zero area, and a
   * normal map on a zero-area UV gives the shader no derivatives to build a
   * tangent frame from, which shows up as black fringing along the 11 7/8"
   * fascia. Those faces keep the 0..1 UVs BoxGeometry gave them.
   */
  const seamUvs = (geo: THREE.BufferGeometry, m: HouseModel, o: PlanOffset): void => {
    const frame = m.frames[0];
    const t = frame ? (-frame.rotationDeg * Math.PI) / 180 : 0;
    const cos = Math.cos(t);
    const sin = Math.sin(t);
    const pos = geo.attributes.position!;
    const uv = geo.attributes.uv;
    const nrm = geo.attributes.normal;
    if (!uv || !nrm) return;
    for (let i = 0; i < pos.count; i++) {
      if (Math.abs(nrm.getY(i)) < 0.7) continue;
      const px = pos.getX(i) + o.x;
      const py = o.z - pos.getZ(i);
      uv.setXY(i, px * cos - py * sin, px * sin + py * cos);
    }
    uv.needsUpdate = true;
  };

  // The roof is drawn once, on A103, and belongs to the building rather than to
  // a level; it is toggled separately so the interior can be seen from above.
  let roof: THREE.BufferGeometry | null = null;
  const roofParts: THREE.BufferGeometry[] = [];
  for (const r of model.roof) {
    const level = model.levels.find((l) => l.id === r.level);
    if (!level) continue;
    const base = level.elevation + off.y;
    for (const [rx, ry, rw, rh] of r.rects) {
      const geo = new THREE.BoxGeometry(rw, r.thicknessFt, rh);
      geo.translate(rx + rw / 2 - off.x, 0, -(ry + rh / 2 - off.z));

      /*
       * Slope the slab by moving each vertex onto the plane.
       *
       * Rotating the whole box would be simpler and wrong: adjacent rectangles
       * would pivot about their own centres and open gaps along every seam.
       * Displacing vertices keeps the thickness constant and the surface
       * continuous, because every rectangle reads its height from the same
       * plane equation.
       *
       * Y already holds +/- half the thickness from BoxGeometry, so adding the
       * plane height gives a slab of constant thickness rather than a wedge.
       */
      const pos = geo.attributes.position!;
      for (let i = 0; i < pos.count; i++) {
        // World back to plan: X is offset, Z is negated (plan Y is north).
        const planX = pos.getX(i) + off.x;
        const planY = off.z - pos.getZ(i);
        const z =
          r.topFt +
          (planX - r.originAt[0]) * r.gradient[0] +
          (planY - r.originAt[1]) * r.gradient[1];
        pos.setY(i, base + z + pos.getY(i));
      }
      pos.needsUpdate = true;
      geo.computeVertexNormals();
      seamUvs(geo, model, off);
      roofParts.push(geo);
    }
  }
  roof = merge(roofParts);

  /*
   * The driveway, and the ground it stands on.
   *
   * It is placed at the garage floor because that is the only elevation the
   * drawings fix — A002 defers grading to civil and carries no spot elevations.
   * The site drops about 11 ft from there to the walk-out side, where the flat
   * ground pad sits, so paving alone would hang in the air. The second mesh is
   * the embankment between the two, which is really there: it is why A002 calls
   * for 36-42" retaining walls around the garage.
   */
  const dLevel = model.levels.find((l) => l.id === model.driveway.level);
  let driveway: THREE.BufferGeometry | null = null;
  let grade: THREE.BufferGeometry | null = null;
  if (dLevel && model.driveway.rects.length > 0) {
    const topY = dLevel.elevation + off.y;
    driveway = rectsGeometry(model.driveway.rects, topY, DECK_THICKNESS_FT, off);

    // Ground level is the lowest floor, which planOffset puts at y = 0.
    const groundY = 0;
    const fill = topY - DECK_THICKNESS_FT - groundY;
    if (fill > 0.1) {
      grade = rectsGeometry(model.driveway.rects, topY - DECK_THICKNESS_FT, fill, off);
    }
  }

  return {
    decks,
    railings,
    stairs,
    roof,
    driveway,
    grade,
    drivewayLevel: model.driveway.level,
  };
}
