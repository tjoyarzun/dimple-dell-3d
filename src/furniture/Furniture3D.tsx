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
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import type { HouseModel } from "../model/schema";
import type { FurniturePiece } from "../state/scheme";
import { planOffset, planToWorldXZ } from "../geometry/coords";
import { CATALOGUE_BY_KIND } from "./catalogue";
import { pieceGeometry } from "./build";

export interface Furniture3DProps {
  model: HouseModel;
  pieces: FurniturePiece[];
  visibleLevels: string[];
  selectedId: string | null;
  onSelect?: (id: string) => void;
}

export function Furniture3D({
  model,
  pieces,
  visibleLevels,
  selectedId,
  onSelect,
}: Furniture3DProps) {
  const off = useMemo(() => planOffset(model), [model]);

  /*
   * One material per SURFACE, not per colour.
   *
   * Keyed on roughness and metalness only, now that the colour rides on the
   * vertices: the vehicles share a grey with some of the appliances but need
   * car paint rather than a matte finish, and that is the only thing left for
   * a material to carry. `color` stays white because three MULTIPLIES the
   * material colour by the vertex colour — tint it and every piece darkens.
   */
  const materials = useMemo(() => {
    const bySurface = new Map<string, THREE.MeshStandardMaterial>();
    for (const piece of pieces) {
      const item = CATALOGUE_BY_KIND.get(piece.kind);
      const roughness = item?.roughness ?? 0.8;
      const metalness = item?.metalness ?? 0;
      const key = `${roughness}|${metalness}`;
      if (!bySurface.has(key)) {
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
  }, [pieces]);

  /*
   * Geometry per piece, keyed on everything that changes it.
   *
   * Resizing a piece rebuilds it, which it must: the parts are fractions of
   * the footprint, so a stretched sofa has to be re-cut rather than scaled —
   * scaling would stretch the arms with it.
   */
  const geometries = useMemo(() => {
    const cache = new Map<string, THREE.BufferGeometry>();
    for (const piece of pieces) {
      const item = CATALOGUE_BY_KIND.get(piece.kind);
      const colour = item?.color ?? "#b0b0b0";
      const key = `${piece.kind}|${piece.size[0]}|${piece.size[1]}|${piece.heightFt}|${colour}`;
      if (cache.has(key)) continue;
      const geo = pieceGeometry(piece.kind, piece.size, piece.heightFt, colour);
      if (geo) cache.set(key, geo);
    }
    return cache;
  }, [pieces]);

  useEffect(() => {
    const built = [...geometries.values()];
    return () => {
      for (const g of built) g.dispose();
    };
  }, [geometries]);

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
        const geometry = geometries.get(
          `${piece.kind}|${piece.size[0]}|${piece.size[1]}|${piece.heightFt}|${colour}`,
        );
        if (!geometry) return null;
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
              onSelect?.(piece.id);
            }}
            castShadow
            receiveShadow
          />
        );
      })}
    </group>
  );
}
