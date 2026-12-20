/**
 * Decks, guardrails and stairs.
 *
 * All three come straight from the drawing's own layers (A-FLOR, A-FLOR-HRAL,
 * S-STRS), so unlike the walls there is little inference here — the work is
 * turning stated 2D geometry into solids at the right heights.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { effectiveSill, type HouseModel, type Wall } from "../model/schema";
import { frameToPage, frameToWorldXZ, planOffset, planToWorldXZ, type PlanOffset } from "./coords";
import { nearestTread, rakeProfile, stairAlong, stairProfile } from "./stairHeight";

export const DECK_THICKNESS_FT = 0.5;
/**
 * Structural floor slab, feet. Lives here so the footings can stop under it.
 *
 * `buildFloors` imports it rather than keeping its own copy: the stem has to
 * end exactly where the slab begins, and two constants that must agree are one
 * constant waiting to disagree.
 */
export const SLAB_THICKNESS_FT = 0.5;
/** A101/A102 sheet notes: "36" MIN. ... GUARDRAIL". */
export const RAILING_HEIGHT_FT = 3;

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
/**
 * Top of footing, feet below the floor of the level it carries.
 *
 * STATED, not chosen: A301 carries a `T.O. FOOTING` level tag, and the
 * difference between level tags is free of the constant offset a tag's text
 * sits at above its own line. Two independent checks say the datum is read
 * right — `SECOND LEVEL` minus `FIRST LEVEL` comes out at exactly 11.00 ft,
 * which is the model's own storey height, and `T.O. ROOF` minus `SECOND LEVEL`
 * at 23.74 ft, which is A201's 23'-8 7/8" to the inch.
 *
 * This doubles as the answer to how far the house stands above the ground: the
 * pad is set at the top of footing, so the building sits ON its foundation
 * rather than on the grass, and the footing edge reads as a step at grade.
 * That is a deliberate choice in a model with no terrain — A002 defers grading
 * to civil and carries no spot elevations, so "finish grade" is a fiction here
 * whichever number is picked. Picking the one the drawing states is better
 * than inventing a reveal.
 */
export const FOOTING_BELOW_FLOOR_FT = 2.29;
/**
 * The pad itself, measured off A301's section rather than assumed.
 *
 * Seven horizontal runs at the footing level have a median length of 2.51 ft,
 * and the pair of lines bounding the deeper pads sit 0.83 ft apart — a 2'-6"
 * by 10" footing. Sizes are formally "PER STRUCTURAL" and those drawings are
 * not in the set, so the section is the best evidence available.
 */
const FOOTING_WIDTH_FT = 2.5;
const FOOTING_THICKNESS_FT = 0.83;

/**
 * How far the ground pad sits below the lowest floor: the BOTTOM of footing.
 *
 * So the house stands on its footings with them fully visible, the way the
 * foundation reads once poured and before backfill. Two reasons for the bottom
 * rather than the top. It is made only of numbers the drawing gives — the
 * stated T.O. FOOTING plus the measured pad — where any reveal above that
 * would be invented, since A002 defers grading to civil and carries no spot
 * elevations. And a pad at the TOP of footing puts the pad and every footing's
 * upper face in the same plane, which is the coplanar-face flicker the wall
 * corners already taught: two surfaces at one depth, and the winner changes as
 * the camera moves.
 */
export const PAD_BELOW_FLOOR_FT = FOOTING_BELOW_FLOOR_FT + FOOTING_THICKNESS_FT;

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

/**
 * The raster the extraction fills paving and slabs on, feet.
 *
 * Not a guess: every rect in the model is a multiple of this, and it is the
 * grid `tools/10-dxf-model.ts` floods on.
 */
const PAVING_GRID_FT = 0.25;
/**
 * Close seams up to twice this many cells wide. Two cells is 6 inches.
 *
 * A score joint is a groove in one slab, not a gap between two — but the flood
 * fill that traces the paving is bounded by every line A002 draws, joints
 * included, so each joint came through as an unfilled seam and the driveway
 * arrived split into pieces with the embankment showing between them.
 *
 * Two cells is measured rather than picked. Closing at 0.25 ft adds 2.6 SF and
 * leaves the seams; at 0.5 ft it adds 18.6 SF, which is the seams; at 0.75 ft
 * only 5 SF more, so the seams are done; at 1 ft it jumps to 51 SF, which is
 * the outline starting to grow. The elbow is at 0.5 ft.
 */
const SEAM_CELLS = 2;

/**
 * Bridge thin seams in a set of grid-aligned rects.
 *
 * A morphological close — dilate, then erode by the same radius — which fills
 * anything narrower than the radius and leaves the outline where it was. Done
 * here rather than in the extraction because the model records what the
 * drawing draws; that a score joint is not a hole is a fact about paving, and
 * belongs with the thing that builds paving.
 */
/** A grid-aligned mask over a set of rects, plus how to read it back. */
interface Raster {
  cell: Uint8Array<ArrayBuffer>;
  w: number;
  h: number;
  x0: number;
  y0: number;
}

/** Rasterise rects onto the paving grid, with `pad` cells of margin. */
function rasterOf(
  rects: readonly (readonly [number, number, number, number])[],
  pad: number,
): Raster | null {
  const G = PAVING_GRID_FT;
  const xs = rects.flatMap((r) => [r[0], r[0] + r[2]]);
  const ys = rects.flatMap((r) => [r[1], r[1] + r[3]]);
  const x0 = Math.min(...xs) - pad * G;
  const y0 = Math.min(...ys) - pad * G;
  const w = Math.ceil((Math.max(...xs) + pad * G - x0) / G);
  const h = Math.ceil((Math.max(...ys) + pad * G - y0) / G);
  // A cap, because these come from extraction and a stray rect could make the
  // raster enormous. Callers fall back to the rects they already had.
  if (w <= 0 || h <= 0 || w * h > 4_000_000) return null;

  const cell = new Uint8Array(new ArrayBuffer(w * h));
  for (const [rx, ry, rw, rh] of rects) {
    const i0 = Math.round((rx - x0) / G);
    const j0 = Math.round((ry - y0) / G);
    const i1 = Math.round((rx + rw - x0) / G);
    const j1 = Math.round((ry + rh - y0) / G);
    for (let j = j0; j < j1; j++) {
      for (let i = i0; i < i1; i++) if (i >= 0 && i < w && j >= 0 && j < h) cell[j * w + i] = 1;
    }
  }
  return { cell, w, h, x0, y0 };
}

