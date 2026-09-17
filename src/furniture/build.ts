/**
 * A furniture piece's parts, merged into one geometry with baked colours.
 *
 * One mesh per piece, exactly as before. That is the constraint the whole
 * design answers to: a material per part would have been the obvious way to
 * give a sofa paler cushions and darker legs, and thirty placed pieces would
 * then have cost more draw calls than the entire rest of the house. Vertex
 * colours carry the shading instead, so the mesh count is unchanged and the
 * selection click keeps working on the piece as a whole.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { partsFor, type Part, type Footprint } from "./shapes";

/** Segments round a cylinder. Twelve reads as round at furniture scale. */
const ROUND_SEGMENTS = 12;

/** Segments round an ellipsoid, both ways. Fourteen by eight is ~220 triangles. */
const BLOB_SEGMENTS = 14;
const BLOB_RINGS = 8;

/**
 * Mix a colour toward black or white.
 *
 * Operating on the THREE.Color means it happens in the renderer's working
 * space, which is what vertex colours are read in — mixing the sRGB hex text
 * instead would come out too dark in the mid tones.
 */
function shaded(base: THREE.Color, amount: number): THREE.Color {
  const out = base.clone();
  if (amount === 0) return out;
  const target = amount > 0 ? 1 : 0;
  const k = Math.min(1, Math.abs(amount));
  out.r += (target - out.r) * k;
  out.g += (target - out.g) * k;
  out.b += (target - out.b) * k;
  return out;
}

/** One part as geometry, scaled into the piece's real dimensions. */
function partGeometry(
  part: Part,
  width: number,
  height: number,
  depth: number,
): THREE.BufferGeometry {
  const w = Math.max(part.size[0] * width, 0.01);
  const h = Math.max(part.size[1] * height, 0.01);
  const d = Math.max(part.size[2] * depth, 0.01);

  let geo: THREE.BufferGeometry;
  if (part.round === "blob") {
    // A unit sphere scaled per axis, so a squashed blob stays squashed.
    geo = new THREE.SphereGeometry(0.5, BLOB_SEGMENTS, BLOB_RINGS);
    geo.scale(w, h, d);
  } else if (part.round === "y") {
    // Radius from the footprint, so an oval part stays oval after scaling.
    geo = new THREE.CylinderGeometry(0.5, 0.5, 1, ROUND_SEGMENTS);
    geo.scale(w, h, d);
  } else if (part.round === "x") {
    geo = new THREE.CylinderGeometry(0.5, 0.5, 1, ROUND_SEGMENTS);
    geo.rotateZ(Math.PI / 2);
    geo.scale(w, h, d);
  } else if (part.round === "z") {
    geo = new THREE.CylinderGeometry(0.5, 0.5, 1, ROUND_SEGMENTS);
    geo.rotateX(Math.PI / 2);
    geo.scale(w, h, d);
  } else {
    geo = new THREE.BoxGeometry(w, h, d);
  }

  geo.translate(part.at[0] * width, part.at[1] * height, part.at[2] * depth);
  return geo;
}

/**
 * A piece as one geometry, centred on its footprint with its base at y = 0.
 *
 * The caller positions it at the floor rather than at half its height, which
 * is the difference from a plain box: a piece's parts are placed relative to
 * the FLOOR, so a headboard is at the top whatever the piece's height.
 */
export function pieceGeometry(
  kind: string,
  size: Footprint,
  heightFt: number,
  colour: string,
): THREE.BufferGeometry | null {
  const parts = partsFor(kind, size, heightFt);
  const base = new THREE.Color(colour);
  const built: THREE.BufferGeometry[] = [];

  for (const part of parts) {
    const geo = partGeometry(part, size[0], heightFt, size[1]);
    // An explicit color wins over a shade of the piece's own, which is what
    // lets one mesh carry two materials — a stone worktop on a wood cabinet.
    const tone = part.color ? new THREE.Color(part.color) : shaded(base, part.shade ?? 0);
    const count = geo.getAttribute("position").count;
    const colours = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      colours[i * 3] = tone.r;
      colours[i * 3 + 1] = tone.g;
      colours[i * 3 + 2] = tone.b;
    }
    geo.setAttribute("color", new THREE.BufferAttribute(colours, 3));
    built.push(geo);
  }
  if (built.length === 0) return null;

  /*
   * Normalise index-ness before merging.
   *
   * `mergeGeometries` returns null — a console error and nothing else — when
   * some inputs are indexed and some are not, and Box and Cylinder disagree.
   * The railings lost a whole level to this once; see `merge` in
   * buildFeatures.ts.
   */
  const mixed = built.some((g) => g.index !== null) && built.some((g) => g.index === null);
  const ready = mixed ? built.map((g) => (g.index ? g.toNonIndexed() : g)) : built;
  const merged = mergeGeometries(ready, false);
  for (const g of built) g.dispose();
  if (mixed) for (const g of ready) g.dispose();
  return merged ?? null;
}
