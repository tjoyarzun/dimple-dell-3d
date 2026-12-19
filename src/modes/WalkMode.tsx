import { PointerLockControls } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import type { HouseModel } from "../model/schema";
import { planOffset, planToWorldXZ } from "../geometry/coords";
import { resolveCollisions, EYE_HEIGHT_FT } from "../physics/collide";
import { stepWalker, walkWorld, type Walker } from "../physics/walk";

const WALK_FT_PER_S = 7;
const RUN_MULTIPLIER = 2;
/**
 * How fast the eye follows the feet, per second. Feet move a riser at a time;
 * the eye eases between them so a stair reads as a climb, not a judder, and a
 * fall off an edge reads as a fall.
 */
const EYE_EASE_PER_S = 14;

export interface WalkModeProps {
  model: HouseModel;
  /** Level the player is standing on. */
  levelId: string;
  onExit: () => void;
  onRoomChange: (room: string | null) => void;
  /** Called when the player walks a stair onto another level. */
  onLevelChange: (levelId: string) => void;
  /**
   * Where to drop the player, in PLAN coordinates. Null falls back to the
   * level's most central room.
   */
  spawnAt?: readonly [number, number] | null;
}

/**
 * First-person walkthrough.
 *
 * The walker stands on what is drawn — floors, each step, landings, pads —
 * steps up a riser at most, and falls to anything lower (physics/surfaces).
 * Horizontal collision is the 2D solver in physics/collide, against the walls
 * of the storey the feet are in and the railings the scene draws. The level
 * follows the feet, so a stair hands the player over where they actually
 * arrive.
 */
/**
 * Where a walk starts, in world XZ.
 *
 * An asked-for room wins over the central one: "Walk here" in the room list is
 * the only caller that knows where you wanted to begin, and without it every
 * walk started mid-floor and you had to find your way to the room you were
 * already looking at. Null when there is neither — no request and no traced
 * room — in which case the camera is left where it is rather than dropped at
 * the world origin, which on this lot is outside the building.
 */
export function spawnPoint(
  spawnAt: readonly [number, number] | null,
  rooms: readonly { x: number; z: number }[],
  toWorld: (p: [number, number]) => [number, number],
): [number, number] | null {
  if (spawnAt) return toWorld([spawnAt[0], spawnAt[1]]);
  if (rooms.length === 0) return null;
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
  return [best.x, best.z];
}