/**
 * Mask back to rects: greedy runs along x, merged up y.
 *
 * Without the merge a 1,250 SF driveway becomes twenty thousand boxes.
 */
function rectsOf(r: Raster): [number, number, number, number][] {
  const G = PAVING_GRID_FT;
  const out: [number, number, number, number][] = [];
  const open = new Map<string, { x: number; w: number; y: number; h: number }>();
  for (let j = 0; j < r.h; j++) {
    const runs: [number, number][] = [];
    let i = 0;
    while (i < r.w) {
      if (!r.cell[j * r.w + i]) {
        i++;
        continue;
      }
      const startI = i;
      while (i < r.w && r.cell[j * r.w + i]) i++;
      runs.push([startI, i - startI]);
    }
    const keys = new Set<string>();
    for (const [ri, rw] of runs) {
      const key = `${ri}:${rw}`;
      keys.add(key);
      const prev = open.get(key);
      if (prev) prev.h += G;
      else open.set(key, { x: r.x0 + ri * G, w: rw * G, y: r.y0 + j * G, h: G });
    }
    for (const [key, q] of [...open]) {
      if (keys.has(key)) continue;
      out.push([q.x, q.y, q.w, q.h]);
      open.delete(key);
    }
  }
  for (const q of open.values()) out.push([q.x, q.y, q.w, q.h]);
  return out;
}

/**
 * Bridge thin seams in a set of grid-aligned rects.
 *
 * A morphological close — dilate, then erode by the same radius — which fills
 * anything narrower than the radius and leaves the outline where it was. Done
 * here rather than in the extraction because the model records what the
 * drawing draws; that a score joint is not a hole is a fact about paving, and
 * belongs with the thing that builds paving.
 */
export function closeSeams(
  rects: readonly (readonly [number, number, number, number])[],
  radius = SEAM_CELLS,
): [number, number, number, number][] {
  if (rects.length === 0) return [];
  const r = rasterOf(rects, radius + 1);
  if (!r) return rects.map((q) => [...q] as [number, number, number, number]);

  // Circular structuring element, so a close does not square off the corners.
  const offsets: [number, number][] = [];
  for (let dj = -radius; dj <= radius; dj++) {
    for (let di = -radius; di <= radius; di++) {
      if (di * di + dj * dj <= radius * radius) offsets.push([di, dj]);
    }
  }
  const pass = (src: Uint8Array, grow: boolean): Uint8Array<ArrayBuffer> => {
    const out = new Uint8Array(new ArrayBuffer(r.w * r.h));
    for (let j = 0; j < r.h; j++) {
      for (let i = 0; i < r.w; i++) {
        let any = false;
        let all = true;
        for (const [di, dj] of offsets) {
          const y = j + dj;
          const x = i + di;
          const v = y >= 0 && y < r.h && x >= 0 && x < r.w ? src[y * r.w + x]! : 0;
          if (v) any = true;
          else all = false;
        }
        out[j * r.w + i] = grow ? (any ? 1 : 0) : all ? 1 : 0;
      }
    }
    return out;
  };
  return rectsOf({ ...r, cell: pass(pass(r.cell, true), false) });
}

/**
 * The holes a set of surfaces encloses but does not cover.
 *
 * Returned as rects to hand to whichever surface should own them. The driveway
 * and the terrace decking in front of the house sit at the SAME level and the
 * extraction traces them separately, so wherever their rasterised edges failed
 * to meet there was a bite of embankment showing between two hard surfaces —
 * 26 of them, 38 SF in all, the largest 15 SF.
 *
 * Enclosed is the whole safety argument. A hole with hard surface all the way
 * round it cannot be somewhere paving should not go, so filling it can never
 * put paving out in mid air the way growing an outline could.
 */
export function enclosedHoles(
  rects: readonly (readonly [number, number, number, number])[],
): [number, number, number, number][] {
  if (rects.length === 0) return [];
  const r = rasterOf(rects, 1);
  if (!r) return [];
  const { cell, w, h } = r;

  // Flood the empty cells inward from the border. What it cannot reach is
  // enclosed.
  const outside = new Uint8Array(new ArrayBuffer(w * h));
  const stack: number[] = [];
  for (let i = 0; i < w; i++) stack.push(i, (h - 1) * w + i);
  for (let j = 0; j < h; j++) stack.push(j * w, j * w + w - 1);
  while (stack.length) {
    const k = stack.pop()!;
    if (k < 0 || k >= w * h || cell[k] || outside[k]) continue;
    outside[k] = 1;
    const i = k % w;
    const j = (k - i) / w;
    if (i > 0) stack.push(k - 1);
    if (i < w - 1) stack.push(k + 1);
    if (j > 0) stack.push(k - w);
    if (j < h - 1) stack.push(k + w);
  }

  const holes = new Uint8Array(new ArrayBuffer(w * h));
  for (let k = 0; k < w * h; k++) if (!cell[k] && !outside[k]) holes[k] = 1;
  return rectsOf({ ...r, cell: holes });
}

