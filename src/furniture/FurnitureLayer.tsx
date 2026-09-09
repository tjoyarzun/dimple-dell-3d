/**
 * Furniture drawn into the plan, and dragged there.
 *
 * The plan is where placement happens because it is where placement is
 * accurate: a top-down view has no perspective foreshortening, so a piece lands
 * where you put it, and the gap between a bed and a wall is a real distance you
 * can read rather than a guess about depth. The 3D view alongside answers the
 * other question — whether it feels right.
 *
 * Drag maths runs in PLAN feet, not screen pixels. The SVG is scaled to fit its
 * panel, so a pixel is worth a different number of feet at every window size;
 * converting the pointer through the same projection the drawing uses keeps a
 * drag correct at any zoom, and keeps it agreeing with the dimensions.
 */
import { useCallback, useRef, type PointerEvent as ReactPointerEvent } from "react";
import type { PlanProjection } from "../plan/projection";
import type { FurniturePiece } from "../state/scheme";
import { CATALOGUE_BY_KIND, CLEARANCE_FT } from "./catalogue";
import { formatFeetInches } from "../model/format";

export interface FurnitureLayerProps {
  pieces: FurniturePiece[];
  proj: PlanProjection;
  selectedId: string | null;
  showClearance: boolean;
  /**
   * Rotations worth snapping to, degrees — the bearings of the building's own
   * walls. Lining a bed up with a wall by eye is the fiddliest part of laying
   * out a room, and this house makes it worse: it is three blocks at 69.7, 80
   * and 10.2 degrees, so no piece ever lands on a round number.
   */
  snapAngles: number[];
  /**
   * Current plan zoom. Labels, handles and outlines divide by it so they keep a
   * constant size on screen — zoomed in, a 0.9 ft rotate handle would otherwise
   * cover the piece it belongs to.
   */
  zoom?: number;
  onSelect: (id: string | null) => void;
  onMove: (id: string, at: [number, number]) => void;
  onRotate: (id: string, deg: number) => void;
  /**
   * A drag has finished.
   *
   * `onMove` fires on every pointer move, so the undo stack collapses a run of
   * them into one entry — and needs to be told when the run is over, or the
   * next drag of the same piece would merge into the last one. Pointer-up is
   * the only place that knows, which is why this exists rather than a timer.
   */
  onGestureEnd?: () => void;
}

/** How close a drag must come to a wall bearing before it snaps, degrees. */
const SNAP_WITHIN_DEG = 6;

/** Shortest angular distance between two bearings, 0..180 degrees. */
function angleGap(a: number, b: number): number {
  const d = (((a - b) % 360) + 360) % 360;
  return d > 180 ? 360 - d : d;
}

/** Snap to the nearest wall bearing, or leave the angle alone. */
export function snapRotation(deg: number, targets: number[], withinDeg = SNAP_WITHIN_DEG): number {
  const norm = ((deg % 360) + 360) % 360;
  let best = norm;
  let bestGap = withinDeg;
  for (const t of targets) {
    const tn = ((t % 360) + 360) % 360;
    const gap = angleGap(norm, tn);
    if (gap < bestGap) {
      bestGap = gap;
      best = tn;
    }
  }
  return best;
}

