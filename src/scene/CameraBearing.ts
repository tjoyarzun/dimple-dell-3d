/**
 * Turns the compass dial as the camera orbits, without a React render.
 *
 * Lives inside the Canvas so it can read the camera every frame, and writes
 * the rotation straight onto an SVG group that lives OUTSIDE the Canvas
 * through a shared ref. Reporting the bearing up as state would re-render the
 * whole viewer once per frame of a drag, which is the last thing a 60 fps
 * scene needs — and the dial is the only thing that wants the number.
 *
 * Only writes when the bearing has actually moved, so a still camera costs one
 * comparison a frame and no DOM work at all.
 */
import { useFrame } from "@react-three/fiber";
import { useRef, type RefObject } from "react";
import * as THREE from "three";

/** Below this, a turn is not visible on a 42 px dial. */
const MIN_STEP_DEG = 0.25;

/**
 * The compass bearing the camera is looking along, in plan degrees.
 *
 * World is `+X` east and `-Z` north (`geometry/coords.ts`), so a forward
 * vector `f` bears `atan2(f.x, -f.z)`: looking north gives `atan2(0, 1) = 0`,
 * looking east gives `atan2(1, 0) = 90`.
 */
export function bearingOf(f: { x: number; z: number }): number {
  return ((((Math.atan2(f.x, -f.z) * 180) / Math.PI) % 360) + 360) % 360;
}

/** Shortest angle between two bearings, 0..180. Wraps at 360. */
export function bearingGap(a: number, b: number): number {
  const d = Math.abs(((a - b) % 360) + 360) % 360;
  return d > 180 ? 360 - d : d;
}

export function CameraBearing({ dialRef }: { dialRef: RefObject<SVGGElement> }) {
  const last = useRef<number | null>(null);
  // One vector, reused: getWorldDirection needs a real Vector3 to write into,
  // and allocating one per frame is exactly the kind of churn to avoid here.
  const forward = useRef(new THREE.Vector3());

  useFrame(({ camera }) => {
    const g = dialRef.current;
    if (!g) return;
    const bearing = bearingOf(camera.getWorldDirection(forward.current));
    // Angular, not arithmetic: orbiting past north takes the bearing from
    // 359.9 to 0.1, and a plain subtraction reads that as a 360 degree jump.
    if (last.current !== null && bearingGap(bearing, last.current) < MIN_STEP_DEG) return;
    last.current = bearing;
    // Negative: the ground stays put while the card turns under the viewer.
    g.setAttribute("transform", `rotate(${(-bearing).toFixed(2)})`);
  });

  return null;
}
