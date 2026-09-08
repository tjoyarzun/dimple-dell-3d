/**
 * A window handle onto the live scene, for `?debug` only.
 *
 * Why this is worth its keep: the backdrop was invisible for three rounds
 * because the only way to ask the running app a question was to ask Tommy to
 * look at it. A unit test can check the numbers that go IN; it cannot tell you
 * that another mesh is painting over the result, or that the default camera is
 * framed past the thing you just added. This makes the scene inspectable from
 * outside the browser, which is how the <Sky> collision was finally found.
 *
 * Gated on `?debug`, so nothing is attached in a normal session.
 */
import { useThree } from "@react-three/fiber";
import { useEffect } from "react";
import * as THREE from "three";

/** What the probe publishes. Named so `window.__dd` has a shape, not `any`. */
export interface SceneProbe {
  scene: THREE.Scene;
  camera: THREE.Camera;
  gl: THREE.WebGLRenderer;
  /** Point the camera at a spot, in world feet. Bypasses the presets. */
  look: (from: [number, number, number], at: [number, number, number]) => void;
  /** One line per mesh: name, triangles, material, visibility. */
  inventory: () => string[];
  /**
   * What is under a point on screen, in CSS pixels from the canvas's top left.
   *
   * The answer to "which of these surfaces am I actually looking at", which
   * from a screenshot alone is guesswork — and guessing wrong about it cost
   * most of an afternoon on a diagonal that turned out to belong to a
   * different wall from the one being blamed.
   */
  pick: (
    x: number,
    y: number,
  ) => { name: string; material: string; point: number[]; distance: number }[];
}

declare global {
  interface Window {
    __dd?: SceneProbe;
  }
}

export function Probe() {
  const { scene, camera, gl, controls } = useThree();

  useEffect(() => {
    const probe: SceneProbe = {
      scene,
      camera,
      gl,
      look: (from, at) => {
        camera.position.set(...from);
        const c = controls as unknown as { target?: THREE.Vector3; update?: () => void } | null;
        if (c?.target && typeof c.update === "function") {
          c.target.set(...at);
          c.update();
        } else {
          camera.lookAt(...at);
        }
      },
      inventory: () => {
        const rows: string[] = [];
        scene.traverse((o) => {
          if (!(o instanceof THREE.Mesh)) return;
          const g = o.geometry as THREE.BufferGeometry;
          const tris = g.index ? g.index.count / 3 : (g.attributes.position?.count ?? 0) / 3;
          const mat = Array.isArray(o.material) ? o.material[0] : o.material;
          rows.push(
            `${o.name || "(unnamed)"} tris=${tris} mat=${mat?.type ?? "?"} ` +
              `visible=${o.visible} renderOrder=${o.renderOrder}`,
          );
        });
        return rows;
      },
      pick: (x, y) => {
        const rect = gl.domElement.getBoundingClientRect();
        const ndc = new THREE.Vector2(
          ((x - rect.left) / rect.width) * 2 - 1,
          -((y - rect.top) / rect.height) * 2 + 1,
        );
        const ray = new THREE.Raycaster();
        ray.setFromCamera(ndc, camera);
        return ray
          .intersectObjects(scene.children, true)
          .slice(0, 6)
          .map((h) => {
            const mat = (h.object as THREE.Mesh).material;
            const one = Array.isArray(mat) ? mat[0] : mat;
            // The colour identifies the material, which is what tells paving
            // from decking from ground when all three are shades of tan.
            const colour =
              one && "color" in one ? `#${(one.color as THREE.Color).getHexString()}` : "?";
            return {
              name: h.object.name || `(unnamed ${h.object.type})`,
              material: `${one?.type ?? "?"} ${colour}`,
              point: h.point.toArray().map((v) => Math.round(v * 100) / 100),
              distance: Math.round(h.distance * 100) / 100,
            };
          });
      },
    };
    window.__dd = probe;
    return () => {
      delete window.__dd;
    };
  }, [scene, camera, gl, controls]);

  return null;
}
