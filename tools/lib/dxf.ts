/**
 * Minimal DXF reader for the entities this project needs.
 *
 * The plan set also exists as AutoCAD 2018 (AC1032) DWG, converted to DXF with
 * LibreDWG's `dwg2dxf`. That source is far better than the PDF:
 *
 *   - Coordinates are real-world model space. $INSUNITS = 1, so one unit is one
 *     INCH. No scale calibration, no measuring a garage to check.
 *   - Geometry is classified by AIA layer: A-WALL, I-WALL, A-DOOR, A-GLAZ,
 *     S-STRS, S-FNDN. Walls are selected, not inferred from lineweight.
 *   - Doors and windows are blocks placed by INSERT, so they carry position,
 *     rotation, and their size in the block name.
 *
 * DXF is a flat stream of (group code, value) line pairs. Code 0 starts a new
 * entity; everything after belongs to it until the next 0. The one real trap is
 * that code 10/20 means "start point" on a LINE but repeats per vertex on an
 * LWPOLYLINE — reading only the first pair silently discards the polygon.
 */
import { readFileSync } from "node:fs";

export type Pt = [number, number];

export interface DxfEntity {
  type: string;
  layer: string;
  /** LINE endpoints. */
  a?: Pt;
  b?: Pt;
  /** LWPOLYLINE / POLYLINE vertices. */
  vertices?: Pt[];
  closed?: boolean;
  /** INSERT: block name, insertion point, rotation in degrees, scales. */
  name?: string;
  at?: Pt;
  rotation?: number;
  scale?: Pt;
  /** ARC centre/radius/angles, degrees. */
  centre?: Pt;
  radius?: number;
  startAngle?: number;
  endAngle?: number;
  /** TEXT / MTEXT contents. */
  text?: string;
  /**
   * DIMENSION. The architect's own dimensioning, and much better than reading
   * the drawn text: code 42 carries the measured value directly, and codes
   * 13/23 and 14/24 carry the two points it spans, so a dimension can be placed
   * in the model rather than merely quoted.
   *
   * `measurement` is in DRAWING UNITS (inches), like every other coordinate
   * here. `override` is code 1 — when non-empty the drawing shows that string
   * instead of the measured value, which is how "V.I.F." and "EQ" get onto a
   * sheet, so it must win over the number.
   */
  measurement?: number;
  /** Extension-line origins: the two points actually being measured. */
  dimA?: Pt;
  dimB?: Pt;
  /** Where the dimension text is drawn. */
  textAt?: Pt;
  override?: string;
  /**
   * True when this entity is part of a BLOCK DEFINITION rather than placed in
   * model space. Block geometry is authored around the origin and only an
   * INSERT says where it actually goes, so including it puts stray fragments
   * hundreds of feet from the building.
   */
  inBlock?: boolean;
}

interface Pair {
  code: number;
  value: string;
}

function* pairs(raw: string): Generator<Pair> {
  const lines = raw.split(/\r?\n/);
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = Number(lines[i]!.trim());
    if (Number.isNaN(code)) continue;
    yield { code, value: lines[i + 1]!.trim() };
  }
}

/**
 * Read every entity in the file, including those inside BLOCK definitions.
 * Block geometry matters: a door's shape lives in its block, and only the
 * INSERT that references it knows where the door actually is.
 */
export function readDxf(path: string): DxfEntity[] {
  const raw = readFileSync(path, "latin1");
  const out: DxfEntity[] = [];

  let cur: DxfEntity | null = null;
  // LWPOLYLINE vertices arrive as interleaved 10/20 codes.
  let pendingX: number | null = null;
  // Depth inside BLOCK ... ENDBLK. Definitions live around the origin.
  let blockDepth = 0;

  const finish = (): void => {
    if (!cur) return;
    if (pendingX !== null) pendingX = null;
    out.push(cur);
    cur = null;
  };

  for (const { code, value } of pairs(raw)) {
    if (code === 0) {
      finish();
      if (value === "BLOCK") blockDepth++;
      else if (value === "ENDBLK") blockDepth = Math.max(0, blockDepth - 1);
      cur = { type: value, layer: "0" };
      if (blockDepth > 0) cur.inBlock = true;
      continue;
    }
    if (!cur) continue;

    switch (code) {
      case 8:
        cur.layer = value;
        break;
      case 2:
        // On an INSERT this is the block name. On BLOCK it is the definition
        // name; harmless either way.
        if (cur.name === undefined) cur.name = value;
        break;
      case 10:
        if (cur.type === "LWPOLYLINE" || cur.type === "POLYLINE") {
          pendingX = Number(value);
        } else if (cur.type === "INSERT") {
          cur.at = [Number(value), cur.at?.[1] ?? 0];
        } else if (cur.type === "ARC" || cur.type === "CIRCLE") {
          cur.centre = [Number(value), cur.centre?.[1] ?? 0];
        } else {
          cur.a = [Number(value), cur.a?.[1] ?? 0];
        }
        break;
      case 20:
        if ((cur.type === "LWPOLYLINE" || cur.type === "POLYLINE") && pendingX !== null) {
          (cur.vertices ??= []).push([pendingX, Number(value)]);
          pendingX = null;
        } else if (cur.type === "INSERT") {
          cur.at = [cur.at?.[0] ?? 0, Number(value)];
        } else if (cur.type === "ARC" || cur.type === "CIRCLE") {
          cur.centre = [cur.centre?.[0] ?? 0, Number(value)];
        } else {
          cur.a = [cur.a?.[0] ?? 0, Number(value)];
        }
        break;
      case 11:
        if (cur.type === "DIMENSION") cur.textAt = [Number(value), cur.textAt?.[1] ?? 0];
        else cur.b = [Number(value), cur.b?.[1] ?? 0];
        break;
      case 21:
        if (cur.type === "DIMENSION") cur.textAt = [cur.textAt?.[0] ?? 0, Number(value)];
        else cur.b = [cur.b?.[0] ?? 0, Number(value)];
        break;
      case 13:
        if (cur.type === "DIMENSION") cur.dimA = [Number(value), cur.dimA?.[1] ?? 0];
        break;
      case 23:
        if (cur.type === "DIMENSION") cur.dimA = [cur.dimA?.[0] ?? 0, Number(value)];
        break;
      case 14:
        if (cur.type === "DIMENSION") cur.dimB = [Number(value), cur.dimB?.[1] ?? 0];
        break;
      case 24:
        if (cur.type === "DIMENSION") cur.dimB = [cur.dimB?.[0] ?? 0, Number(value)];
        break;
      case 40:
        if (cur.type === "ARC" || cur.type === "CIRCLE") cur.radius = Number(value);
        break;
      case 41:
        if (cur.type === "INSERT") cur.scale = [Number(value), cur.scale?.[1] ?? 1];
        break;
      case 42:
        if (cur.type === "INSERT") cur.scale = [cur.scale?.[0] ?? 1, Number(value)];
        else if (cur.type === "DIMENSION") cur.measurement = Number(value);
        break;
      case 50:
        if (cur.type === "INSERT") cur.rotation = Number(value);
        else if (cur.type === "ARC") cur.startAngle = Number(value);
        break;
      case 51:
        if (cur.type === "ARC") cur.endAngle = Number(value);
        break;
      case 70:
        if (cur.type === "LWPOLYLINE") cur.closed = (Number(value) & 1) === 1;
        break;
      case 1:
        if (cur.type === "TEXT" || cur.type === "MTEXT") cur.text = value;
        else if (cur.type === "DIMENSION") cur.override = value;
        break;
    }
  }
  finish();

  return out;
}

