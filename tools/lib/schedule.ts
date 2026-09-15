/**
 * Exterior wall + material schedule, from the model and one saved scheme.
 *
 * This is the data behind the contractor PDF. Everything is measured from
 * `house.model.json` — the same source the viewer renders — rather than
 * retyped, so the schedule and the 3D view cannot disagree.
 *
 * Two measurements here are easy to get wrong and are done properly:
 *
 *   - **Area under a raked top.** A wall whose head follows the roof or a stair
 *     is not a rectangle. `wallTop` gives the profile and the area is
 *     integrated under it.
 *   - **What counts as exterior.** Not `kind` — six outer walls on this house
 *     are drawn `interior-2x4`. A wall is exterior when it has a face on the
 *     weather, which `wallFaces(...).outer` tests positively.
 */
import type { HouseModel, Wall } from "../../src/model/schema.ts";
import { effectiveSill } from "../../src/model/schema.ts";
import { wallFaces, wallJoints, wallTop } from "../../src/geometry/buildWalls.ts";
import { frameToPage, planOffset } from "../../src/geometry/coords.ts";
import { FINISH_BY_ID } from "../../src/scene/textures.ts";

/** Corner returns below this are construction, not a pricing item. */
const MIN_PRICEABLE_FT = 0.3;

/** Elevations in the order the schedule walks them: round the building. */
export const ELEVATION_ORDER = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"] as const;
export type Elevation = (typeof ELEVATION_ORDER)[number];

export interface ScheduleWall {
  /** Contractor-facing tag, `W-01` upward, ordered by elevation. */
  tag: string;
  /** Model wall id, for tracing a row back to the geometry. */
  id: string;
  level: string;
  facing: Elevation;
  lengthFt: number;
  /** Head height above this wall's floor. Equal when the top is flat. */
  minH: number;
  maxH: number;
  grossSf: number;
  openSf: number;
  netSf: number;
  finish: string | null;
  finishLabel: string | null;
  swatch: string | null;
  family: string | null;
  /** Opening type ids cut into this wall, for the deduction audit. */
  openings: string[];
  /** Plan-coordinate centreline, for the plan keys. */
  a: [number, number];
  b: [number, number];
  /** Plan-space outward normal, for placing a tag clear of the wall. */
  n: [number, number];
}

export interface Schedule {
  scheme: string;
  sourceFile: string;
  roofFinish: string | null;
  roofLabel: string | null;
  roofSwatch: string | null;
  walls: ScheduleWall[];
  /** Every wall centreline, including interior, as orientation linework. */
  context: { level: string; a: [number, number]; b: [number, number] }[];
}

/** Wire form of a saved scheme: `fi` is finish id -> wall ids. */
export interface SchemeWire {
  /** Inverted finish map. A finish id is written once, not per wall. */
  fi?: Record<string, string[]>;
  /** Legacy wall -> finish map. Still read; no longer written. */
  f?: Record<string, string>;
  /** Roof finish id. Absent means the model's own default. */
  rf?: string;
}

const r1 = (n: number): number => Math.round(n * 10) / 10;
const r3 = (n: number): number => Math.round(n * 1000) / 1000;

/** 0 = north, 90 = east. World -Z is north, +X is east. */
function compass(x: number, z: number): Elevation {
  const deg = ((Math.atan2(x, -z) * 180) / Math.PI + 360) % 360;
  return ELEVATION_ORDER[Math.round(deg / 45) % 8]!;
}