export function WalkMode({
  model,
  levelId,
  onExit,
  onRoomChange,
  onLevelChange,
  spawnAt = null,
}: WalkModeProps) {
  const camera = useThree((s) => s.camera);
  const keys = useRef<Record<string, boolean>>({});
  const lastRoom = useRef<string | null>(null);
  // Spawn once per walk session. Re-running on level change would teleport the
  // player to the middle of the upper floor the moment they reached the stair
  // head, instead of leaving them where they arrived.
  const spawned = useRef(false);

  const off = useMemo(() => planOffset(model), [model]);
  const world = useMemo(() => walkWorld(model, off), [model, off]);
  const barriers = world.barriers(levelId);
  const level = model.levels.find((l) => l.id === levelId);
  const floorY = (level?.elevation ?? 0) + off.y;
  /** Where the feet are. The camera eases toward it; collisions use it. */
  const me = useRef<Walker | null>(null);
  /** The last level this walk reported, so its own change is not mistaken for a jump. */
  const reported = useRef<string | null>(null);

  const rooms = useMemo(
    () =>
      model.rooms
        .filter((r) => r.level === levelId && r.labelAt)
        .map((r) => {
          const [x, z] = planToWorldXZ(r.labelAt!, off);
          return { label: `${r.name} ${r.num}`, x, z, region: r.regionIndex };
        }),
    [model.rooms, levelId, off],
  );

  /**
   * Region rectangles in world XZ, for testing which space the player is in.
   * Plan Y is north and world Z is south, so a rectangle's z range is negated
   * and swapped.
   */
  const regions = useMemo(
    () =>
      model.roomRegions.map((rects) =>
        rects.map(([x, y, w, h]) => ({
          x0: x - off.x,
          x1: x + w - off.x,
          z0: -(y + h - off.z),
          z1: -(y - off.z),
        })),
      ),
    [model.roomRegions, off],
  );

  // Drop the player at the level's most central room rather than the origin,
  // which may be outside the building.
  useEffect(() => {
    if (spawned.current) return;
    const at = spawnPoint(spawnAt, rooms, (p) => planToWorldXZ(p, off));
    if (!at) return; // no request and no traced room: leave the camera be
    spawned.current = true;
    // Still collision-resolved: a label anchor can sit inside a partition, and
    // spawning inside a wall is how a walkthrough starts in the dark.
    const safe = resolveCollisions(at[0], at[1], barriers);
    camera.position.set(safe.x, floorY + EYE_HEIGHT_FT, safe.z);
    me.current = { x: safe.x, z: safe.z, foot: floorY, level: levelId };
  }, [rooms, barriers, camera, floorY, spawnAt, off, levelId]);

  /*
   * The level changed from outside — the Walk buttons, not a stair. Put the
   * feet on that floor where they stand, as the walk always has. A change this
   * walk reported itself is left alone, even if the feet have since stepped
   * back down.
   */
  useEffect(() => {
    const cur = me.current;
    if (cur && cur.level !== levelId && levelId !== reported.current) {
      me.current = { ...cur, foot: floorY, level: levelId };
      reported.current = levelId;
      camera.position.y = floorY + EYE_HEIGHT_FT;
    }
  }, [levelId, floorY, camera]);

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
    // Spawn not resolved yet (no room to start in): walk from the camera.
    const from: Walker = me.current ?? {
      x: camera.position.x,
      z: camera.position.z,
      foot: floorY,
      level: levelId,
    };

    let dx = 0;
    let dz = 0;
    if (ahead !== 0 || side !== 0) {
      camera.getWorldDirection(forward.current);
      forward.current.y = 0;
      forward.current.normalize();
      right.current.crossVectors(forward.current, camera.up).normalize();

      const speed =
        WALK_FT_PER_S * (k.ShiftLeft || k.ShiftRight ? RUN_MULTIPLIER : 1) * Math.min(delta, 0.1);
      dx = (forward.current.x * ahead + right.current.x * side) * speed;
      dz = (forward.current.z * ahead + right.current.z * side) * speed;
    }

    const next = stepWalker(world, from, dx, dz);
    me.current = next;
    camera.position.x = next.x;
    camera.position.z = next.z;
    const eye = next.foot + EYE_HEIGHT_FT;
    camera.position.y +=
      (eye - camera.position.y) * (1 - Math.exp(-EYE_EASE_PER_S * Math.min(delta, 0.1)));
    if (next.level !== levelId && next.level !== reported.current) {
      reported.current = next.level;
      onLevelChange(next.level);
    }

    // Which space is the player in? Prefer the flood-filled region containing
    // them: it is an actual containment test, not a guess. Several rooms can
    // share one region where the plan is open — Entry, Living and Kitchen are
    // one space here — so among those, the nearest label wins. Rooms whose fill
    // failed have no region, and fall back to nearest label overall.
    const px = camera.position.x;
    const pz = camera.position.z;
    let inside = -1;
    for (let i = 0; i < regions.length && inside < 0; i++) {
      for (const r of regions[i]!) {
        if (px >= r.x0 && px <= r.x1 && pz >= r.z0 && pz <= r.z1) {
          inside = i;
          break;
        }
      }
    }

    const candidates = inside >= 0 ? rooms.filter((r) => r.region === inside) : rooms;
    let near: string | null = null;
    let nearD = Infinity;
    for (const r of candidates.length > 0 ? candidates : rooms) {
      const d = Math.hypot(r.x - px, r.z - pz);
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