/**
 * A horizontal surface with the stairwells cut out of it.
 *
 * A stair descending through a floor or a deck needs an opening in it, and the
 * extraction traces surfaces and stairs from different layers with neither
 * knowing about the other — so the rear deck was laid straight over the north
 * stair and the upper floor straight over the main stairwell, treads emerging
 * from underneath a surface you could apparently walk across.
 *
 * `elevationFt` is the surface's own height, and the rule is that anything
 * BELOW it is under it and must show through. That gate is the whole subtlety.
 * Four stairs touch the lower level and three of them go UP from it; cutting
 * every footprint regardless took 153 SF out of that deck, a quarter of it,
 * because their landings and bottom steps ARE deck. Only what passes beneath a
 * surface makes a hole in it.
 *
 * Landings are cut as well as treads. A landing is part of a stairwell, so a
 * floor over one is as wrong as a floor over a flight — and the main stair
 * turns on a landing, so cutting only treads left a tongue of floor across the
 * middle of the opening.
 */
export function withoutStairs(
  rects: readonly (readonly [number, number, number, number])[],
  model: HouseModel,
  elevationFt: number,
): [number, number, number, number][] {
  const keep = (q: readonly (readonly [number, number, number, number])[]) =>
    q.map((r) => [...r] as [number, number, number, number]);
  if (rects.length === 0) return [];

  /** Below the surface by more than a rounding error. */
  const under = (topFt: number): boolean => topFt <= elevationFt - 0.1;

  const treads = model.stairs.filter(
    (run) =>
      !run.coveredAbove &&
      run.treads.some((_, i) => {
        const level = model.levels.find((l) => l.id === run.level);
        return level ? under(level.elevation + run.baseOffsetFt + (i + 1) * run.riseFt) : false;
      }),
  );
  const pads = landingQuads(model).filter((l) => !l.covered && under(l.topFt));
  // Landing pads below the surface too: the main stair's half-turn landing is one.
  const lowPads = model.pads.filter((p) => {
    const level = model.levels.find((l) => l.id === p.level);
    return level ? under(level.elevation + p.offsetFt) : false;
  });
  if (treads.length === 0 && pads.length === 0 && lowPads.length === 0) return keep(rects);

  const r = rasterOf(rects, 1);
  if (!r) return keep(rects);
  const G = PAVING_GRID_FT;

  for (const run of treads) {
    const level = model.levels.find((l) => l.id === run.level);
    if (!level) continue;
    const reach = (goingOf(run) / 2) * STEP_OVERLAP;
    run.treads.forEach((t, idx) => {
      if (!under(level.elevation + run.baseOffsetFt + (idx + 1) * run.riseFt)) return;
      const ax = t[0];
      const ay = t[1];
      const dx = t[2] - ax;
      const dy = t[3] - ay;
      const len = Math.hypot(dx, dy);
      if (len < 1e-6) return;
      const ux = dx / len;
      const uy = dy / len;
      for (let j = 0; j < r.h; j++) {
        for (let i = 0; i < r.w; i++) {
          const k = j * r.w + i;
          if (!r.cell[k]) continue;
          const px = r.x0 + (i + 0.5) * G - ax;
          const py = r.y0 + (j + 0.5) * G - ay;
          const along = px * ux + py * uy;
          const across = px * -uy + py * ux;
          if (along >= -G && along <= len + G && Math.abs(across) <= reach) r.cell[k] = 0;
        }
      }
    });
  }

  // Landings: a convex quad, so a winding test is enough.
  for (const pad of pads) {
    for (let j = 0; j < r.h; j++) {
      for (let i = 0; i < r.w; i++) {
        const k = j * r.w + i;
        if (!r.cell[k]) continue;
        const px = r.x0 + (i + 0.5) * G;
        const py = r.y0 + (j + 0.5) * G;
        let sign = 0;
        let inside = true;
        for (let e = 0; e < pad.quad.length && inside; e++) {
          const a = pad.quad[e]!;
          const b = pad.quad[(e + 1) % pad.quad.length]!;
          const cross = (b[0] - a[0]) * (py - a[1]) - (b[1] - a[1]) * (px - a[0]);
          if (Math.abs(cross) < 1e-9) continue;
          const s = cross > 0 ? 1 : -1;
          if (sign === 0) sign = s;
          else if (s !== sign) inside = false;
        }
        if (inside) r.cell[k] = 0;
      }
    }
  }

  // Pads need not be convex (the one outside D101A is not).
  for (const pad of lowPads) {
    for (let j = 0; j < r.h; j++) {
      for (let i = 0; i < r.w; i++) {
        const k = j * r.w + i;
        if (r.cell[k] && insidePolygon([r.x0 + (i + 0.5) * G, r.y0 + (j + 0.5) * G], pad.outline))
          r.cell[k] = 0;
      }
    }
  }

  return rectsOf(r);
}

/**
 * A floor with the doorways that pass THROUGH it cut out.
 *
 * Almost every opening sits on its own floor and never meets another. D101A
 * does not: it starts on the main stair's upper landing, 4.29 ft below L2, and
 * runs 2.71 ft past it — and the L2 slab, which reaches into the wall to meet
 * the facade, ran straight across the glass at 11 ft. The cut is the opening's
 * width along its wall and the wall's thickness plus 6" across it.
 */
