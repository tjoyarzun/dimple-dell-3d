/**
 * Furniture in the 3D view.
 *
 * Boxes at true size, not models. A box of the right dimensions answers the
 * question being asked — does it fit, does it block the window, can you get
 * past it — and a detailed sofa mesh would answer it no better while costing
 * bundle, load time and the clean read of the whitebox.
 *
 * These sit in the same scene as the walls and are subject to the same level
 * toggles, so isolating a floor hides its furniture too.
 */
import { useMemo } from "react";
import * as THREE from "three";
import type { HouseModel } from "../model/schema";
import type { FurniturePiece } from "../state/scheme";
import { planOffset, planToWorldXZ } from "../geometry/coords";
import { CATALOGUE_BY_KIND } from "./catalogue";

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
   * Keyed on colour plus roughness and metalness, because the vehicles share a
   * grey with some of the appliances but need car paint rather than a matte
   * finish. Keying on colour alone hands whichever surface was created first to
   * everything of that colour, so a fridge would have made the cars matte.
   */
  const materials = useMemo(() => {
    const byColor = new Map<string, THREE.MeshStandardMaterial>();
    for (const piece of pieces) {
      const item = CATALOGUE_BY_KIND.get(piece.kind);
      const color = item?.color ?? "#b0b0b0";
      const roughness = item?.roughness ?? 0.8;
      const metalness = item?.metalness ?? 0;
      const key = `${color}|${roughness}|${metalness}`;
      if (!byColor.has(key)) {
        byColor.set(key, new THREE.MeshStandardMaterial({ color, roughness, metalness }));
      }
    }
    byColor.set(
      "__selected",
      new THREE.MeshStandardMaterial({
        color: "#f0a24b",
        roughness: 0.6,
        emissive: "#7a3d00",
        emissiveIntensity: 0.25,
      }),
    );
    return byColor;
  }, [pieces]);

  const shown = pieces.filter((p) => visibleLevels.includes(p.level));

  return (
    <group>
      {shown.map((piece) => {
        const level = model.levels.find((l) => l.id === piece.level);
        if (!level) return null;
        const [x, z] = planToWorldXZ(piece.at, off);
        const item = CATALOGUE_BY_KIND.get(piece.kind);
        const key = `${item?.color ?? "#b0b0b0"}|${item?.roughness ?? 0.8}|${item?.metalness ?? 0}`;
        const material =
          piece.id === selectedId ? materials.get("__selected")! : materials.get(key)!;
        return (
          <mesh
            key={piece.id}
            // Plan north is -Z in world, so a clockwise plan rotation is a
            // positive Y rotation here — the same flip coords.ts makes.
            rotation={[0, (piece.rotationDeg * Math.PI) / 180, 0]}
            position={[x, level.elevation + off.y + piece.heightFt / 2, z]}
            material={material}
            onClick={(e) => {
              e.stopPropagation();
              onSelect?.(piece.id);
            }}
            castShadow
            receiveShadow
          >
            <boxGeometry args={[piece.size[0], piece.heightFt, piece.size[1]]} />
          </mesh>
        );
      })}
    </group>
  );
}