/** Corners of a rotated piece, in plan feet. */
export function cornersOf(piece: FurniturePiece): [number, number][] {
  const rad = (piece.rotationDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const hw = piece.size[0] / 2;
  const hh = piece.size[1] / 2;
  return (
    [
      [-hw, -hh],
      [hw, -hh],
      [hw, hh],
      [-hw, hh],
    ] as [number, number][]
  ).map(([x, y]) => [piece.at[0] + x * cos - y * sin, piece.at[1] + x * sin + y * cos]);
}

export function FurnitureLayer({
  pieces,
  proj,
  selectedId,
  showClearance,
  snapAngles,
  zoom = 1,
  onSelect,
  onMove,
  onRotate,
  onGestureEnd,
}: FurnitureLayerProps) {
  const svgRef = useRef<SVGGElement | null>(null);
  // Where in the piece the grab started, so it does not jump to centre.
  const grab = useRef<{ id: string; dx: number; dy: number } | null>(null);
  // A rotate drag tracks the angle from the piece's centre instead.
  const spin = useRef<{ id: string; centre: [number, number]; offset: number } | null>(null);

  /** Pointer position in PLAN feet. */
  const planAt = useCallback(
    (e: ReactPointerEvent): [number, number] | null => {
      const svg = svgRef.current?.ownerSVGElement;
      if (!svg) return null;
      const pt = svg.createSVGPoint();
      pt.x = e.clientX;
      pt.y = e.clientY;
      // getScreenCTM covers the viewBox scale, the panel size and any CSS
      // transform in one step; hand-rolling the ratio breaks on resize.
      const ctm = svg.getScreenCTM();
      if (!ctm) return null;
      const local = pt.matrixTransform(ctm.inverse());
      return proj.toPlan(local.x, local.y);
    },
    [proj],
  );

  const onPointerDown = useCallback(
    (e: ReactPointerEvent, piece: FurniturePiece) => {
      e.stopPropagation();
      const p = planAt(e);
      if (!p) return;
      grab.current = { id: piece.id, dx: p[0] - piece.at[0], dy: p[1] - piece.at[1] };
      onSelect(piece.id);
      // Capture so a fast drag that leaves the shape keeps tracking.
      (e.target as Element).setPointerCapture?.(e.pointerId);
    },
    [planAt, onSelect],
  );

  const onRotateDown = useCallback(
    (e: ReactPointerEvent, piece: FurniturePiece) => {
      e.stopPropagation();
      const p = planAt(e);
      if (!p) return;
      const angle = (Math.atan2(p[1] - piece.at[1], p[0] - piece.at[0]) * 180) / Math.PI;
      // Remember where in the handle the grab started, so the piece does not
      // jump to align with the cursor on the first pixel of movement.
      spin.current = { id: piece.id, centre: piece.at, offset: angle - piece.rotationDeg };
      onSelect(piece.id);
      (e.target as Element).setPointerCapture?.(e.pointerId);
    },
    [planAt, onSelect],
  );

  const onPointerMove = useCallback(
    (e: ReactPointerEvent) => {
      const s2 = spin.current;
      if (s2) {
        const p = planAt(e);
        if (!p) return;
        const angle = (Math.atan2(p[1] - s2.centre[1], p[0] - s2.centre[0]) * 180) / Math.PI;
        onRotate(s2.id, snapRotation(angle - s2.offset, snapAngles));
        return;
      }
      const g = grab.current;
      if (!g) return;
      const p = planAt(e);
      if (!p) return;
      onMove(g.id, [p[0] - g.dx, p[1] - g.dy]);
    },
    [planAt, onMove, onRotate, snapAngles],
  );

  const endDrag = useCallback(
    (e: ReactPointerEvent) => {
      // Only when a drag was actually running: a plain click on a piece fires
      // pointer-up too, and reporting a gesture end there would be noise.
      const dragged = grab.current !== null || spin.current !== null;
      grab.current = null;
      spin.current = null;
      (e.target as Element).releasePointerCapture?.(e.pointerId);
      if (dragged) onGestureEnd?.();
    },
    [onGestureEnd],
  );

  const k = 1 / zoom;

  return (
    <g ref={svgRef}>
      {pieces.map((piece) => {
        const item = CATALOGUE_BY_KIND.get(piece.kind);
        const pts = cornersOf(piece).map((c) => proj.toSvg(c));
        const path = pts.map((p) => p.join(",")).join(" ");
        const selected = piece.id === selectedId;
        const centre = proj.toSvg(piece.at);
        const label = piece.label ?? item?.label ?? piece.kind;

        // The clearance ring is the reason to do this in plan at all: a piece
        // that fits but leaves 14" to the wall does not really fit.
        const clearance = cornersOf({
          ...piece,
          size: [piece.size[0] + CLEARANCE_FT * 2, piece.size[1] + CLEARANCE_FT * 2],
        })
          .map((c) => proj.toSvg(c).join(","))
          .join(" ");

        return (
          <g key={piece.id}>
            {showClearance && selected && (
              <polygon
                points={clearance}
                className="fill-amber-400/10 stroke-amber-600/60"
                strokeWidth={0.08 * k}
                strokeDasharray={`${0.5 * k} ${0.4 * k}`}
              />
            )}
            <polygon
              points={path}
              onPointerDown={(e) => onPointerDown(e, piece)}
              onPointerMove={onPointerMove}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
              style={{ fill: item?.color ?? "#b0b0b0", cursor: "move", touchAction: "none" }}
              stroke={selected ? "#171717" : "rgba(82,82,82,0.7)"}
              strokeWidth={(selected ? 0.22 : 0.1) * k}
            />
            <text
              x={centre[0]}
              y={centre[1]}
              textAnchor="middle"
              fontSize={0.95 * k}
              pointerEvents="none"
              className="fill-neutral-900 stroke-none [paint-order:stroke]"
              stroke="white"
              strokeWidth={0.3 * k}
            >
              {label}
            </text>
            {selected &&
              (() => {
                // The handle sits off the piece's own +X edge, so it always
                // shows which way the piece is facing.
                const rad = (piece.rotationDeg * Math.PI) / 180;
                // Constant screen offset from the edge, not a constant 2 ft.
                const reach = piece.size[0] / 2 + 2 * k;
                const tip = proj.toSvg([
                  piece.at[0] + Math.cos(rad) * reach,
                  piece.at[1] + Math.sin(rad) * reach,
                ]);
                return (
                  <g>
                    <line
                      x1={centre[0]}
                      y1={centre[1]}
                      x2={tip[0]}
                      y2={tip[1]}
                      className="stroke-neutral-900/50"
                      strokeWidth={0.1 * k}
                    />
                    <circle
                      cx={tip[0]}
                      cy={tip[1]}
                      r={0.9 * k}
                      onPointerDown={(e) => onRotateDown(e, piece)}
                      onPointerMove={onPointerMove}
                      onPointerUp={endDrag}
                      onPointerCancel={endDrag}
                      style={{ cursor: "grab", touchAction: "none" }}
                      className="fill-amber-500 stroke-neutral-900"
                      strokeWidth={0.12 * k}
                    />
                  </g>
                );
              })()}
            {selected && (
              <text
                x={centre[0]}
                y={centre[1] + 1.2}
                textAnchor="middle"
                fontSize={0.8 * k}
                pointerEvents="none"
                className="fill-neutral-600 stroke-none [paint-order:stroke]"
                stroke="white"
                strokeWidth={0.3 * k}
              >
                {formatFeetInches(piece.size[0])} × {formatFeetInches(piece.size[1])}
              </text>
            )}
          </g>
        );
      })}
    </g>
  );
}