export function withoutDoorways(
  rects: readonly (readonly [number, number, number, number])[],
  model: HouseModel,
  elevationFt: number,
): [number, number, number, number][] {
  const keep = (q: readonly (readonly [number, number, number, number])[]) =>
    q.map((r) => [...r] as [number, number, number, number]);
  if (rects.length === 0) return [];

  const cuts: { ax: number; ay: number; ux: number; uy: number; len: number; half: number }[] = [];
  for (const w of model.walls) {
    const level = model.levels.find((l) => l.id === w.level);
    const frame = model.frames.find((f) => f.id === w.frame);
    if (!level || !frame) continue;
    const a = frameToPage(w.start, frame);
    const b = frameToPage(w.end, frame);
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 1e-6) continue;
    const ux = (b[0] - a[0]) / len;
    const uy = (b[1] - a[1]) / len;
    for (const o of w.openings) {
      const spec = model.openings[o.ref];
      const sill = spec ? effectiveSill(spec, o) : null;
      if (!spec || sill === null) continue;
      const lo = level.elevation + sill;
      if (!(lo < elevationFt - 0.1 && lo + spec.height > elevationFt + 0.1)) continue;
      cuts.push({
        ax: a[0] + ux * o.offset,
        ay: a[1] + uy * o.offset,
        ux,
        uy,
        len: spec.width,
        half: w.thickness / 2 + 0.5,
      });
    }
  }
  if (cuts.length === 0) return keep(rects);

  const r = rasterOf(rects, 1);
  if (!r) return keep(rects);
  const G = PAVING_GRID_FT;
  for (const c of cuts) {
    for (let j = 0; j < r.h; j++) {
      for (let i = 0; i < r.w; i++) {
        const k = j * r.w + i;
        if (!r.cell[k]) continue;
        const px = r.x0 + (i + 0.5) * G - c.ax;
        const py = r.y0 + (j + 0.5) * G - c.ay;
        const along = px * c.ux + py * c.uy;
        const across = -px * c.uy + py * c.ux;
        if (along >= 0 && along <= c.len && Math.abs(across) <= c.half) r.cell[k] = 0;
      }
    }
  }
  return rectsOf(r);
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

/**
 * Steepest rake a stair can actually have.
 *
 * A 7" rise on an 8" run is 0.875, about as steep as any code permits. Past
 * 1.5 the number is not a stair, it is a mis-match: `stairProfile` answers with
 * the nearest tread, so a short stub of rail at a SWITCHBACK samples treads
 * from both flights and comes back with the two heights that meet there.
 * Railing #3 is 0.8 ft long and its foot dropped 9.6 ft across it — a rake of
 * 11.5, which drew a near-vertical rail hanging in space.
 */
const MAX_STAIR_RAKE = 1.5;

/** How close a rail must be to a wall's centreline to be inside it. */
const RAIL_IN_WALL_FT = 0.4;

/** A wall's plan segment. */
function wallSegment(
  model: HouseModel,
  wall: Wall,
): { a: [number, number]; b: [number, number] } | null {
  const frame = model.frames.find((f) => f.id === wall.frame);
  if (!frame) return null;
  return { a: frameToPage(wall.start, frame), b: frameToPage(wall.end, frame) };
}

/** Distance from a point to a segment, in plan feet. */
function distToSegment(
  p: readonly [number, number],
  a: readonly [number, number],
  b: readonly [number, number],
): number {
  const vx = b[0] - a[0];
  const vy = b[1] - a[1];
  const l2 = vx * vx + vy * vy;
  const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / l2));
  return Math.hypot(p[0] - (a[0] + vx * t), p[1] - (a[1] + vy * t));
}

/** The height a wall is built to, above its own level's floor. */
function wallBuiltHeight(model: HouseModel, wall: Wall): number {
  if (wall.height !== null) return wall.height;
  return model.levels.find((l) => l.id === wall.level)?.defaultCeilingHeight ?? 0;
}

/**
 * Is this railing entirely inside a wall that is already taller than it?
 *
 * Then it is not a railing. `stairwellProfile` raises a stairwell wall by
 * `STAIRWELL_GUARD_FT` on purpose — the concrete is the barrier — so a 3 ft
 * metal guard drawn along the same line is a duplicate of it, buried in the
 * mass and z-fighting with its faces. Eleven of the forty were in that state,
 * which is most of what "floating railings" looked like: what showed was
 * whichever fragments won the depth test.
 *
 * Every sample has to be covered. A rail that starts inside a cheek wall and
 * runs out into the open is a real rail and keeps its whole length — eight of
 * them are partly covered like that, between 1 and 5 samples of 11.
 */
function buriedInWall(
  model: HouseModel,
  a: readonly [number, number],
  b: readonly [number, number],
  levelId: string,
  foot: number[],
  samples = 10,
): boolean {
  const level = model.levels.find((l) => l.id === levelId);
  if (!level) return false;
  const walls = model.walls.filter((w) => w.level === levelId || w.stairwell);
  /*
   * A stairwell wall from the other floor is the guard for anything along it.
   * S5 is measured from L2 and the concrete beside it from L1, and the ADU
   * well's walls stand on L1 and rake with its stair: a rail drawn along them
   * at L2 either duplicates that concrete or hangs over the flight — 7 ft up
   * at the foot of the ADU stair. The concrete is drawn; the rail is not.
   */

  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    const p: [number, number] = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    const lo = foot[0]! - level.elevation;
    const hi = foot[foot.length - 1]! - level.elevation;
    const railTop = lo + (hi - lo) * t + RAILING_HEIGHT_FT;

    let covered = false;
    for (const wall of walls) {
      const seg = wallSegment(model, wall);
      if (!seg) continue;
      if (distToSegment(p, seg.a, seg.b) > wall.thickness / 2 + RAIL_IN_WALL_FT) continue;
      if (wall.level !== levelId || wallBuiltHeight(model, wall) >= railTop - 0.1) {
        covered = true;
        break;
      }
    }
    if (!covered) return false;
  }
  return true;
}

