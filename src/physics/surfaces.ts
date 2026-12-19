/**
 * What the walker is standing on.
 *
 * Walking used to ride invisible ramps, one per flight (`stairConnections`),
 * and fall back to "the floor of whichever level you were last handed to"
 * anywhere off them. Every way that went wrong came from the second half:
 * stepping off a ramp put you on a floor that is not there, so on the Rev C
 * stair you floated at the main floor's height through the basement hall, and
 * walking onto the landing beside the ramp dropped you 6.7 ft to the basement.
 *
 * So the walker stands on what is drawn: each step block (its tread at its own
 * height), each landing quad, each pad, and each level's floor where the floor
 * exists. Two rules move them between surfaces, the same two a body follows:
 * step up at most a riser, and anything lower than that you fall to.
 */
import type { HouseModel } from "../model/schema";
import { frameToPage, worldToPlan, type PlanOffset } from "../geometry/coords";
import {
  DECK_THICKNESS_FT,
  SLAB_THICKNESS_FT,
  closeSeams,
  goingOf,
  landingQuads,
  withoutStairs,
} from "../geometry/buildFeatures";

/** Highest step a walker takes without noticing: a little over any riser here (7.5" max). */
export const MAX_STEP_FT = 0.75;
/** How far a raised threshold reaches past each face of its wall, to meet the floor or pad beyond. */
const THRESHOLD_REACH_FT = 0.5;
/** Head height. A surface whose solid reaches below this is in the way, not overhead. */
export const BODY_HEIGHT_FT = 6;

export interface Surface {
  kind: "floor" | "stair" | "pad";
  /** World Y of the walking surface. */
  y: number;
  /** Depth of the solid under the surface, feet. */
  thickness: number;
}

type Rect = readonly [number, number, number, number];

interface Patch extends Surface {
  /** Plan polygon. */
  pts: readonly (readonly [number, number])[];
  /** Under the floor above, so it cuts no hole in it. */
  covered: boolean;
}

interface FloorLayer {
  y: number;
  /** The lowest floor is the ground as well, so it is everywhere. */
  everywhere: boolean;
  /** Slab and deck as traced, and as drawn with the stairs cut out. */
  solid: Rect[];
  cut: Rect[];
}

export interface Surfaces {
  off: PlanOffset;
  patches: Patch[];
  floors: FloorLayer[];
}

const inRects = (rects: readonly Rect[], x: number, y: number): boolean =>
  rects.some((r) => x >= r[0] && x <= r[0] + r[2] && y >= r[1] && y <= r[1] + r[3]);

function inPolygon(pts: readonly (readonly [number, number])[], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i]!;
    const [xj, yj] = pts[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function buildSurfaces(model: HouseModel, off: PlanOffset): Surfaces {
  const elevation = (id: string): number => model.levels.find((l) => l.id === id)?.elevation ?? 0;
  const patches: Patch[] = [];

  // Each step as the block the scene draws: centred on its tread line, one
  // going deep, its top at the tread.
  for (const run of model.stairs) {
    const half = goingOf(run) / 2;
    run.treads.forEach(([ax, ay, bx, by], i) => {
      const len = Math.hypot(bx - ax, by - ay);
      if (len < 1e-6) return;
      const nx = (-(by - ay) / len) * half;
      const ny = ((bx - ax) / len) * half;
      patches.push({
        kind: "stair",
        y: elevation(run.level) + run.baseOffsetFt + (i + 1) * run.riseFt + off.y,
        thickness: run.riseFt,
        covered: run.coveredAbove === true,
        pts: [
          [ax + nx, ay + ny],
          [bx + nx, by + ny],
          [bx - nx, by - ny],
          [ax - nx, ay - ny],
        ],
      });
    });
  }
  for (const l of landingQuads(model)) {
    patches.push({
      kind: "stair",
      y: l.topFt + off.y,
      thickness: l.riseFt,
      covered: l.covered,
      pts: l.quad,
    });
  }
  for (const p of model.pads) {
    patches.push({
      kind: "pad",
      y: elevation(p.level) + p.offsetFt + off.y,
      thickness: DECK_THICKNESS_FT,
      covered: false,
      pts: p.outline,
    });
  }

  /*
   * The threshold of a door off its floor, through the wall and a little
   * either side. Without it the wall's thickness under D101A is a gap between
   * the landing and the pad outside, with the basement 6.7 ft below it.
   */
  for (const wall of model.walls) {
    const frame = model.frames.find((f) => f.id === wall.frame);
    if (!frame) continue;
    const a = frameToPage(wall.start, frame);
    const b = frameToPage(wall.end, frame);
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 1e-6) continue;
    const ux = (b[0] - a[0]) / len;
    const uy = (b[1] - a[1]) / len;
    const reach = wall.thickness / 2 + THRESHOLD_REACH_FT;
    for (const o of wall.openings) {
      const spec = model.openings[o.ref];
      if (!spec || spec.kind !== "door") continue;
      const sill = o.sill ?? spec.sill ?? 0;
      if (Math.abs(sill) <= 0.1) continue;
      const p0 = [a[0] + ux * o.offset, a[1] + uy * o.offset];
      const p1 = [a[0] + ux * (o.offset + spec.width), a[1] + uy * (o.offset + spec.width)];
      patches.push({
        kind: "pad",
        y: elevation(wall.level) + sill + off.y,
        thickness: DECK_THICKNESS_FT,
        covered: false,
        pts: [
          [p0[0]! - uy * reach, p0[1]! + ux * reach],
          [p1[0]! - uy * reach, p1[1]! + ux * reach],
          [p1[0]! + uy * reach, p1[1]! - ux * reach],
          [p0[0]! + uy * reach, p0[1]! - ux * reach],
        ],
      });
    }
  }

  const lowest = Math.min(...model.levels.map((l) => l.elevation));
  const floors = model.levels.map((level) => {
    const deck = closeSeams(level.deck);
    return {
      y: level.elevation + off.y,
      everywhere: level.elevation === lowest,
      solid: [...level.slab, ...deck],
      cut: [
        ...withoutStairs(level.slab, model, level.elevation),
        ...withoutStairs(deck, model, level.elevation),
      ],
    };
  });

  return { off, patches, floors };
}

