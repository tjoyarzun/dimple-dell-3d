/**
 * What the selected piece grows while you edit furniture: eight resize
 * handles, a rotate knob, its 3'-0" clearance, and lines to the nearest walls
 * labelled with the gap.
 *
 * The gaps are the only measurement on screen, by design. The plan panel this
 * replaced drew every dimension on the sheet, and the question you actually
 * ask while placing a bed is "how much room is left beside it".
 *
 * Handles keep a constant size on screen: they are scaled each frame by the
 * camera's distance, so zooming in does not grow them over the piece.
 */
import { useMemo, useRef } from "react";
import { useFrame, type ThreeEvent } from "@react-three/fiber";
import { Html, Line } from "@react-three/drei";
import type * as THREE from "three";
import { planToWorldXZ, type PlanOffset } from "../geometry/coords";
import type { FurniturePiece } from "../state/scheme";
import { formatFeetInches } from "../model/format";
import { CLEARANCE_FT } from "./catalogue";
import {
  HANDLES,
  localToPlan,
  resizeFromHandle,
  snapRotation,
  wallGaps,
  type Handle,
  type WallSegment,
} from "./edit";
import type { useFloorDrag } from "./useFloorDrag";

/** Handle size on screen, CSS pixels. */
const HANDLE_PX = 12;
/** How far beyond the piece's +Y edge the rotate knob sits, in handle sizes. */
const KNOB_OUT = 2.5;

export interface EditOverlayProps {
  piece: FurniturePiece;
  floorY: number;
  off: PlanOffset;
  walls: readonly WallSegment[];
  snapAngles: number[];
  showClearance: boolean;
  drag: ReturnType<typeof useFloorDrag>;
  onResize: (id: string, next: { at: [number, number]; size: [number, number] }) => void;
  onRotate: (id: string, deg: number) => void;
}

const cursor = (c: string) => () => {
  document.body.style.cursor = c;
};

export function EditOverlay({
  piece,
  floorY,
  off,
  walls,
  snapAngles,
  showClearance,
  drag,
  onResize,
  onRotate,
}: EditOverlayProps) {
  const [x, z] = planToWorldXZ(piece.at, off);
  const top = piece.heightFt + 0.05;
  const hw = piece.size[0] / 2;
  const hh = piece.size[1] / 2;

  const group = useRef<THREE.Group>(null);
  const handles = useRef<(THREE.Object3D | null)[]>([]);
  const knob = useRef<THREE.Mesh>(null);

  useFrame(({ camera, size }) => {
    if (!group.current) return;
    // Feet per pixel at the piece's distance, from the camera's field of view.
    const fov = ((camera as THREE.PerspectiveCamera).fov ?? 45) * (Math.PI / 180);
    const ftPerPx =
      (2 * Math.tan(fov / 2) * camera.position.distanceTo(group.current.position)) / size.height;
    const s = ftPerPx * HANDLE_PX;
    for (const h of handles.current) h?.scale.setScalar(s);
    if (knob.current) {
      knob.current.scale.setScalar(s);
      // Local +Y in plan is -Z inside the group, the same flip as the mesh.
      knob.current.position.z = -(hh + KNOB_OUT * s);
    }
  });

  const gaps = useMemo(() => wallGaps(piece, walls), [piece, walls]);
  const lineY = floorY + 0.08;
  const world = (p: [number, number]): [number, number, number] => {
    const [wx, wz] = planToWorldXZ(p, off);
    return [wx, lineY, wz];
  };

  const clearance = useMemo(() => {
    const cw = hw + CLEARANCE_FT;
    const ch = hh + CLEARANCE_FT;
    return (
      [
        [-cw, -ch],
        [cw, -ch],
        [cw, ch],
        [-cw, ch],
        [-cw, -ch],
      ] as [number, number][]
    ).map((p) => localToPlan(piece, p));
  }, [piece, hw, hh]);

  const startResize = (e: ThreeEvent<PointerEvent>, h: Handle) => {
    const snap = piece;
    drag.start(e, (p) => onResize(snap.id, resizeFromHandle(snap, h, p)));
  };

  const startRotate = (e: ThreeEvent<PointerEvent>) => {
    const { id, at } = piece;
    drag.start(e, (p) => {
      // The knob sits on local +Y, a quarter turn round from the piece's +X.
      const deg = (Math.atan2(p[1] - at[1], p[0] - at[0]) * 180) / Math.PI - 90;
      onRotate(id, snapRotation(deg, snapAngles));
    });
  };

  const common = {
    onPointerMove: drag.move,
    onPointerUp: drag.end,
    onLostPointerCapture: drag.end,
    onPointerOut: cursor(""),
    renderOrder: 10,
  };

  return (
    <>
      <group
        ref={group}
        position={[x, floorY, z]}
        rotation={[0, (piece.rotationDeg * Math.PI) / 180, 0]}
      >
        {HANDLES.map((h, i) => (
          <mesh
            key={h.join(",")}
            ref={(m) => {
              handles.current[i] = m;
            }}
            position={[h[0] * hw, top, -h[1] * hh]}
            onPointerDown={(e) => startResize(e, h)}
            onPointerOver={cursor("pointer")}
            {...common}
          >
            <boxGeometry args={[1, 0.2, 1]} />
            <meshBasicMaterial color="#0f172a" depthTest={false} />
          </mesh>
        ))}
        <mesh
          ref={knob}
          position={[0, top, -hh]}
          onPointerDown={startRotate}
          onPointerOver={cursor("grab")}
          {...common}
        >
          <sphereGeometry args={[0.6, 16, 8]} />
          <meshBasicMaterial color="#d97706" depthTest={false} />
        </mesh>
      </group>

      {showClearance && (
        <Line
          points={clearance.map(world)}
          color="#d97706"
          lineWidth={1}
          depthTest={false}
          renderOrder={9}
          dashed
          dashSize={0.5}
          gapSize={0.35}
        />
      )}

      {gaps.map((g, i) =>
        // Under a quarter inch the piece visibly touches the wall; a "0'-0"" label would only sit on top of the next one.
        g === null || g.ft < 0.02 ? null : (
          <group key={i}>
            <Line
              points={[world(g.from), world(g.to)]}
              color="#0369a1"
              lineWidth={2}
              // Drawn over everything: at floor height the floor finish hides it.
              depthTest={false}
              renderOrder={9}
            />
            <Html
              position={world([(g.from[0] + g.to[0]) / 2, (g.from[1] + g.to[1]) / 2])}
              center
              zIndexRange={[5, 0]}
              style={{ pointerEvents: "none" }}
            >
              <span className="whitespace-nowrap rounded bg-sky-900/90 px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-white shadow">
                {formatFeetInches(g.ft)}
              </span>
            </Html>
          </group>
        ),
      )}
    </>
  );
}