/**
 * Does this rail's top cross the top edge of the wall it runs along?
 *
 * A raking guard on a FLAT wall has to cross it somewhere: buried at one end,
 * standing clear at the other, with the concrete's arris cutting through it
 * partway along. That is unavoidable geometry rather than a tuning problem, and
 * it is what a rail apparently emerging from a wall looks like.
 *
 * Rails #22 and #23 on the west stair are the case. They follow S3, so their
 * tops go 7.78 -> 10.65, while `W-L1-569x263-170-a` and `-b` beside them are
 * flat at 9 ft — `height: null`, `stairwell: false`, so nothing rakes them.
 * Either those walls should fall with the stair or the rails should go; Tommy
 * chose the rails.
 *
 * Deliberately narrow. It needs the rail to be substantially on ONE wall and to
 * pass from clearly below its top to clearly above, so a rail that merely
 * starts inside a cheek wall and runs out into the open — eight of them do —
 * keeps its whole length. Measured across all forty rails, this catches exactly
 * two.
 */
function crossesWallTop(
  model: HouseModel,
  a: readonly [number, number],
  b: readonly [number, number],
  levelId: string,
  foot: number[],
  samples = 10,
): boolean {
  const level = model.levels.find((l) => l.id === levelId);
  if (!level) return false;
  const walls = model.walls.filter((w) => w.level === levelId);

  const at = (t: number): [number, number] => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  const along = (w: Wall, p: readonly [number, number]): boolean => {
    const seg = wallSegment(model, w);
    return seg !== null && distToSegment(p, seg.a, seg.b) <= w.thickness / 2 + RAIL_IN_WALL_FT;
  };

  // The one wall carrying most of the run; a rail spanning two is not this.
  const tally = new Map<string, number>();
  for (let i = 0; i <= samples; i++) {
    for (const w of walls)
      if (along(w, at(i / samples))) tally.set(w.id, (tally.get(w.id) ?? 0) + 1);
  }
  let carrier: Wall | null = null;
  let most = 0;
  for (const [id, n] of tally) {
    if (n <= most) continue;
    most = n;
    carrier = walls.find((w) => w.id === id) ?? null;
  }
  if (carrier === null) return false;

  const wallTop = wallBuiltHeight(model, carrier);
  const lo = foot[0]! - level.elevation;
  const hi = foot[foot.length - 1]! - level.elevation;

  let below = 0;
  let above = 0;
  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    if (!along(carrier, at(t))) continue;
    const railTop = lo + (hi - lo) * t + RAILING_HEIGHT_FT;
    if (railTop < wallTop - 0.1) below++;
    else if (railTop > wallTop + 0.1) above++;
  }
  // Two samples each side, so a single grazing point is not a crossing.
  return below >= 2 && above >= 2;
}

/** A rail whose foot clears the treads by more than this is not on the stair. */
const MAX_TREAD_CLEARANCE_FT = 1;

/**
 * Does this rail hover above the stair it is supposed to sit on?
 *
 * `rakeProfile` straightens the tread-sampled profile into one line from end to
 * end, which is right — a handrail rakes, it does not zigzag tread by tread.
 * But where a rail spans a LANDING, or carries on past the end of its flight,
 * `stairProfile` holds the end value across and the straightened line then sits
 * ABOVE the treads in between. Railing #12 on the east stair is 10.9 ft long
 * and clears its treads by 1.16 ft the whole way: a guard rail with fourteen
 * inches of daylight under it.
 *
 * Not fixable by un-straightening, because that is deliberate. So it goes.
 *
 * The threshold has room in it: every other rail in the model sits within
 * 0.69 ft of its treads, so 1 ft catches exactly this one and no other. A rail
 * with no tread under it at all is a different case and is left alone here —
 * that is `buriedInWall` and `crossesWallTop`'s business.
 */
function hoversOverTreads(
  model: HouseModel,
  a: readonly [number, number],
  b: readonly [number, number],
  levelId: string,
  foot: number[],
  samples = 10,
): boolean {
  let worst = -Infinity;
  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    const p: [number, number] = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    const tread = nearestTread(model, p, 1.5, undefined, levelId);
    if (!tread) continue;
    const fy = foot[0]! + (foot[foot.length - 1]! - foot[0]!) * t;
    worst = Math.max(worst, fy - tread.topFt);
  }
  return worst > MAX_TREAD_CLEARANCE_FT;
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

/** A flight's tread depth: stated for a single tread, measured otherwise. */
export function goingOf(run: HouseModel["stairs"][number]): number {
  return run.goingFt ?? flightGoing(run.treads);
}

/**
 * Which way a flight climbs, in plan.
 *
 * Bottom tread to top tread where there are two. A single turning step has no
 * second tread, so it climbs across its own line, toward the flight after it —
 * or away from the one before, at the head of a stair.
 */
function travelOf(
  flight: HouseModel["stairs"][number],
  prev?: HouseModel["stairs"][number],
  next?: HouseModel["stairs"][number],
): [number, number] {
  const t = flight.treads;
  if (t.length >= 2) {
    const a = treadMid(t[0]!);
    const b = treadMid(t[t.length - 1]!);
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
  }
  const line = t[0]!;
  const l = Math.hypot(line[2] - line[0], line[3] - line[1]) || 1;
  const n: [number, number] = [-(line[3] - line[1]) / l, (line[2] - line[0]) / l];
  const m = treadMid(line);
  let toward: [number, number] = m;
  if (next) toward = treadMid(next.treads[0]!);
  else if (prev) {
    const p = treadMid(prev.treads[prev.treads.length - 1]!);
    toward = [2 * m[0] - p[0], 2 * m[1] - p[1]];
  }
  const s = (toward[0] - m[0]) * n[0] + (toward[1] - m[1]) * n[1];
  return s >= 0 ? n : [-n[0], -n[1]];
}

/** A tread line moved along the climb by `shiftFt`: the riser at that edge. */
/** Ray-cast point-in-polygon, plan feet. Any simple polygon, convex or not. */
function insidePolygon(
  p: readonly [number, number],
  poly: readonly (readonly [number, number])[],
): boolean {
  let inside = false;
  for (let a = 0, b = poly.length - 1; a < poly.length; b = a++) {
    const [xa, ya] = poly[a]!;
    const [xb, yb] = poly[b]!;
    if (ya > p[1] !== yb > p[1] && p[0] < ((xb - xa) * (p[1] - ya)) / (yb - ya) + xa)
      inside = !inside;
  }
  return inside;
}