/** Every surface at a world point, in no order. */
export function surfacesAt(s: Surfaces, x: number, z: number): Surface[] {
  const [px, py] = worldToPlan(x, z, s.off);
  const out: Surface[] = [];
  const here = s.patches.filter((p) => inPolygon(p.pts, px, py));
  for (const p of here) out.push({ kind: p.kind, y: p.y, thickness: p.thickness });
  for (const f of s.floors) {
    if (!f.everywhere) {
      /*
       * An upper floor is missing where the scene cuts it for a stair, and
       * wherever an open stair or pad lies below it. Outside its slab and deck
       * it is otherwise assumed, as before: the site has no terrain to say
       * what the ground does there.
       */
      if (inRects(f.solid, px, py) && !inRects(f.cut, px, py)) continue;
      if (here.some((p) => !p.covered && p.y < f.y - 0.05)) continue;
    }
    out.push({ kind: "floor", y: f.y, thickness: SLAB_THICKNESS_FT });
  }
  return out;
}

/**
 * Where a walker whose feet are at `foot` ends up standing at (x, z), or null
 * when something there is in the way.
 *
 * In the way means a surface too high to step onto whose solid still reaches
 * below head height: the side of a flight, a pad's edge seen from below. The
 * highest surface within a step is the one stood on, so a lower one is fallen
 * to.
 *
 * Stood on under the whole footprint, not one point: a point drops through
 * the 5" between the ADU stair's top tread and the deck it meets, and a foot
 * does not.
 */
export function standAt(s: Surfaces, x: number, z: number, foot: number): Surface | null {
  for (const c of surfacesAt(s, x, z)) {
    if (c.y > foot + MAX_STEP_FT && c.y - c.thickness < foot + BODY_HEIGHT_FT) return null;
  }
  let best: Surface | null = null;
  for (const [dx, dz] of FOOTPRINT) {
    for (const c of surfacesAt(s, x + dx, z + dz)) {
      if (c.y <= foot + MAX_STEP_FT && (best === null || c.y > best.y)) best = c;
    }
  }
  return best;
}

/** Where under a walker it can be standing: its centre and four points around it. */
const FOOT_RADIUS_FT = 0.35;
const FOOTPRINT: readonly (readonly [number, number])[] = [
  [0, 0],
  [FOOT_RADIUS_FT, 0],
  [-FOOT_RADIUS_FT, 0],
  [0, FOOT_RADIUS_FT],
  [0, -FOOT_RADIUS_FT],
];

/** The level whose storey the feet are in: the highest floor at or below them, within a step. */
export function levelOfFoot(model: HouseModel, off: PlanOffset, foot: number): string {
  const levels = [...model.levels].sort((a, b) => a.elevation - b.elevation);
  const under = levels.filter((l) => l.elevation + off.y <= foot + MAX_STEP_FT);
  return (under[under.length - 1] ?? levels[0]!).id;
}
