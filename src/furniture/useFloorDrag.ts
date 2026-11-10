/**
 * A pointer drag across a floor, reported in plan feet.
 *
 * Shared by the piece itself (move) and its handles (resize, rotate). Three
 * things every one of those drags needs, which is why it is one hook:
 *
 * 1. Pointer capture, so the drag keeps going when the pointer outruns the
 *    mesh — a small handle would otherwise lose the pointer on the first
 *    fast move. r3f routes captured events to the capturing object.
 * 2. The camera controls switched off for the drag. r3f's listener is
 *    attached before OrbitControls' on the same element, so it runs first and
 *    the controls see `enabled = false` before they would start a pan.
 * 3. The pointer projected onto the FLOOR the piece stands on, not onto
 *    whatever it happens to be over, and converted back to plan feet. A drag
 *    in plan feet is right at any zoom.
 */
import { useCallback, useRef } from "react";
import { useThree, type ThreeEvent } from "@react-three/fiber";
import { worldToPlan, type PlanOffset } from "../geometry/coords";
import { rayToFloor } from "./edit";

type P2 = [number, number];

export function useFloorDrag(floorY: number, off: PlanOffset, onEnd?: () => void) {
  const controls = useThree((s) => s.controls) as { enabled: boolean } | null;
  const active = useRef<((p: P2) => void) | null>(null);

  const toPlan = useCallback(
    (e: ThreeEvent<PointerEvent>): P2 | null => {
      const hit = rayToFloor(e.ray, floorY);
      return hit ? worldToPlan(hit[0], hit[1], off) : null;
    },
    [floorY, off],
  );

  /** Begin a drag; `onDrag` gets the floor point under the pointer on every move. */
  const start = useCallback(
    (e: ThreeEvent<PointerEvent>, onDrag: (p: P2) => void) => {
      e.stopPropagation();
      (e.target as Element).setPointerCapture(e.pointerId);
      if (controls) controls.enabled = false;
      active.current = onDrag;
    },
    [controls],
  );

  const move = useCallback(
    (e: ThreeEvent<PointerEvent>) => {
      if (!active.current) return;
      e.stopPropagation();
      const p = toPlan(e);
      if (p) active.current(p);
    },
    [toPlan],
  );

  const end = useCallback(
    (e: ThreeEvent<PointerEvent>) => {
      if (!active.current) return;
      active.current = null;
      const t = e.target as Element;
      if (t.hasPointerCapture?.(e.pointerId)) t.releasePointerCapture(e.pointerId);
      if (controls) controls.enabled = true;
      onEnd?.();
    },
    [controls, onEnd],
  );

  return { toPlan, start, move, end };
}
