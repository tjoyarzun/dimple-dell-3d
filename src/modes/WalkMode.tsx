import { PointerLockControls } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import type { HouseModel } from "../model/schema";
import { planOffset, planToWorldXZ } from "../geometry/coords";
import { buildBarriers, resolveCollisions, EYE_HEIGHT_FT, PLAYER_RADIUS_FT } from "../physics/collide";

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
  /**
   * Where to drop the player, in PLAN coordinates. Null falls back to the
   * level's most central room.
   */
  spawnAt?: readonly [number, number] | null;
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
  /** World Y at the foot and head of THIS flight — a floor or a landing. */
  bottomY: number;
  topY: number;
  arrivesAtBottom: boolean;
  arrivesAtTop: boolean;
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
  const barriers = useMemo(() => buildBarriers(model, levelId), [model, levelId]);
  const level = model.levels.find((l) => l.id === levelId);
  const floorY = (level?.elevation ?? 0) + off.y;

  const zones = useMemo<StairZone[]>(() => {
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
        /*
         * This FLIGHT's own ends, not the two levels'.
         *
         * A zone is one flight, so its foot may be a landing rather than a
         * floor. Using the level elevations here would make every flight climb
         * the whole storey, which on a switchback meant walking 4 ft and rising
         * 11 — and the same numbers then teleported the player upstairs from
         * the mid-stair landing.
         */
        bottomY: c.bottomFt + off.y,
        topY: c.topFt + off.y,
        arrivesAtBottom: c.arrivesAtBottom,
        arrivesAtTop: c.arrivesAtTop,
      };
    });
  }, [model.stairConnections, off]);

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
  }, [rooms, barriers, camera, floorY, spawnAt, off]);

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

  /** The stairwell containing a point, with how far along it that point is. */
  const zoneAt = (x: number, z: number): { zone: StairZone; t: number } | null => {
    for (const zone of zones) {
      if (zone.fromLevel !== levelId && zone.toLevel !== levelId) continue;
      const dx = zone.tx - zone.bx;
      const dz = zone.tz - zone.bz;
      const len2 = dx * dx + dz * dz;
      if (len2 < 1e-6) continue;
      const t = ((x - zone.bx) * dx + (z - zone.bz) * dz) / len2;
      if (t < -0.2 || t > 1.2) continue;
      const c = Math.max(0, Math.min(1, t));
      if (Math.hypot(x - (zone.bx + dx * c), z - (zone.bz + dz * c)) > zone.halfWidth) continue;
      return { zone, t };
    }
    return null;
  };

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

      // Inside a stairwell, collide at a much smaller radius. At full radius
      // the player is pinned against the stair walls at the head of the run and
      // simply cannot walk back down -- a stairwell is barely wider than the
      // stair, and the walls around it are modelled from both levels at once.
      const inZone = zoneAt(nx, nz) !== null;
      const safe = resolveCollisions(nx, nz, barriers, inZone ? 0.3 : PLAYER_RADIUS_FT);
      camera.position.x = safe.x;
      camera.position.z = safe.z;
    }

    // Stairs: ride the slope, and hand over to the other level near either end.
    const hit = zoneAt(camera.position.x, camera.position.z);
    if (hit) {
      const { zone, t } = hit;
      const clamped = Math.max(0, Math.min(1, t));
      camera.position.y = zone.bottomY + (zone.topY - zone.bottomY) * clamped + EYE_HEIGHT_FT;

      // Symmetric, and with room to spare at each end. Handing over only at the
      // very last inch meant a player could climb to the top and never arrive.
      // The thresholds do not overlap, so arriving does not immediately bounce
      // the player back.
      // Only at an end that IS a floor. The head of a lower flight is a
      // landing, and arriving on it must not hand the player upstairs.
      if (zone.arrivesAtTop && t > 0.85 && levelId === zone.fromLevel) {
        onLevelChange(zone.toLevel);
      } else if (zone.arrivesAtBottom && t < 0.15 && levelId === zone.toLevel) {
        onLevelChange(zone.fromLevel);
      }
    } else {
      // Off the stairs the player never leaves the floor.
      camera.position.y = floorY + EYE_HEIGHT_FT;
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
