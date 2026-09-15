import { Canvas, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { OrbitControls, Stats } from "@react-three/drei";
import { useCallback, useEffect, useMemo, useRef, type RefObject } from "react";
import type { Vector3 } from "three";
import type { HouseModel } from "../model/schema";
import { planExtent } from "../geometry/coords";
import { House } from "./House";
import { Lighting } from "./Lighting";
import { materials } from "./Materials";
import { PAD_BELOW_FLOOR_FT } from "../geometry/buildFeatures";
import { presetById, presetPosition } from "./cameraPresets";
import { makeBackdrop } from "./backdrop";
import { BACKDROP_RADIUS, FAR, MAX_ORBIT, NEAR_PLANE_FT } from "./framing";
import { Probe } from "./Probe";
import { CameraBearing } from "./CameraBearing";
import { WalkMode } from "../modes/WalkMode";
import { Furniture3D } from "../furniture/Furniture3D";
import type { FurniturePiece } from "../state/scheme";

/**
 * How far a pointer may travel and still count as a click, in CSS pixels.
 *
 * Six is the usual browser drag threshold. Below it a deliberate click on
 * nothing still deselects; above it an orbit that ends over sky does not.
 */
const CLICK_SLOP_PX = 6;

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
  roofFinish?: string;
  /** Clicking a wall in the 3D view reports it here, for the finish palette. */
  onPickWall?: (wallId: string | null) => void;
  /** Bump to snap the camera back to the overview. */
  recentreNonce?: number;
  /**
   * A point to frame the orbit camera on, with a nonce so the same room can be
   * framed twice. Null leaves the camera alone.
   */
  focus?: RoomFocus | null;
  /**
   * Where to drop the player when a walk starts, in PLAN coordinates. Null
   * falls back to the level's most central room.
   */
  walkSpawn?: readonly [number, number] | null;
  furniture?: FurniturePiece[];
  selectedFurniture?: string | null;
  /** Null when a click landed on nothing, which clears the selection. */
  onSelectFurniture?: (id: string | null) => void;
  /**
   * The compass dial to turn as the camera orbits.
   *
   * The dial is an SVG overlay outside the Canvas; `CameraBearing` writes its
   * rotation from inside, so the bearing never becomes React state. See
   * `scene/CameraBearing.ts`.
   */
  compassDial?: RefObject<SVGGElement>;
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
/**
 * A request to frame the orbit camera on a point.
 *
 * The nonce is the instruction; the point is where. Two clicks on the same
 * room carry the same point and different nonces, and both must move the
 * camera — see `CameraRig`.
 */
export interface RoomFocus {
  at: [number, number, number];
  nonce: number;
}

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
  focus,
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
  focus: RoomFocus | null;
}) {
  const camera = useThree((s) => s.camera);
  const controls = useThree((s) => s.controls);

  useEffect(() => {
    const preset = presetById(view);
    const [x, y, z] = presetPosition(preset, extent);
    camera.position.set(x, y, z);
    aim(camera, controls, preset.target);
  }, [view, extent, camera, controls, recentreNonce]);

  /*
   * Framing one room, on its own effect and keyed on the NONCE.
   *
   * Separate from the preset effect because the two answer different
   * questions, and keyed on a nonce rather than the point so that asking for
   * the same room twice works — the second click has to move the camera back
   * after you have orbited away, which is the usual reason for clicking again.
   */
  useEffect(() => {
    if (!focus) return;
    const [x, y, z] = focus.at;
    camera.position.set(x + ROOM_VIEW_OFFSET[0], y + ROOM_VIEW_OFFSET[1], z + ROOM_VIEW_OFFSET[2]);
    aim(camera, controls, focus.at);
    // `focus.at` is deliberately not a dependency: the nonce is what says
    // "frame it now", and including the point would re-fire on an identity
    // change that carries no new instruction.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus?.nonce, camera, controls]);

  return null;
}

/**
 * Where the camera sits relative to a framed room, in feet.
 *
 * From the south-east and above, which is the sense of the `iso` overview, so
 * framing a room does not also spin the building round. Steeper than the
 * overview's 11 degrees — at 32 you look down INTO the room rather than at the
 * wall in front of it.
 */
const ROOM_VIEW_OFFSET: [number, number, number] = [20, 18, 20];

/** Point the camera at a target, through the controls when there are any. */
function aim(
  camera: THREE.Camera,
  controls: unknown,
  target: readonly [number, number, number],
): void {
  if (hasTarget(controls)) {
    controls.target.set(...target);
    controls.update();
  } else {
    camera.lookAt(...target);
  }
}

/**
 * The lot's own horizon, as a sky DOME.
 *
 * A mesh, after two failed attempts at using `scene.background`:
 *
 * 1. An equirectangular texture set as the background is not skyboxed at all.
 *    three only does that for a cube texture; everything else falls through to
 *    a flat screen-space quad with the whole 360° squashed across the viewport,
 *    and it fails silently — a stretched picture, no error.
 * 2. Rendering the panorama into a `WebGLCubeRenderTarget` first IS the
 *    supported path, and it still did not appear. Whatever the reason, none of
 *    that machinery — a render target, six face renders, mipmap completeness,
 *    colour-space copying — can be verified anywhere but a live browser, which
 *    is a bad property for something that keeps not working.
 *
 * A dome has none of it. `SphereGeometry`'s UVs ARE equirectangular, and the
 * conventions already agree: u = 0.5 is +X, which is east here, and u = 0.75 is
 * north. That is asserted in backdrop.test.ts, in node, without a renderer —
 * so "are the mountains in the right direction" is now a question with a
 * checkable answer rather than one only Tommy's screen can settle.
 *
 * `BackSide` to see it from within, `depthWrite: false` and `renderOrder: -1`
 * so it never occludes anything, and `raycast` disabled so it cannot swallow
 * the clicks that paint walls. Unlit on purpose — `MeshBasicMaterial` takes no
 * light, because the sun belongs to the building, not to the painting.
 */
function Backdrop({ extent }: { extent: number }) {
  const texture = useMemo(() => makeBackdrop(), []);
  useEffect(() => () => texture?.dispose(), [texture]);
  if (!texture) return null;

  return (
    <mesh name="backdrop" renderOrder={-1} raycast={() => null}>
      <sphereGeometry args={[extent * BACKDROP_RADIUS, 64, 32]} />
      {/*
        `toneMapped: false` — the painting arrives as painted.
        
        The ACES curve exists to roll off highlights on LIT surfaces, and it
        does that well. Applied to a backdrop it only greys a picture whose
        values were already chosen, which is what made the sky read as haze.
        Nothing else in the scene changes: the building is still tone-mapped.
      */}
      <meshBasicMaterial
        map={texture}
        side={THREE.BackSide}
        depthWrite={false}
        toneMapped={false}
      />
    </mesh>
  );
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
  roofFinish,
  onPickWall,
  recentreNonce = 0,
  focus = null,
  walkSpawn = null,
  furniture = [],
  selectedFurniture = null,
  onSelectFurniture,
  compassDial,
}: SceneProps) {
  const extent = useMemo(() => {
    const { width, depth } = planExtent(model);
    return Math.max(width, depth);
  }, [model]);

  /*
   * Was the pointer dragged, or clicked?
   *
   * r3f fires its click handlers on any pointer-up and does not distinguish
   * the two, so the end of an orbit acts as a click wherever the cursor
   * happens to land. Both halves of that were measured in the browser:
   * releasing over sky cleared the selected wall, and releasing over a
   * DIFFERENT wall silently selected that one instead — which is worse,
   * because the palette then paints somewhere you were not looking.
   *
   * A ref rather than state: nothing renders from it, and a re-render per
   * pointer move during an orbit is exactly what not to add.
   */
  const downAt = useRef<{ x: number; y: number } | null>(null);
  const dragged = useRef(false);

  /** True when the gesture now ending was a click and not a drag. */
  const wasClick = useCallback(() => !dragged.current, []);

  return (
    <Canvas
      shadows
      dpr={[1, 2]}
      onPointerDown={(e) => {
        downAt.current = { x: e.clientX, y: e.clientY };
        dragged.current = false;
      }}
      onPointerMove={(e) => {
        const from = downAt.current;
        if (from && Math.hypot(e.clientX - from.x, e.clientY - from.y) > CLICK_SLOP_PX) {
          dragged.current = true;
        }
      }}
      camera={{
        position: [extent * 0.9, extent * 0.55, extent * 0.9],
        fov: 45,
        near: NEAR_PLANE_FT,
        // Tied to the dome's radius and the orbit limit — see framing.ts. A
        // far plane short of the dome shows the clear colour through it.
        far: extent * FAR,
      }}
      // The viewer's browser owns the context; if it is lost we want the
      // default restore behaviour rather than a dead canvas.
      gl={{ antialias: true, powerPreference: "high-performance" }}
      /*
       * Clicking nothing deselects.
       *
       * There was no way out of a selection: picking a wall opened the finish
       * palette and kept the wall highlighted until you picked another one, so
       * the only way to stop looking at a selected wall was to close the panel.
       * `onPointerMissed` is r3f's own hook for a click that hit no object,
       * which is what makes this reliable — the backdrop sets
       * `raycast={() => null}` and the ground has no handler, so there is
       * nothing to hang an onClick on.
       *
       * Only for an actual CLICK, though. An orbit that happens to end with
       * the cursor over sky is not a request to deselect.
       *
       * Not while walking: in the walkthrough a click is what grabs the
       * pointer lock to look around.
       */
      onPointerMissed={() => {
        if (walkLevel !== null || !wasClick()) return;
        onPickWall?.(null);
        onSelectFurniture?.(null);
      }}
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
      <Backdrop extent={extent} />
      {walkLevel === null && (
        <CameraRig view={view} extent={extent} recentreNonce={recentreNonce} focus={focus} />
      )}
      <Lighting azimuth={sunAzimuth} elevation={sunElevation} extent={extent} />
      {compassDial && <CameraBearing dialRef={compassDial} />}

      <House
        model={model}
        visibleLevels={visibleLevels}
        showRoof={showRoof}
        onStats={onStats}
        finishOf={finishOf}
        roofFinish={roofFinish}
        onPickWall={onPickWall}
        wasClick={wasClick}
      />

      <Furniture3D
        model={model}
        pieces={furniture}
        visibleLevels={visibleLevels}
        selectedId={selectedFurniture}
        onSelect={onSelectFurniture}
      />

      {/*
        A simple pad, not terrain. The site sits on a slope; modelling it is
        out of scope, but a ground plane is needed to catch shadows.

        Set at the BOTTOM OF FOOTING, so the house stands on its footings with
        them visible rather than sitting on the grass. See PAD_BELOW_FLOOR_FT:
        A301's stated `T.O. FOOTING` plus the pad measured off the same
        section, and nothing invented — this model has no graded terrain to
        measure a reveal against.
      */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -PAD_BELOW_FLOOR_FT, 0]} receiveShadow>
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
          spawnAt={walkSpawn}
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
          maxDistance={extent * MAX_ORBIT}
          target={[0, 8, 0]}
        />
      )}

      {debug && <Stats />}
      {debug && <Probe />}
    </Canvas>
  );
}
