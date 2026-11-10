import { Canvas, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { OrbitControls, Stats } from "@react-three/drei";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  type MutableRefObject,
  type RefObject,
} from "react";
import type { Vector3 } from "three";
import type { HouseModel } from "../model/schema";
import {
  planExtent,
  planOffset,
  planToWorldXZ,
  worldToPlan,
  type PlanOffset,
} from "../geometry/coords";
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
   * The floor whose furniture is being edited, or null. The camera then looks
   * straight down at that floor, orbiting is off, and a left drag pans.
   */
  editLevel?: string | null;
  snapAngles?: number[];
  showClearance?: boolean;
  onMoveFurniture?: (id: string, at: [number, number]) => void;
  onResizeFurniture?: (id: string, next: { at: [number, number]; size: [number, number] }) => void;
  onRotateFurniture?: (id: string, deg: number) => void;
  onFurnitureGestureEnd?: () => void;
  /**
   * Filled in with a function that returns the plan point the camera is
   * looking at — where a newly added piece should land.
   */
  viewCentre?: MutableRefObject<(() => [number, number] | null) | null>;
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
  edit,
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
  edit: EditFrame | null;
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

  /*
   * Editing furniture: straight down over the floor, and back to wherever you
   * were when you are done. The camera is remembered on the way in, not
   * recomputed on the way out, so Done returns to your own view rather than
   * the overview.
   */
  const beforeEdit = useRef<{
    pos: THREE.Vector3;
    target: [number, number, number];
    fov: number;
  } | null>(null);
  useEffect(() => {
    const persp = camera as THREE.PerspectiveCamera;
    if (edit) {
      if (!beforeEdit.current) {
        const target: [number, number, number] = hasTarget(controls)
          ? [controls.target.x, controls.target.y, controls.target.z]
          : [0, 8, 0];
        beforeEdit.current = { pos: camera.position.clone(), target, fov: persp.fov };
      }
      persp.fov = EDIT_FOV_DEG;
      persp.updateProjectionMatrix();
      const [x, y, z] = edit.at;
      // A hair south of overhead, so north stays at the top of the screen;
      // exactly overhead leaves lookAt with no "up" to work from.
      const height = (edit.span * 1.05) / (2 * Math.tan((EDIT_FOV_DEG * Math.PI) / 360));
      camera.position.set(x, y + height, z + 0.001);
      aim(camera, controls, edit.at);
    } else if (beforeEdit.current) {
      persp.fov = beforeEdit.current.fov;
      persp.updateProjectionMatrix();
      camera.position.copy(beforeEdit.current.pos);
      aim(camera, controls, beforeEdit.current.target);
      beforeEdit.current = null;
    }
    // Keyed on the floor: `edit` is rebuilt every render, the floor is the instruction.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [edit?.level, camera, controls]);

  return null;
}

/** Where the edit camera looks from, for one floor. */
interface EditFrame {
  level: string;
  /** World point at the middle of the floor. */
  at: [number, number, number];
  /** The slab's longer side, feet. */
  span: number;
}

/**
 * Field of view while editing, degrees. Narrow, from far up: a straight-down
 * view at the usual 45 still leans every tall wall out across the floor, which
 * hides the very gap you are judging. At 15 the view is close to a true plan.
 */
const EDIT_FOV_DEG = 15;

/** Frame a floor's slab from overhead. */
function editFrame(model: HouseModel, level: string, off: PlanOffset): EditFrame | null {
  const l = model.levels.find((v) => v.id === level);
  if (!l || l.slab.length === 0) return null;
  const xs = l.slab.flatMap((r) => [r[0], r[0] + r[2]]);
  const ys = l.slab.flatMap((r) => [r[1], r[1] + r[3]]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const [x, z] = planToWorldXZ([(x0 + x1) / 2, (y0 + y1) / 2], off);
  return {
    level,
    at: [x, l.elevation + off.y, z],
    span: Math.max(x1 - x0, y1 - y0),
  };
}

/** Hands the app a way to ask where the camera is looking, in plan feet. */
function ViewCentre({
  getter,
  off,
}: {
  getter: MutableRefObject<(() => [number, number] | null) | null>;
  off: PlanOffset;
}) {
  const controls = useThree((s) => s.controls);
  useEffect(() => {
    getter.current = () =>
      hasTarget(controls) ? worldToPlan(controls.target.x, controls.target.z, off) : null;
    return () => {
      getter.current = null;
    };
  }, [getter, controls, off]);
  return null;
}

/* Orbit by default; while editing, a left drag or one finger pans instead. */
const ORBIT_MOUSE = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
const EDIT_MOUSE = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
const ORBIT_TOUCH = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
const EDIT_TOUCH = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_PAN };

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
  editLevel = null,
  snapAngles,
  showClearance,
  onMoveFurniture,
  onResizeFurniture,
  onRotateFurniture,
  onFurnitureGestureEnd,
  viewCentre,
  compassDial,
}: SceneProps) {
  const extent = useMemo(() => {
    const { width, depth } = planExtent(model);
    return Math.max(width, depth);
  }, [model]);
  const off = useMemo(() => planOffset(model), [model]);
  const edit = editLevel ? editFrame(model, editLevel, off) : null;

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
        <CameraRig
          view={view}
          extent={extent}
          recentreNonce={recentreNonce}
          focus={focus}
          edit={edit}
        />
      )}
      {viewCentre && <ViewCentre getter={viewCentre} off={off} />}
      <Lighting azimuth={sunAzimuth} elevation={sunElevation} extent={extent} />
      {compassDial && <CameraBearing dialRef={compassDial} />}

      <House
        model={model}
        visibleLevels={visibleLevels}
        showRoof={showRoof}
        onStats={onStats}
        finishOf={finishOf}
        roofFinish={roofFinish}
        // Walls are not paintable while editing furniture: a click there is
        // aimed at a chair against the wall, not at the finish palette.
        onPickWall={editLevel ? undefined : onPickWall}
        wasClick={wasClick}
      />

      <Furniture3D
        model={model}
        pieces={furniture}
        visibleLevels={visibleLevels}
        selectedId={selectedFurniture}
        onSelect={onSelectFurniture}
        wasClick={wasClick}
        editLevel={editLevel}
        snapAngles={snapAngles}
        showClearance={showClearance}
        onMove={onMoveFurniture}
        onResize={onResizeFurniture}
        onRotate={onRotateFurniture}
        onGestureEnd={onFurnitureGestureEnd}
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
          enableRotate={editLevel === null}
          mouseButtons={editLevel === null ? ORBIT_MOUSE : EDIT_MOUSE}
          touches={editLevel === null ? ORBIT_TOUCH : EDIT_TOUCH}
        />
      )}

      {debug && <Stats />}
      {debug && <Probe />}
    </Canvas>
  );
}