function riserAt(
  line: readonly number[],
  travel: [number, number],
  shiftFt: number,
): [number, number][] {
  return [
    [line[0]! + travel[0] * shiftFt, line[1]! + travel[1] * shiftFt],
    [line[2]! + travel[0] * shiftFt, line[3]! + travel[1] * shiftFt],
  ];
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
/** A landing's footprint and the height of its top surface. */
export interface Landing {
  /** The level whose floor its flights are measured from. */
  level: string;
  /** Absolute elevation of the walking surface, feet. */
  topFt: number;
  /** Riser of the flight it serves, which sets its thickness. */
  riseFt: number;
  /** Plan quad, ordered so it does not cross itself. */
  quad: [number, number][];
  /** Under the floor above (a flight either side is), so no opening is cut. */
  covered: boolean;
}

/**
 * Where one flight turns into the next, in plan.
 *
 * Shared by the geometry and by the openings cut for it: a landing is part of
 * a stairwell, so a floor has to be open over it for the same reason it has to
 * be open over the treads. Deriving it twice would mean a floor whose hole
 * stops short of the turn.
 */
export function landingQuads(model: HouseModel): Landing[] {
  const byStair = new Map<string, HouseModel["stairs"]>();
  for (const run of model.stairs) {
    const key = `${run.level}:${run.stairId}`;
    byStair.set(key, [...(byStair.get(key) ?? []), run]);
  }

  const out: Landing[] = [];
  for (const [key, flights] of byStair) {
    const level = model.levels.find((l) => l.id === key.split(":")[0]);
    if (!level) continue;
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
      const covered = lower.coveredAbove || upper.coveredAbove;

      /*
       * A QUARTER TURN: the landing is the box between the riser that arrives
       * on it and the riser that leaves it, in the lower flight's own axes. The
       * quad below joins tread to tread, which for a turn through 90 degrees
       * gives a sliver of a triangle across one corner of the landing and
       * nothing over the rest.
       */
      const ta = travelOf(lower, sorted[i - 2], upper);
      const tb = travelOf(upper, lower, sorted[i + 1]);
      /*
       * A HALF TURN whose landing is a pad: the risers either side say nothing
       * about how deep it is (that is the room's), so the model carries it as a
       * landing pad and it is drawn and cut as one. Joining tread to tread here
       * as well left a sliver of slab a riser above the lower flight's last tread.
       */
      if (ta[0] * tb[0] + ta[1] * tb[1] < -0.5) {
        const r = riserAt(last, ta, goingOf(lower) / 2);
        const head: [number, number] = [(r[0]![0] + r[1]![0]) / 2, (r[0]![1] + r[1]![1]) / 2];
        const onPad = model.pads.some(
          (p) =>
            Math.abs(
              (model.levels.find((l) => l.id === p.level)?.elevation ?? NaN) +
                p.offsetFt -
                (level.elevation + upper.baseOffsetFt),
            ) < 0.01 && insidePolygon(head, p.outline),
        );
        if (onPad) continue;
      }
      /*
       * And STRAIGHT ON: one flight split where the floor above stops covering
       * it. The step between is the box between its two risers too; tread to
       * tread it reached half a tread back over the step below.
       */
      if (ta[0] * tb[0] + ta[1] * tb[1] > -0.5) {
        const pts = [
          ...riserAt(last, ta, goingOf(lower) / 2),
          ...riserAt(first, tb, -goingOf(upper) / 2),
        ];
        const us = pts.map((p) => p[0] * ta[0] + p[1] * ta[1]);
        const vs = pts.map((p) => -p[0] * ta[1] + p[1] * ta[0]);
        const [u0, u1, v0, v1] = [
          Math.min(...us),
          Math.max(...us),
          Math.min(...vs),
          Math.max(...vs),
        ];
        const at = (u: number, v: number): [number, number] => [
          u * ta[0] - v * ta[1],
          u * ta[1] + v * ta[0],
        ];
        out.push({
          level: level.id,
          topFt: level.elevation + upper.baseOffsetFt,
          riseFt: upper.riseFt,
          quad: [at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)],
          covered,
        });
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
      out.push({
        level: level.id,
        topFt: level.elevation + upper.baseOffsetFt,
        riseFt: upper.riseFt,
        quad: straight <= crossed ? [a1, a2, b1, b2] : [a1, a2, b2, b1],
        covered,
      });
    }
  }
  return out;
}

/** The landing slabs for one level, as geometry. */
function landings(model: HouseModel, levelId: string, off: PlanOffset): THREE.BufferGeometry[] {
  const level = model.levels.find((l) => l.id === levelId);
  if (!level) return [];
  const out: THREE.BufferGeometry[] = [];

  for (const landing of landingQuads(model)) {
    if (landing.level !== levelId) continue;
    const thickness = Math.max(LANDING_THICKNESS_FT, landing.riseFt);
    /*
     * Built in world XZ and laid flat.
     *
     * ExtrudeGeometry works in the shape's XY and pushes along +Z, so the
     * shape carries (worldX, -worldZ) and a quarter turn about X brings the
     * extrusion onto the vertical. Negating Z in the shape is what keeps the
     * turn from mirroring the landing.
     */
    const shape = new THREE.Shape();
    landing.quad.forEach((p, k) => {
      const [wx, wz] = planToWorldXZ(p, off);
      if (k === 0) shape.moveTo(wx, -wz);
      else shape.lineTo(wx, -wz);
    });
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false });
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, landing.topFt + off.y - thickness, 0);
    out.push(geo);
  }
  return out;
}

