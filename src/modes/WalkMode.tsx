import { PointerLockControls } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import type { HouseModel } from "../model/schema";
import { planOffset, planToWorldXZ } from "../geometry/coords";
import { buildBarriers, resolveCollisions, EYE_HEIGHT_FT } from "../physics/collide";

const WALK_FT_PER_S = 7;
const RUN_MULTIPLIER = 2;

export interface WalkModeProps {
  model: HouseModel;
  /** Level the player is standing on. */
  levelId: string;
  onExit: () => void;
  onRoomChange: (room: string | null) => void;
}

/**
 * First-person walkthrough.
 *
 * Movement is planar: the player never leaves the floor, so there is no gravity
 * and no vertical collision — eye height is simply the level's elevation plus
 * 5'-6". Horizontal collision is the 2D solver in physics/collide.
 *
 * Stairs are not yet traversable (the S-STRS layer is not modelled), so the
 * level is switched from the UI rather than by walking. Said plainly in the
 * on-screen help rather than left for the user to discover.
 */
export function WalkMode({ model, levelId, onExit, onRoomChange }: WalkModeProps) {
  const camera = useThree((s) => s.camera);
  const keys = useRef<Record<string, boolean>>({});
  const lastRoom = useRef<string | null>(null);

  const off = useMemo(() => planOffset(model), [model]);
  const barriers = useMemo(() => buildBarriers(model, levelId), [model, levelId]);
  const level = model.levels.find((l) => l.id === levelId);
  const floorY = (level?.elevation ?? 0) + off.y;

  const rooms = useMemo(
    () =>
      model.rooms
        .filter((r) => r.level === levelId && r.labelAt)
        .map((r) => {
          const [x, z] = planToWorldXZ(r.labelAt!, off);
          return { label: `${r.name} ${r.num}`, x, z };
        }),
    [model.rooms, levelId, off],
  );

  // Drop the player at the level's most central room rather than the origin,
  // which may be outside the building.
  useEffect(() => {
    if (rooms.length === 0) return;
    const cx = rooms.reduce((s, r) => s + r.x, 0) / rooms.length;
    const cz = rooms.reduce((s, r) => s + r.z, 0) / rooms.length;
    let best = rooms[0]!;
    let bestD = Infinity;
    for (const r of rooms) {
      const d = Math.hypot(r.x - cx, r.z - cz);
      if (d < bestD) {
        bestD = d;
        best = r;
      }
    }
    const safe = resolveCollisions(best.x, best.z, barriers);
    camera.position.set(safe.x, floorY + EYE_HEIGHT_FT, safe.z);
  }, [rooms, barriers, camera, floorY]);

  useEffect(() => {
    const down = (e: KeyboardEvent): void => {
      keys.current[e.code] = true;
    };
    const up = (e: KeyboardEvent): void => {
      keys.current[e.code] = false;
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      keys.current = {};
    };
  }, []);

  const forward = useRef(new THREE.Vector3());
  const right = useRef(new THREE.Vector3());

  useFrame((_, delta) => {
    const k = keys.current;
    const ahead = (k.KeyW ? 1 : 0) - (k.KeyS ? 1 : 0);
    const side = (k.KeyD ? 1 : 0) - (k.KeyA ? 1 : 0);

    if (ahead !== 0 || side !== 0) {
      camera.getWorldDirection(forward.current);
      forward.current.y = 0;
      forward.current.normalize();
      right.current.crossVectors(forward.current, camera.up).normalize();

      const speed =
        WALK_FT_PER_S * (k.ShiftLeft || k.ShiftRight ? RUN_MULTIPLIER : 1) * Math.min(delta, 0.1);

      const nx =
        camera.position.x + (forward.current.x * ahead + right.current.x * side) * speed;
      const nz =
        camera.position.z + (forward.current.z * ahead + right.current.z * side) * speed;

      const safe = resolveCollisions(nx, nz, barriers);
      camera.position.x = safe.x;
      camera.position.z = safe.z;
    }

    // Eye height is fixed to the level; the player never leaves the floor.
    camera.position.y = floorY + EYE_HEIGHT_FT;

    // Nearest room label names the space you are standing in. Without room
    // polygons this is an approximation, and it is labelled as one in the UI.
    let near: string | null = null;
    let nearD = Infinity;
    for (const r of rooms) {
      const d = Math.hypot(r.x - camera.position.x, r.z - camera.position.z);
      if (d < nearD) {
        nearD = d;
        near = r.label;
      }
    }
    if (near !== lastRoom.current) {
      lastRoom.current = near;
      onRoomChange(near);
    }
  });

  return <PointerLockControls makeDefault onUnlock={onExit} />;
}
