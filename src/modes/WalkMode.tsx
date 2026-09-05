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
  /** Called when the player walks a stair onto another level. */
  onLevelChange: (levelId: string) => void;
}

interface StairZone {
  fromLevel: string;
  toLevel: string;
  /** Foot and head of the climb, in world XZ. */
  bx: number;
  bz: number;
  tx: number;
  tz: number;
  halfWidth: number;
  bottomY: number;
  topY: number;
}

/**
 * First-person walkthrough.
 *
 * Movement is planar: the player never leaves the floor, so there is no gravity
 * and no vertical collision — eye height is simply the level's elevation plus
 * 5'-6". Horizontal collision is the 2D solver in physics/collide.
 *
 * Stairs ARE traversable: walking into a stairwell interpolates height along
 * the run and hands the player to the other level at the far end. The zones
 * come from model.stairConnections, which pairs the same physical stair as it
 * is drawn on both sheets.
 */
export function WalkMode({ model, levelId, onExit, onRoomChange, onLevelChange }: WalkModeProps) {
  const camera = useThree((s) => s.camera);
  const keys = useRef<Record<string, boolean>>({});
  const lastRoom = useRef<string | null>(null);
  // Spawn once per walk session. Re-running on level change would teleport the
  // player to the middle of the upper floor the moment they reached the stair
  // head, instead of leaving them where they arrived.
  const spawned = useRef(false);

  const off = useMemo(() => planOffset(model), [model]);
  const barriers = useMemo(() => buildBarriers(model, levelId), [model, levelId]);
  const level = model.levels.find((l) => l.id === levelId);
  const floorY = (level?.elevation ?? 0) + off.y;

  const zones = useMemo<StairZone[]>(() => {
    const elev = (id: string): number =>
      (model.levels.find((l) => l.id === id)?.elevation ?? 0) + off.y;
    return model.stairConnections.map((c) => {
      const [bx, bz] = planToWorldXZ(c.bottom, off);
      const [tx, tz] = planToWorldXZ(c.top, off);
      return {
        fromLevel: c.fromLevel,
        toLevel: c.toLevel,
        bx,
        bz,
        tx,
        tz,
        halfWidth: c.widthFt / 2 + 0.5,
        bottomY: elev(c.fromLevel),
        topY: elev(c.toLevel),
      };
    });
  }, [model.stairConnections, model.levels, off]);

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
    if (spawned.current || rooms.length === 0) return;
    spawned.current = true;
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

    // Stairs: if standing in a stairwell, ride its slope and hand over to the
    // other level at the far end.
    let onStair = false;
    for (const z of zones) {
      if (z.fromLevel !== levelId && z.toLevel !== levelId) continue;
      const dx = z.tx - z.bx;
      const dz = z.tz - z.bz;
      const len2 = dx * dx + dz * dz;
      if (len2 < 1e-6) continue;

      const t =
        ((camera.position.x - z.bx) * dx + (camera.position.z - z.bz) * dz) / len2;
      if (t < -0.15 || t > 1.15) continue;

      const clamped = Math.max(0, Math.min(1, t));
      const cx = z.bx + dx * clamped;
      const cz = z.bz + dz * clamped;
      if (Math.hypot(camera.position.x - cx, camera.position.z - cz) > z.halfWidth) continue;

      onStair = true;
      camera.position.y = z.bottomY + (z.topY - z.bottomY) * clamped + EYE_HEIGHT_FT;

      // Hand over once past either end, so the player keeps walking rather than
      // hitting an invisible floor change.
      if (t > 0.95 && levelId === z.fromLevel) onLevelChange(z.toLevel);
      else if (t < 0.05 && levelId === z.toLevel) onLevelChange(z.fromLevel);
      break;
    }

    // Off the stairs the player never leaves the floor.
    if (!onStair) camera.position.y = floorY + EYE_HEIGHT_FT;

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
