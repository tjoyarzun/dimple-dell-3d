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
import { stairAlong, stairProfile } from "./stairHeight";

const DECK_THICKNESS_FT = 0.5;
/** A101/A102 sheet notes: "36" MIN. ... GUARDRAIL". */
const RAILING_HEIGHT_FT = 3;
const RAILING_THICKNESS_FT = 0.15;

/**
 * How close a railing must be to a tread to count as being ON the stair.
 *
 * Distance is measured to the tread LINE, which spans the stair's full width,
 * so a rail at the edge of a tread is almost touching it. Tight on purpose: at
 * 4 ft the terrace rails beside the ADU stair's head were raked as well.
 */
const RAIL_ON_STAIR_FT = 1.5;
/** Treads are drawn as lines; give them a real nosing depth to stand on. */
const TREAD_DEPTH_FT = 0.9;
const TREAD_THICKNESS_FT = 0.25;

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
  const mixed =
    parts.some((p) => p.index !== null) && parts.some((p) => p.index === null);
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
      const tops = onStair ? stairProfile(model, r.a, r.b, onStair, level.id) : null;
      const g = tops
        ? rakedPanel(r.a, r.b, tops, RAILING_HEIGHT_FT, RAILING_THICKNESS_FT, off)
        : panel(r.a, r.b, floorY, RAILING_HEIGHT_FT, RAILING_THICKNESS_FT, off);
      if (g) railParts.push(g);
    }
    const rail = merge(railParts);
    if (rail) railings[level.id] = rail;

    const stepParts: THREE.BufferGeometry[] = [];
    for (const run of model.stairs) {
      if (run.level !== level.id) continue;
      run.treads.forEach((t, i) => {
        // Every flight climbs from treads[0]. `baseOffsetFt` carries the height
        // reached by the flight below, so a switchback's upper flight starts at
        // its landing rather than back down at the floor.
        const y = floorY + run.baseOffsetFt + (i + 1) * run.riseFt;
        const g = panel(
          [t[0], t[1]],
          [t[2], t[3]],
          y - TREAD_THICKNESS_FT,
          TREAD_THICKNESS_FT,
          TREAD_DEPTH_FT,
          off,
        );
        if (g) stepParts.push(g);
      });
    }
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
          r.topFt + (planX - r.originAt[0]) * r.gradient[0] + (planY - r.originAt[1]) * r.gradient[1];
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
