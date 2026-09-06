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
  onSelect: (id: string | null) => void;
  onMove: (id: string, at: [number, number]) => void;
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
  onSelect,
  onMove,
}: FurnitureLayerProps) {
  const svgRef = useRef<SVGGElement | null>(null);
  // Where in the piece the grab started, so it does not jump to centre.
  const grab = useRef<{ id: string; dx: number; dy: number } | null>(null);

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

  const onPointerMove = useCallback(
    (e: ReactPointerEvent) => {
      const g = grab.current;
      if (!g) return;
      const p = planAt(e);
      if (!p) return;
      onMove(g.id, [p[0] - g.dx, p[1] - g.dy]);
    },
    [planAt, onMove],
  );

  const endDrag = useCallback((e: ReactPointerEvent) => {
    grab.current = null;
    (e.target as Element).releasePointerCapture?.(e.pointerId);
  }, []);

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
                strokeWidth={0.08}
                strokeDasharray="0.5 0.4"
              />
            )}
            <polygon
              points={path}
              onPointerDown={(e) => onPointerDown(e, piece)}
              onPointerMove={onPointerMove}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
              style={{ fill: item?.color ?? "#b0b0b0", cursor: "move", touchAction: "none" }}
              className={
                selected
                  ? "stroke-neutral-900 [stroke-width:0.22]"
                  : "stroke-neutral-600/70 [stroke-width:0.1]"
              }
            />
            <text
              x={centre[0]}
              y={centre[1]}
              textAnchor="middle"
              fontSize={0.95}
              pointerEvents="none"
              className="fill-neutral-900 stroke-none [paint-order:stroke]"
              stroke="white"
              strokeWidth={0.3}
            >
              {label}
            </text>
            {selected && (
              <text
                x={centre[0]}
                y={centre[1] + 1.2}
                textAnchor="middle"
                fontSize={0.8}
                pointerEvents="none"
                className="fill-neutral-600 stroke-none [paint-order:stroke]"
                stroke="white"
                strokeWidth={0.3}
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
