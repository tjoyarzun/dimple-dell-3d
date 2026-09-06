/**
 * Flat material zones matching the architect's A902 renderings.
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
    color: "#cfcbc4",
    roughness: 0.85,
    metalness: 0,
  }),
  /** Painted gypsum. Slightly warmer and lighter than the outside. */
  interior: new THREE.MeshStandardMaterial({
    color: "#e8e4dd",
    roughness: 0.95,
    metalness: 0,
  }),
  /** Concrete foundation and the walk-out level's below-grade walls. */
  foundation: new THREE.MeshStandardMaterial({
    color: "#9a958d",
    roughness: 1,
    metalness: 0,
  }),
  /** Stone veneer accents — the chimney and entry masses on A902. */
  stone: new THREE.MeshStandardMaterial({
    color: "#7d7873",
    roughness: 0.9,
    metalness: 0,
  }),
  /** Standing-seam metal roof. */
  roof: new THREE.MeshStandardMaterial({
    color: "#3a3d40",
    roughness: 0.55,
    metalness: 0.35,
  }),
  /**
   * Floor finishes, straight from the A501 room finish schedule. Three appear:
   * WOOD LAMINATE across most of the house, TILE in the bathrooms, and SEALED
   * CONCRETE in the garage, utility and storage.
   */
  floor: new THREE.MeshStandardMaterial({
    color: "#b08d63",
    roughness: 0.7,
    metalness: 0,
  }),
  floorTile: new THREE.MeshStandardMaterial({
    color: "#cfcac2",
    roughness: 0.35,
    metalness: 0,
  }),
  floorConcrete: new THREE.MeshStandardMaterial({
    color: "#9d9d99",
    roughness: 0.9,
    metalness: 0,
  }),
  /** Composite plank decking (A101 note FL-07), and the stair treads. */
  deck: new THREE.MeshStandardMaterial({
    color: "#8a7a67",
    roughness: 0.85,
    metalness: 0,
  }),
  /** Cable guardrail with a wood cap — reads as dark metal at this scale. */
  railing: new THREE.MeshStandardMaterial({
    color: "#3d4043",
    roughness: 0.5,
    metalness: 0.4,
  }),
  /**
   * Glazing. Transparent with a slight tint and a low roughness so it catches
   * the sun; `side: DoubleSide` because a pane is one quad and is seen from
   * inside during the walkthrough as well as outside.
   */
  glass: new THREE.MeshStandardMaterial({
    color: "#9fb6c4",
    roughness: 0.08,
    metalness: 0.1,
    transparent: true,
    opacity: 0.32,
    side: THREE.DoubleSide,
  }),
  /** Dark window and door frames, matching the A902 renders. */
  frame: new THREE.MeshStandardMaterial({
    color: "#2f3236",
    roughness: 0.55,
    metalness: 0.2,
  }),
  /** Broom-finished concrete driveway. */
  paving: new THREE.MeshStandardMaterial({
    color: "#a8a49d",
    roughness: 0.95,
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
    color: "#7d7669",
    roughness: 1,
    metalness: 0,
  }),
  ground: new THREE.MeshStandardMaterial({
    color: "#8c9184",
    roughness: 1,
    metalness: 0,
  }),
} as const;

export function disposeMaterials(): void {
  for (const m of Object.values(materials)) m.dispose();
}