export function buildSchedule(
  model: HouseModel,
  wire: SchemeWire,
  meta: { schemeName: string; sourceFile: string },
): Schedule {
  const off = planOffset(model);
  const joints = wallJoints(model, off);
  const faces = wallFaces(model, off);
  const frames = new Map(model.frames.map((f) => [f.id, f]));

  /** wall id -> finish id, from whichever wire form the file carries. */
  const finishOf = new Map<string, string>();
  for (const [finish, walls] of Object.entries(wire.fi ?? {})) {
    for (const w of walls) finishOf.set(w, finish);
  }
  for (const [wallId, finish] of Object.entries(wire.f ?? {})) {
    if (!finishOf.has(wallId)) finishOf.set(wallId, finish);
  }

  type Row = Omit<ScheduleWall, "tag">;
  const rows: Row[] = [];

  for (const wall of model.walls) {
    const face = faces.get(wall.id);
    if (!face?.outer) continue; // exterior means a face on the weather
    const frame = frames.get(wall.frame);
    if (!frame) continue;

    const a = frameToPage(wall.start, frame) as [number, number];
    const b = frameToPage(wall.end, frame) as [number, number];
    const lengthFt = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (lengthFt < MIN_PRICEABLE_FT) continue;

    const { profile, height } = wallTop(model, wall, joints.get(wall.id), true);
    const { grossSf, minH, maxH } = areaUnderTop(profile, height, lengthFt);
    const { openSf, openings } = deductOpenings(model, wall, height);

    rows.push({
      id: wall.id,
      level: wall.level,
      facing: compass(face.outer.x, face.outer.z),
      lengthFt,
      minH,
      maxH,
      grossSf,
      openSf,
      netSf: Math.max(0, grossSf - openSf),
      finish: finishOf.get(wall.id) ?? null,
      finishLabel: null,
      swatch: null,
      family: null,
      openings,
      a,
      b,
      // World X is plan X; world Z is negated plan Y.
      n: [face.outer.x, -face.outer.z],
    });
  }

  /*
   * Tags walk one elevation at a time.
   *
   * Numbering round the building means W-01 upward follows a face rather than
   * jumping about, so a contractor reading the schedule on site moves along a
   * wall instead of back and forth across the plan.
   */
  rows.sort((p, q) => {
    const byFace = ELEVATION_ORDER.indexOf(p.facing) - ELEVATION_ORDER.indexOf(q.facing);
    if (byFace !== 0) return byFace;
    if (p.level !== q.level) return p.level.localeCompare(q.level);
    return p.a[0] - q.a[0] || p.a[1] - q.a[1];
  });

  const walls: ScheduleWall[] = rows.map((r, i) => {
    const f = r.finish ? FINISH_BY_ID.get(r.finish) : undefined;
    return {
      ...r,
      tag: `W-${String(i + 1).padStart(2, "0")}`,
      lengthFt: r1(r.lengthFt),
      minH: r1(r.minH),
      maxH: r1(r.maxH),
      /*
       * Net is subtracted AFTER rounding, not rounded after subtracting.
       *
       * The schedule is priced off, and someone will check that gross minus
       * openings equals net. Rounding the three independently let that
       * arithmetic fail by 0.1 sf on W-46 — small, but the kind of thing that
       * makes a reader distrust every other number on the page.
       */
      grossSf: r1(r.grossSf),
      openSf: r1(r.openSf),
      netSf: Math.max(0, r1(r1(r.grossSf) - r1(r.openSf))),
      finishLabel: r.finish ? (f?.label ?? r.finish) : null,
      swatch: r.finish ? (f?.swatch ?? null) : null,
      family: r.finish ? (f?.family ?? null) : null,
      a: [r1(r.a[0]), r1(r.a[1])],
      b: [r1(r.b[0]), r1(r.b[1])],
      n: [r3(r.n[0]), r3(r.n[1])],
    };
  });

  const roofFinish = wire.rf ?? null;
  const roof = roofFinish ? FINISH_BY_ID.get(roofFinish) : undefined;

  return {
    scheme: meta.schemeName,
    sourceFile: meta.sourceFile,
    roofFinish,
    roofLabel: roofFinish ? (roof?.label ?? roofFinish) : null,
    roofSwatch: roofFinish ? (roof?.swatch ?? null) : null,
    walls,
    context: model.walls.flatMap((w) => {
      const frame = frames.get(w.frame);
      if (!frame) return [];
      const a = frameToPage(w.start, frame);
      const b = frameToPage(w.end, frame);
      return [
        {
          level: w.level,
          a: [r1(a[0]), r1(a[1])] as [number, number],
          b: [r1(b[0]), r1(b[1])] as [number, number],
        },
      ];
    }),
  };
}

/** Area under the wall's top edge, integrated when the head is raked. */
export function areaUnderTop(
  profile: [number, number][] | null,
  height: number,
  lengthFt: number,
): { grossSf: number; minH: number; maxH: number } {
  if (!profile || profile.length < 2) {
    return { grossSf: lengthFt * height, minH: height, maxH: height };
  }
  let acc = 0;
  let minH = Infinity;
  let maxH = -Infinity;
  for (let i = 1; i < profile.length; i++) {
    const [t0, h0] = profile[i - 1]!;
    const [t1, h1] = profile[i]!;
    acc += ((h0 + h1) / 2) * (t1 - t0) * lengthFt;
    minH = Math.min(minH, h0, h1);
    maxH = Math.max(maxH, h0, h1);
  }
  return { grossSf: acc, minH, maxH };
}

/**
 * Openings deducted at the size actually punched.
 *
 * `wallShape` clamps a hole to its wall, so a cross-level door like D101A is
 * deducted for the part in THIS wall and not its full leaf. Deducting the
 * nominal size would take 2.71 ft of D101A off a wall that never had it.
 */
function deductOpenings(
  model: HouseModel,
  wall: Wall,
  height: number,
): { openSf: number; openings: string[] } {
  let openSf = 0;
  const openings: string[] = [];
  for (const o of wall.openings) {
    const spec = model.openings[o.ref];
    if (!spec) continue;
    const sill = effectiveSill(spec, o);
    if (sill === null) continue; // no position known: punches nothing
    const y0 = Math.max(0.02, sill);
    const y1 = Math.min(sill + spec.height, height - 0.02);
    if (y1 - y0 < 0.05) continue;
    openSf += spec.width * (y1 - y0);
    openings.push(o.ref);
  }
  return { openSf, openings };
}