/** Inches to feet. $INSUNITS = 1 on these files, so one unit is one inch. */
export const INCHES_TO_FEET = 1 / 12;
export const toFeet = (u: number): number => u * INCHES_TO_FEET;

export interface Seg {
  a: Pt;
  b: Pt;
  layer: string;
}

/**
 * Straight segments from the given layers, in FEET.
 *
 * LWPOLYLINEs are exploded into their edges so downstream code has one shape to
 * reason about. ARCs are dropped: on wall layers they are door swings and
 * rounded corner details, neither of which is a wall face.
 *
 * Block-definition geometry is INCLUDED. Some of it is real: Revit exports
 * in-place elements (the guardrails) as blocks authored at world coordinates.
 * The door and window symbol blocks are authored at the origin instead, and are
 * excluded downstream by `clipToExtent` rather than by a blanket block filter,
 * which would take the railings with them.
 */
export function segmentsOnLayers(entities: DxfEntity[], layers: Set<string>): Seg[] {
  const out: Seg[] = [];
  for (const e of entities) {
    if (!layers.has(e.layer)) continue;

    if (e.type === "LINE" && e.a && e.b) {
      out.push({
        a: [toFeet(e.a[0]), toFeet(e.a[1])],
        b: [toFeet(e.b[0]), toFeet(e.b[1])],
        layer: e.layer,
      });
    } else if ((e.type === "LWPOLYLINE" || e.type === "POLYLINE") && e.vertices) {
      const v = e.vertices;
      const n = e.closed ? v.length : v.length - 1;
      for (let i = 0; i < n; i++) {
        const p = v[i]!;
        const q = v[(i + 1) % v.length]!;
        out.push({
          a: [toFeet(p[0]), toFeet(p[1])],
          b: [toFeet(q[0]), toFeet(q[1])],
          layer: e.layer,
        });
      }
    }
  }
  return out;
}

export interface Extent {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export function extentOf(segs: Seg[], marginFt = 0): Extent | null {
  if (segs.length === 0) return null;
  const xs = segs.flatMap((s) => [s.a[0], s.b[0]]);
  const ys = segs.flatMap((s) => [s.a[1], s.b[1]]);
  return {
    x0: Math.min(...xs) - marginFt,
    y0: Math.min(...ys) - marginFt,
    x1: Math.max(...xs) + marginFt,
    y1: Math.max(...ys) + marginFt,
  };
}

/**
 * Drop segments outside the building's neighbourhood.
 *
 * Door and window SYMBOL blocks are authored around the origin — roughly 550 ft
 * from this building — and only their INSERT knows where they belong. Rasterised
 * as floor they appeared as two slabs floating in the distance. Clipping to the
 * wall extent removes them without discarding block geometry that is genuinely
 * at world coordinates, such as the guardrails.
 */
export function clipToExtent(segs: Seg[], ext: Extent): Seg[] {
  return segs.filter((s) => {
    const mx = (s.a[0] + s.b[0]) / 2;
    const my = (s.a[1] + s.b[1]) / 2;
    return mx >= ext.x0 && mx <= ext.x1 && my >= ext.y0 && my <= ext.y1;
  });
}

export const segLen = (s: Seg): number => Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]);

/** Bearing folded to [0,180) — a segment has no direction. */
export const segBear = (s: Seg): number =>
  ((((Math.atan2(s.b[1] - s.a[1], s.b[0] - s.a[0]) * 180) / Math.PI) % 180) + 180) % 180;