/**
 * A pad and a stem under every wall of the lowest level that stands on one.
 *
 * Restricted to that level on purpose. The site retaining walls have footings
 * too — A002 calls for them — but they follow a grade this model does not
 * have, so placing them at a depth below a floor they do not touch would be
 * inventing geometry rather than reading it.
 */
function footings(model: HouseModel, off: PlanOffset): THREE.BufferGeometry | null {
  const lowest = model.levels.reduce((a, b) => (a.elevation <= b.elevation ? a : b));
  const top = lowest.elevation + off.y - FOOTING_BELOW_FLOOR_FT;
  const parts: THREE.BufferGeometry[] = [];

  for (const wall of model.walls) {
    if (wall.level !== lowest.id) continue;
    if (wall.kind !== "foundation" && wall.kind !== "exterior-2x6") continue;
    const frame = model.frames.find((f) => f.id === wall.frame);
    if (!frame) continue;
    const a = frameToWorldXZ(wall.start, frame, off);
    const b = frameToWorldXZ(wall.end, frame, off);
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (length < 0.2) continue;

    const angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const mid: [number, number] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

    /*
     * Run the pad past each end by half its own width.
     *
     * Footings are poured continuous and turn the corners; stopping each one
     * at its wall's centreline would leave a 2'-6" square notch missing at
     * every corner of the building — the same notch the walls themselves
     * needed growing to close.
     */
    const pad = new THREE.BoxGeometry(
      length + FOOTING_WIDTH_FT,
      FOOTING_THICKNESS_FT,
      FOOTING_WIDTH_FT,
    );
    pad.rotateY(-angle);
    pad.translate(mid[0], top - FOOTING_THICKNESS_FT / 2, mid[1]);
    parts.push(pad);

    /*
     * And the stem, from the pad up to the UNDERSIDE of the slab.
     *
     * The walls themselves are built from their own floor UPWARD, so with the
     * pad added there was 1.8 ft of daylight between the underside of the slab
     * and the top of the footing, and the house stood on stilts. A foundation
     * wall carries on down to its footing; this is that piece. The wall's own
     * thickness, so it lines up with what sits on it, and grown at the ends by
     * half a pad for the same corner reason.
     *
     * Stopping at the slab's underside rather than at the floor is the whole
     * point of `SLAB_THICKNESS_FT` being shared. Run up to the floor, the
     * stem's top face landed in the same plane as the basement slab — and it
     * runs under every perimeter wall, which is exactly where the slab
     * reaches, so the two fought for the depth buffer across the whole edge of
     * the floor and it flickered as the camera moved. Face-to-face CONTACT is
     * safe, because backface culling draws only one of a coincident pair
     * facing opposite ways; two faces pointing the SAME way never are.
     */
    const stemHeight = FOOTING_BELOW_FLOOR_FT - SLAB_THICKNESS_FT;
    if (stemHeight > 0.05) {
      const stem = new THREE.BoxGeometry(length + wall.thickness, stemHeight, wall.thickness);
      stem.rotateY(-angle);
      stem.translate(mid[0], top + stemHeight / 2, mid[1]);
      parts.push(stem);
    }
  }
  return merge(parts);
}

export interface BuiltFeatures {
  decks: Record<string, THREE.BufferGeometry>;
  railings: Record<string, THREE.BufferGeometry>;
  stairs: Record<string, THREE.BufferGeometry>;
  roof: THREE.BufferGeometry | null;
  /** Concrete footings under the lowest level, and the level they belong to. */
  footings: THREE.BufferGeometry | null;
  footingLevel: string;
  /** Driveway paving, and the graded fill holding it up. */
  driveway: THREE.BufferGeometry | null;
  grade: THREE.BufferGeometry | null;
  /** Level the driveway sits on, for the visibility toggles. */
  drivewayLevel: string;
}

/** A railing as it is drawn: its plan ends and its foot, sampled from a to b. */
export interface DrawnRailing {
  a: readonly [number, number];
  b: readonly [number, number];
  /** Model elevation of the rail's foot along its run: two values on a floor, more on a stair. */
  foot: number[];
}

/**
 * The railings of one level that are actually drawn, and where their feet are.
 *
 * Shared with the walkthrough, which collides with exactly these: a rail the
 * scene leaves out (buried in a wall, or with no readable rake) must not be an
 * invisible fence, and one it draws must not be walked through.
 */
