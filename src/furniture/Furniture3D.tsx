/**
 * Furniture in the 3D view.
 *
 * Assembled shapes at true size, not models. A sofa is a plinth, cushions, a
 * back and two arms; a bed is a frame, a mattress, a headboard and pillows —
 * all built procedurally from FRACTIONS of the piece's own footprint, so one
 * recipe fits a king and a twin and a resized sofa stays a sofa. See shapes.ts
 * for the recipes and for the invariant that keeps every part inside the
 * footprint the catalogue declares, which is what the fit question rests on.
 *
 * Still ONE mesh and one material per piece. The shading that separates a
 * cushion from a leg is baked into vertex colours rather than carried by extra
 * materials, because a material per part would have cost more draw calls for
 * thirty pieces of furniture than the whole rest of the house.
 *
 * These sit in the same scene as the walls and are subject to the same level
 * toggles, so isolating a floor hides its furniture too.
 */
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import type { HouseModel } from "../model/schema";
import type { FurniturePiece } from "../state/scheme";
import { planOffset, planToWorldXZ } from "../geometry/coords";
import { CATALOGUE_BY_KIND } from "./catalogue";
import { pieceGeometry } from "./build";
import { wallSegments } from "./edit";
import { useFloorDrag } from "./useFloorDrag";
import { EditOverlay } from "./EditOverlay";

export interface Furniture3DProps {
  model: HouseModel;
  pieces: FurniturePiece[];
  visibleLevels: string[];
  selectedId: string | null;
  onSelect?: (id: string) => void;
  /** False when the gesture now ending was a drag (an orbit), not a click. */
  wasClick?: () => boolean;
  /**
   * The floor being edited, or null. Its pieces can then be dragged, and the
   * selected one grows handles — see EditOverlay.
   */
  editLevel?: string | null;
  snapAngles?: number[];
  showClearance?: boolean;
  onMove?: (id: string, at: [number, number]) => void;
  onResize?: (id: string, next: { at: [number, number]; size: [number, number] }) => void;
  onRotate?: (id: string, deg: number) => void;
  /** Pointer-up after a drag, so the undo history ends that run of edits. */
  onGestureEnd?: () => void;
}

const geometryKey = (piece: FurniturePiece, colour: string): string =>
  `${piece.kind}|${piece.size[0]}|${piece.size[1]}|${piece.heightFt}|${colour}`;

