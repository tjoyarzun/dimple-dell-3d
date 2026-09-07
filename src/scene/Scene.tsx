import { Canvas, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { OrbitControls, Stats } from "@react-three/drei";
import { useEffect, useMemo } from "react";
import type { Vector3 } from "three";
import type { HouseModel } from "../model/schema";
import { planExtent } from "../geometry/coords";
import { House } from "./House";
import { Lighting } from "./Lighting";
import { materials } from "./Materials";
import { presetById, presetPosition } from "./cameraPresets";
import { makeBackdrop } from "./backdrop";
import { WalkMode } from "../modes/WalkMode";
import { Furniture3D } from "../furniture/Furniture3D";
import type { FurniturePiece } from "../state/scheme";

export interface SceneProps {
  model: HouseModel;
  visibleLevels: string[];
  sunAzimuth: number;
  sunElevation: number;
  reducedMotion: boolean;
  debug: boolean;
  /** Id of the active camera preset. */
  view: string;
  showRoof: boolean;
  /** Walk on this level, or null for orbit mode. */
  walkLevel: string | null;
  onExitWalk: () => void;
  onWalkLevelChange: (levelId: string) => void;
  onRoomChange: (room: string | null) => void;
  onStats?: (s: { wallCount: number; meshCount: number }) => void;
  /** Wall id -> finish id. */
  finishOf?: Readonly<Record<string, string>>;
  /** Clicking a wall in the 3D view reports it here, for the finish palette. */
  onPickWall?: (wallId: string | null) => void;
  /** Bump to snap the camera back to the overview. */
  recentreNonce?: number;
  furniture?: FurniturePiece[];
  selectedFurniture?: string | null;
  onSelectFurniture?: (id: string) => void;
}

/**
 * Moves the camera when the preset changes. With reduced motion requested the
 * jump is instant, which is the point — an eased fly-through is exactly the
 * motion some viewers need to avoid.
 */
/** Just the part of OrbitControls this needs — avoids a dependency on three-stdlib. */
interface TargetControls {
  target: Vector3;
  update: () => void;
}

/**
 * PointerLockControls has no `target`, so calling `controls.target.set(...)`
 * on it throws and takes the whole canvas down. On leaving walk mode the
 * default controls can still be the pointer-lock instance for a frame, which
 * is exactly when CameraRig re-runs — that crash was the "Esc kills the page"
 * bug. Check the shape rather than trusting whatever is currently default.
 */
function hasTarget(c: unknown): c is TargetControls {
  return (
    typeof c === "object" &&
    c !== null &&
    "target" in c &&
    typeof (c as TargetControls).update === "function"
  );
}

function CameraRig({
  view,
  extent,
  recentreNonce,
}: {
  view: string;
  extent: number;
  /**
   * Bumped to re-run this effect without changing the view.
   *
   * Recentre has to work when you are already ON the default view — which is
   * the usual case, since you orbit away from it rather than switching presets.
   * A nonce says that explicitly; nudging the view id to something unmatched
   * would only work by falling through `presetById`'s default.
   */
  recentreNonce: number;
}) {
  const camera = useThree((s) => s.camera);
  const controls = useThree((s) => s.controls);

  useEffect(() => {
    const preset = presetById(view);
    const [x, y, z] = presetPosition(preset, extent);
    camera.position.set(x, y, z);
    if (hasTarget(controls)) {
      controls.target.set(...preset.target);
      controls.update();
    } else {
      camera.lookAt(...preset.target);
    }
  }, [view, extent, camera, controls, recentreNonce]);

  return null;
}

/** Cube face size for the backdrop. The panorama is 2048 wide, so 1024 holds it. */
const BACKDROP_CUBE_PX = 1024;

/**
 * The lot's own horizon, behind everything.
 *
 * Set as `scene.background` rather than as a mesh, so it is infinitely far
 * away, needs no geometry, and cannot be walked into.
 *
 * ## The panorama has to become a CUBE first
 *
 * three's background only skyboxes a cube texture — `isCubeTexture` or
 * `CubeUVReflectionMapping`. Anything else, equirectangular included, falls
 * through to `background.isTexture` and is drawn as a flat screen-space quad
 * with the whole 360° squashed across the viewport. It does not sample by
 * direction, so it does not stay put as the camera orbits. Setting
 * `mapping = EquirectangularReflectionMapping` and expecting a skybox is simply
 * wrong, and it fails QUIETLY: you get a stretched image rather than an error.
 *
 * So the panorama is rendered into a cube once, at mount. That is what makes
 * the Wasatch sit east of the house and stay there — see backdrop.ts for why
 * east is the middle of the source image.
 *
 * NOT set as `scene.environment`: that would light the model from the painting,
 * and the lighting here is a controllable sun the viewer drives with a slider.
 */
function Backdrop() {
  const scene = useThree((s) => s.scene);
  const gl = useThree((s) => s.gl);

  useEffect(() => {
    const panorama = makeBackdrop();
    if (!panorama) return;

    const cube = new THREE.WebGLCubeRenderTarget(BACKDROP_CUBE_PX);
    cube.fromEquirectangularTexture(gl, panorama);
    // The source is needed only for that one render.
    panorama.dispose();

    const previous = scene.background;
    scene.background = cube.texture;
    return () => {
      scene.background = previous;
      cube.dispose();
    };
  }, [scene, gl]);

  return null;
}

export function Scene({
  model,
  visibleLevels,
  sunAzimuth,
  sunElevation,
  reducedMotion,
  debug,
  view,
  showRoof,
  walkLevel,
  onExitWalk,
  onWalkLevelChange,
  onRoomChange,
  onStats,
  finishOf,
  onPickWall,
  recentreNonce = 0,
  furniture = [],
  selectedFurniture = null,
  onSelectFurniture,
}: SceneProps) {
  const extent = useMemo(() => {
    const { width, depth } = planExtent(model);
    return Math.max(width, depth);
  }, [model]);

  return (
    <Canvas
      shadows
      dpr={[1, 2]}
      camera={{
        position: [extent * 0.9, extent * 0.55, extent * 0.9],
        fov: 45,
        near: 0.5,
        far: extent * 12,
      }}
      // The viewer's browser owns the context; if it is lost we want the
      // default restore behaviour rather than a dead canvas.
      gl={{ antialias: true, powerPreference: "high-performance" }}
      /*
       * Soft shadows. The default PCF filter leaves a hard, aliased edge that
       * reads as jagged against the building's long diagonal walls; the soft
       * variant costs a little fill rate and removes the staircase.
       */
      onCreated={({ gl }) => {
        gl.shadowMap.type = THREE.PCFSoftShadowMap;
        /*
         * ACES filmic tone mapping with a little exposure.
         *
         * Without tone mapping, pale surfaces under a bright sun clip to flat
         * white and lose their edges — exactly the wrong failure for a model
         * whose whole palette is now light. ACES rolls the highlights off
         * instead, so a white render wall still shows its corner.
         */
        gl.toneMapping = THREE.ACESFilmicToneMapping;
        gl.toneMappingExposure = 1.15;
      }}
    >
      <Backdrop />
      {walkLevel === null && <CameraRig view={view} extent={extent} recentreNonce={recentreNonce} />}
      <Lighting azimuth={sunAzimuth} elevation={sunElevation} extent={extent} />

      <House
        model={model}
        visibleLevels={visibleLevels}
        showRoof={showRoof}
        onStats={onStats}
        finishOf={finishOf}
        onPickWall={onPickWall}
      />

      <Furniture3D
        model={model}
        pieces={furniture}
        visibleLevels={visibleLevels}
        selectedId={selectedFurniture}
        onSelect={onSelectFurniture}
      />

      {/* A simple pad, not terrain. The site sits on a slope; modelling it is
          out of scope, but a ground plane is needed to catch shadows. */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.05, 0]} receiveShadow>
        <planeGeometry args={[extent * 4, extent * 4]} />
        <primitive object={materials.ground} attach="material" />
      </mesh>

      {walkLevel !== null && (
        <WalkMode
          model={model}
          levelId={walkLevel}
          onExit={onExitWalk}
          onRoomChange={onRoomChange}
          onLevelChange={onWalkLevelChange}
        />
      )}

      {walkLevel === null && (
      <OrbitControls
        makeDefault
        enableDamping={!reducedMotion}
        dampingFactor={0.08}
        // Don't let the camera go under the ground plane.
        maxPolarAngle={Math.PI / 2 - 0.02}
        minDistance={8}
        maxDistance={extent * 5}
        target={[0, 8, 0]}
      />
      )}

      {debug && <Stats />}
    </Canvas>
  );
}