export function drawnRailings(model: HouseModel, levelId: string): DrawnRailing[] {
  const level = model.levels.find((l) => l.id === levelId);
  if (!level) return [];
  const elevation = level.elevation;
  const out: DrawnRailing[] = [];
  for (const r of model.railings) {
    if (r.level !== levelId) continue;
    /*
     * On a stair, the rail rakes with it; anywhere else it is flat.
     *
     * A tight reach on purpose: distance is measured to the tread LINE, which
     * spans the stair's width, so a rail at the edge of a tread is almost
     * touching it while a terrace rail a couple of feet outboard is not. At
     * 4 ft the deck rails beside the stair's head were being raked too.
     */
    const onStair = stairAlong(model, r.a, r.b, RAIL_ON_STAIR_FT, 0.6, levelId);
    const raw = onStair ? stairProfile(model, r.a, r.b, onStair, levelId) : null;
    // Straightened: a handrail rakes, it does not follow tread by tread.
    const tops = raw ? rakeProfile(raw) : null;
    /*
     * The rail follows the STAIR. Not the wall beside it.
     *
     * There was a version that put a rail standing on a stairwell wall onto
     * that wall's top, reasoning off A201/A202 where the concrete cheek wall
     * descends and a rail sits on it. That reads correctly on the sheet and
     * is wrong here, because `stairwellProfile` already adds
     * `STAIRWELL_GUARD_FT` to make the concrete itself the barrier — so
     * putting a 3 ft rail on top of that stacked two guards and left the
     * rail hanging 3 ft above the flight. Tommy, looking at it: "the
     * railings should follow the stairs NOT the walls".
     */
    /*
     * A rake no stair could have means the profile could not be read, and a
     * rail whose height is unknown is not drawn.
     *
     * Flattening it to the level's floor was the first answer and it was
     * wrong: it planted #3 and #16, two short stubs at switchbacks, on the L1
     * slab with their own stair 10.3 and 8.1 ft overhead — stray fence panels
     * standing in the middle of the paving. An omission is honest; a rail at
     * an arbitrary height is not.
     */
    const runFt = Math.hypot(r.b[0] - r.a[0], r.b[1] - r.a[1]);
    const readable =
      tops !== null &&
      runFt > 0.01 &&
      Math.abs(tops[tops.length - 1]! - tops[0]!) / runFt <= MAX_STAIR_RAKE;
    /*
     * A rail standing on a pad is flat at the pad. Rail #4 closes the gap
     * between the Rev C flights 3.6" onto the entrance landing, and raking it
     * to the nearest treads tilted it 1.2 ft across 11".
     */
    const pad = model.pads.find(
      (p) => p.level === levelId && insidePolygon(r.a, p.outline) && insidePolygon(r.b, p.outline),
    );
    if (!pad && onStair !== null && !readable) continue;

    // `rakedPanel` works in model elevations and adds off.y itself, so the
    // foot of a flat rail is the level's own elevation, not `floorY`.
    const foot = pad
      ? [elevation + pad.offsetFt, elevation + pad.offsetFt]
      : readable
        ? tops!
        : [elevation, elevation];

    // A rail wholly inside a taller wall is that wall's guard drawn twice.
    if (buriedInWall(model, r.a, r.b, levelId, foot)) continue;
    // And a raking rail on a flat wall must cut through its top edge.
    if (crossesWallTop(model, r.a, r.b, levelId, foot)) continue;
    // And a rail with daylight under it is not standing on the stair.
    if (hoversOverTreads(model, r.a, r.b, levelId, foot)) continue;

    out.push({ a: r.a, b: r.b, foot });
  }
  return out;
}

export function buildFeatures(model: HouseModel): BuiltFeatures {
  const off = planOffset(model);
  const decks: Record<string, THREE.BufferGeometry> = {};
  const railings: Record<string, THREE.BufferGeometry> = {};
  const stairs: Record<string, THREE.BufferGeometry> = {};

  for (const level of model.levels) {
    const floorY = level.elevation + off.y;

    // Seams closed, then the stairs cut out — in that order, or the close
    // would bridge the opening the stairs need straight back over.
    const deck = rectsGeometry(
      withoutStairs(closeSeams(level.deck), model, level.elevation),
      floorY,
      DECK_THICKNESS_FT,
      off,
    );
    /*
     * Landings between the floors, read as this level's deck but standing at
     * their own height — the one outside D101A sits 4.29 ft below L2.
     */
    const padParts = model.pads
      .filter((p) => p.level === level.id)
      .map((p) => {
        // Same construction as a landing slab: shape in (worldX, -worldZ),
        // extruded and laid flat, so the outline is not mirrored.
        const shape = new THREE.Shape();
        p.outline.forEach((pt, k) => {
          const [wx, wz] = planToWorldXZ(pt, off);
          if (k === 0) shape.moveTo(wx, -wz);
          else shape.lineTo(wx, -wz);
        });
        shape.closePath();
        const geo = new THREE.ExtrudeGeometry(shape, {
          depth: DECK_THICKNESS_FT,
          bevelEnabled: false,
        });
        geo.rotateX(-Math.PI / 2);
        geo.translate(0, floorY + p.offsetFt - DECK_THICKNESS_FT, 0);
        return geo;
      });
    const deckAll = merge([...(deck ? [deck] : []), ...padParts]);
    if (deckAll) decks[level.id] = deckAll;

    const railParts: THREE.BufferGeometry[] = [];
    for (const r of drawnRailings(model, level.id)) {
      for (const g of railingParts(r.a, r.b, r.foot, off)) railParts.push(g);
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
      const going = goingOf(run);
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
    for (const g of landings(model, level.id, off)) stepParts.push(g);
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
    /*
     * Seams closed, and the holes between the paving and the terrace decking
     * beside it given to the paving.
     *
     * Both surfaces sit at this level and the extraction traces them from
     * different layers, so where their rasterised edges failed to meet there
     * was a bite of embankment showing between two hard surfaces. The holes
     * are found in the UNION of the two and are enclosed by it, so filling
     * them cannot put paving anywhere paving should not be — and they are
     * added to the driveway rather than the deck because concrete is what runs
     * up to a house, and because the deck keeps its own outline that way.
     *
     * Closed before either mesh is built, so the paving and the fill holding
     * it up keep the same outline.
     */
    const sameLevelDeck = dLevel.deck;
    const paving = closeSeams([
      ...model.driveway.rects,
      ...enclosedHoles([...model.driveway.rects, ...sameLevelDeck]),
    ]);
    driveway = rectsGeometry(paving, topY, DECK_THICKNESS_FT, off);

    // The fill has to reach the pad, which is at the bottom of footing.
    const groundY = -PAD_BELOW_FLOOR_FT;
    const fill = topY - DECK_THICKNESS_FT - groundY;
    if (fill > 0.1) {
      grade = rectsGeometry(paving, topY - DECK_THICKNESS_FT, fill, off);
    }
  }

  const lowest = model.levels.reduce((a, b) => (a.elevation <= b.elevation ? a : b));

  return {
    decks,
    railings,
    stairs,
    footings: footings(model, off),
    footingLevel: lowest.id,
    roof,
    driveway,
    grade,
    drivewayLevel: model.driveway.level,
  };
}