export function Furniture3D({
  model,
  pieces,
  visibleLevels,
  selectedId,
  onSelect,
  wasClick,
  editLevel = null,
  snapAngles = [],
  showClearance = false,
  onMove,
  onResize,
  onRotate,
  onGestureEnd,
}: Furniture3DProps) {
  const off = useMemo(() => planOffset(model), [model]);
  const editFloor = model.levels.find((l) => l.id === editLevel);
  const floorY = (editFloor?.elevation ?? 0) + off.y;
  const drag = useFloorDrag(floorY, off, onGestureEnd);
  const walls = useMemo(
    () => (editLevel ? wallSegments(model, editLevel) : []),
    [model, editLevel],
  );

  /*
   * One material per SURFACE, not per colour.
   *
   * Keyed on roughness and metalness only, now that the colour rides on the
   * vertices: the vehicles share a grey with some of the appliances but need
   * car paint rather than a matte finish, and that is the only thing left for
   * a material to carry. `color` stays white because three MULTIPLIES the
   * material colour by the vertex colour — tint it and every piece darkens.
   */
  /*
   * Keyed on the set of surfaces rather than on `pieces`, which is a new array
   * on every frame of a drag: rebuilding the materials (and below, every
   * geometry) sixty times a second is what a drag in the 3D view must not do.
   */
  const surfaces = [
    ...new Set(
      pieces.map((p) => {
        const item = CATALOGUE_BY_KIND.get(p.kind);
        return `${item?.roughness ?? 0.8}|${item?.metalness ?? 0}`;
      }),
    ),
  ]
    .sort()
    .join(",");
  const materials = useMemo(() => {
    const bySurface = new Map<string, THREE.MeshStandardMaterial>();
    for (const key of surfaces ? surfaces.split(",") : []) {
      const [roughness, metalness] = key.split("|").map(Number) as [number, number];
      bySurface.set(
        key,
        new THREE.MeshStandardMaterial({
          color: "#ffffff",
          vertexColors: true,
          roughness,
          metalness,
        }),
      );
    }
    // Selection ignores the vertex colours, so a picked piece is uniformly
    // orange rather than orange-tinted by whatever it is made of.
    bySurface.set(
      "__selected",
      new THREE.MeshStandardMaterial({
        color: "#f0a24b",
        roughness: 0.6,
        emissive: "#7a3d00",
        emissiveIntensity: 0.25,
      }),
    );
    return bySurface;
  }, [surfaces]);

  /*
   * Geometry per piece, keyed on everything that changes it.
   *
   * Resizing a piece rebuilds it, which it must: the parts are fractions of
   * the footprint, so a stretched sofa has to be re-cut rather than scaled —
   * scaling would stretch the arms with it.
   */
  const shapeKeys = [
    ...new Set(
      pieces.map((p) => geometryKey(p, CATALOGUE_BY_KIND.get(p.kind)?.color ?? "#b0b0b0")),
    ),
  ].join("\n");
  /*
   * Built once per distinct shape and carried across renders, so resizing one
   * piece re-cuts that piece and nothing else. Shapes no piece uses any more
   * are disposed.
   */
  const built = useRef(new Map<string, THREE.BufferGeometry>());
  const geometries = useMemo(() => {
    const prev = built.current;
    const next = new Map<string, THREE.BufferGeometry>();
    for (const piece of pieces) {
      const colour = CATALOGUE_BY_KIND.get(piece.kind)?.color ?? "#b0b0b0";
      const key = geometryKey(piece, colour);
      if (next.has(key)) continue;
      const geo = prev.get(key) ?? pieceGeometry(piece.kind, piece.size, piece.heightFt, colour);
      if (geo) next.set(key, geo);
    }
    for (const [key, geo] of prev) if (!next.has(key)) geo.dispose();
    built.current = next;
    return next;
    // `pieces` is read for the shapes `shapeKeys` names; positions don't matter here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shapeKeys]);

  useEffect(() => {
    const cache = built;
    return () => {
      for (const g of cache.current.values()) g.dispose();
    };
  }, []);

  const shown = pieces.filter((p) => visibleLevels.includes(p.level));

  return (
    <group>
      {shown.map((piece) => {
        const level = model.levels.find((l) => l.id === piece.level);
        if (!level) return null;
        const [x, z] = planToWorldXZ(piece.at, off);
        const item = CATALOGUE_BY_KIND.get(piece.kind);
        const colour = item?.color ?? "#b0b0b0";
        const surface = `${item?.roughness ?? 0.8}|${item?.metalness ?? 0}`;
        const material =
          piece.id === selectedId ? materials.get("__selected")! : materials.get(surface)!;
        const geometry = geometries.get(geometryKey(piece, colour));
        if (!geometry) return null;
        const editable = editLevel !== null && piece.level === editLevel;
        return (
          <mesh
            key={piece.id}
            name={`furniture-${piece.kind}-${piece.id}`}
            // Plan north is -Z in world, so a clockwise plan rotation is a
            // positive Y rotation here — the same flip coords.ts makes.
            rotation={[0, (piece.rotationDeg * Math.PI) / 180, 0]}
            // At the FLOOR, not at half height: the parts are placed relative
            // to the floor so a headboard sits at the top of whatever height
            // the piece has.
            position={[x, level.elevation + off.y, z]}
            material={material}
            geometry={geometry}
            onClick={(e) => {
              e.stopPropagation();
              // Editing selects on press, below. Otherwise only a real click
              // selects: an orbit that ends over a chair is not a request.
              if (!editable && (wasClick?.() ?? true)) onSelect?.(piece.id);
            }}
            {...(editable && {
              onPointerDown: (e: Parameters<typeof drag.start>[0]) => {
                onSelect?.(piece.id);
                const p0 = drag.toPlan(e);
                if (!p0) return;
                // Hold the piece where it was grabbed rather than snapping its centre to the pointer.
                const dx = piece.at[0] - p0[0];
                const dy = piece.at[1] - p0[1];
                drag.start(e, (p) => onMove?.(piece.id, [p[0] + dx, p[1] + dy]));
              },
              onPointerMove: drag.move,
              onPointerUp: drag.end,
              onLostPointerCapture: drag.end,
              onPointerOver: () => {
                document.body.style.cursor = "grab";
              },
              onPointerOut: () => {
                document.body.style.cursor = "";
              },
            })}
            castShadow
            receiveShadow
          />
        );
      })}
      {editFloor &&
        shown
          .filter((p) => p.id === selectedId && p.level === editLevel)
          .map((p) => (
            <EditOverlay
              key={p.id}
              piece={p}
              floorY={floorY}
              off={off}
              walls={walls}
              snapAngles={snapAngles}
              showClearance={showClearance}
              drag={drag}
              onResize={(id, next) => onResize?.(id, next)}
              onRotate={(id, deg) => onRotate?.(id, deg)}
            />
          ))}
    </group>
  );
}
