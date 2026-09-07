/**
 * Flat material zones, in a light Scandinavian range.
 *
 * Deliberately brighter than the A902 renderings. Those are photographic, and
 * copying their values gave a model that read as heavy and murky rather than
 * clean — a dark roof and a dark ground swallow the shadow detail that makes
 * the massing legible. Everything here is pulled up: near-white interiors, pale
 * oak floors, thermally-modified deck timber, light zinc rather than near-black
 * standing seam, and a pale ground so the building is the darkest thing on
 * screen only where it should be.
 *
 * No texture maps: the "clean modern" read comes from correct proportion and
 * good light, not from bitmaps. Keeping these as module-level singletons means
 * every merged geometry group shares one material, which is what keeps the
 * draw-call budget (<= 25) reachable.
 */
import * as THREE from "three";

export const materials = {
  /** Panel siding / stucco — the light field of the elevations. */
  exterior: new THREE.MeshStandardMaterial({
    color: "#e4e1da",
    roughness: 0.82,
    metalness: 0,
  }),
  /** Painted gypsum. Slightly warmer and lighter than the outside. */
  interior: new THREE.MeshStandardMaterial({
    color: "#f6f4f0",
    roughness: 0.94,
    metalness: 0,
  }),
  /** Concrete foundation and the walk-out level's below-grade walls. */
  foundation: new THREE.MeshStandardMaterial({
    color: "#c2beb6",
    roughness: 0.96,
    metalness: 0,
  }),
  /** Stone veneer accents — the chimney and entry masses on A902. */
  stone: new THREE.MeshStandardMaterial({
    color: "#b3ada4",
    roughness: 0.9,
    metalness: 0,
  }),
  /** Standing-seam metal roof. */
  roof: new THREE.MeshStandardMaterial({
    color: "#8f979b",
    roughness: 0.5,
    metalness: 0.4,
  }),
  /**
   * Floor finishes, straight from the A501 room finish schedule. Three appear:
   * WOOD LAMINATE across most of the house, TILE in the bathrooms, and SEALED
   * CONCRETE in the garage, utility and storage.
   */
  floor: new THREE.MeshStandardMaterial({
    color: "#d8c3a2",
    roughness: 0.65,
    metalness: 0,
  }),
  floorTile: new THREE.MeshStandardMaterial({
    color: "#e6e3dc",
    roughness: 0.3,
    metalness: 0,
  }),
  floorConcrete: new THREE.MeshStandardMaterial({
    color: "#c8c7c2",
    roughness: 0.88,
    metalness: 0,
  }),
  /** Composite plank decking (A101 note FL-07), and the stair treads. */
  deck: new THREE.MeshStandardMaterial({
    color: "#c6b49b",
    roughness: 0.8,
    metalness: 0,
  }),
  /** Cable guardrail with a wood cap — reads as dark metal at this scale. */
  railing: new THREE.MeshStandardMaterial({
    color: "#6f7679",
    roughness: 0.45,
    metalness: 0.4,
  }),
  /**
   * Glazing. Transparent with a slight tint and a low roughness so it catches
   * the sun; `side: DoubleSide` because a pane is one quad and is seen from
   * inside during the walkthrough as well as outside.
   */
  glass: new THREE.MeshStandardMaterial({
    color: "#cfdde6",
    roughness: 0.06,
    metalness: 0.08,
    transparent: true,
    opacity: 0.26,
    side: THREE.DoubleSide,
  }),
  /** Dark window and door frames, matching the A902 renders. */
  frame: new THREE.MeshStandardMaterial({
    color: "#4a4f54",
    roughness: 0.5,
    metalness: 0.2,
  }),
  /** Broom-finished concrete driveway. */
  paving: new THREE.MeshStandardMaterial({
    color: "#cdcac3",
    roughness: 0.92,
    metalness: 0,
  }),
  /**
   * The graded fill under the driveway.
   *
   * The site drops about 11 ft from the garage side to the walk-out side, and
   * the model has a flat ground pad at the LOWER level. So paving placed at the
   * garage floor would hang in the air. This is the embankment holding it up —
   * which is really there: it is why A002 calls for 36-42" retaining walls
   * around the garage.
   */
  grade: new THREE.MeshStandardMaterial({
    color: "#b0aa9c",
    roughness: 1,
    metalness: 0,
  }),
  ground: new THREE.MeshStandardMaterial({
    color: "#c3c8bb",
    roughness: 1,
    metalness: 0,
  }),
} as const;

export function disposeMaterials(): void {
  for (const m of Object.values(materials)) m.dispose();
}
