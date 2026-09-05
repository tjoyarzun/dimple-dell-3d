import { useMemo, useEffect } from "react";
import type { HouseModel } from "../model/schema";
import { buildWalls, type WallGroup } from "../geometry/buildWalls";
import { buildFloors } from "../geometry/buildFloors";
import { buildFeatures } from "../geometry/buildFeatures";
import { buildGlazing } from "../geometry/buildGlazing";
import { materials } from "./Materials";

const MATERIAL_OF: Record<WallGroup, keyof typeof materials> = {
  exterior: "exterior",
  interior: "interior",
  foundation: "foundation",
};

export interface HouseProps {
  model: HouseModel;
  showRoof?: boolean;
  /** Level ids to show. Empty array shows nothing; undefined shows all. */
  visibleLevels?: string[];
  onStats?: (stats: { wallCount: number; meshCount: number }) => void;
}

export function House({ model, visibleLevels, showRoof = true, onStats }: HouseProps) {
  const built = useMemo(() => buildWalls(model), [model]);
  const floors = useMemo(() => buildFloors(model), [model]);
  const features = useMemo(() => buildFeatures(model), [model]);
  const glazing = useMemo(() => buildGlazing(model), [model]);

  const shown = useMemo(() => {
    const levels = visibleLevels ?? model.levels.map((l) => l.id);
    const all = levels.length === model.levels.length;

    // With every level visible, use the fully merged groups: fewer draw calls.
    if (all) {
      return Object.entries(built.groups).map(([group, geometry]) => ({
        key: group,
        group: group as WallGroup,
        geometry,
      }));
    }
    return levels.flatMap((id) =>
      Object.entries(built.byLevel[id] ?? {}).map(([group, geometry]) => ({
        key: `${id}:${group}`,
        group: group as WallGroup,
        geometry,
      })),
    );
  }, [built, visibleLevels, model.levels]);

  const visible = visibleLevels ?? model.levels.map((l) => l.id);
  const floorMeshes = useMemo(
    () =>
      visible
        .filter((id) => floors.byLevel[id])
        .map((id) => ({ id, geometry: floors.byLevel[id]! })),
    [floors, visible],
  );

  const featureMeshes = useMemo(
    () =>
      visible.flatMap((id) =>
        (
          [
            ["deck", features.decks[id], "deck"],
            ["rail", features.railings[id], "railing"],
            ["step", features.stairs[id], "deck"],
          ] as const
        )
          .filter(([, g]) => g)
          .map(([kind, geometry, mat]) => ({
            key: `${kind}-${id}`,
            geometry: geometry!,
            mat: mat as keyof typeof materials,
          })),
      ),
    [features, visible],
  );

  // Glass and frames follow the level toggles like everything else; merged
  // whole-house they stayed on screen after their level was switched off.
  const glazingMeshes = useMemo(
    () =>
      visible.flatMap((id) =>
        (
          [
            ["frame", glazing.frames[id], "frame"],
            ["glass", glazing.glass[id], "glass"],
          ] as const
        )
          .filter(([, g]) => g)
          .map(([kind, geometry, mat]) => ({
            key: `${kind}-${id}`,
            geometry: geometry!,
            mat: mat as keyof typeof materials,
          })),
      ),
    [glazing, visible],
  );

  useEffect(() => {
    onStats?.({
      wallCount: built.wallCount,
      meshCount:
        shown.length +
        floorMeshes.length +
        featureMeshes.length +
        glazingMeshes.length +
        (showRoof && features.roof ? 1 : 0),
    });
  }, [
    built.wallCount,
    shown.length,
    floorMeshes.length,
    featureMeshes.length,
    glazingMeshes.length,
    showRoof,
    features.roof,
    onStats,
  ]);

  useEffect(() => {
    return () => {
      for (const group of [features.decks, features.railings, features.stairs]) {
        for (const g of Object.values(group)) g.dispose();
      }
      features.roof?.dispose();
    };
  }, [features]);

  useEffect(() => {
    return () => {
      for (const group of [glazing.glass, glazing.frames]) {
        for (const g of Object.values(group)) g.dispose();
      }
    };
  }, [glazing]);

  // Merged geometries are owned by this component; release them on unmount.
  useEffect(() => {
    return () => {
      for (const g of Object.values(built.groups)) g?.dispose();
      for (const byGroup of Object.values(built.byLevel)) {
        for (const g of Object.values(byGroup)) g?.dispose();
      }
    };
  }, [built]);

  useEffect(() => {
    return () => {
      for (const g of Object.values(floors.byLevel)) g.dispose();
      for (const group of Object.values(floors.finishes)) {
        for (const g of Object.values(group)) g?.dispose();
      }
    };
  }, [floors]);

  return (
    <group>
      {floorMeshes.map(({ id, geometry }) => (
        <mesh key={`floor-${id}`} geometry={geometry} material={materials.floor} receiveShadow />
      ))}
      {visible.flatMap((id) =>
        Object.entries(floors.finishes[id] ?? {}).map(([mat, geometry]) => (
          <mesh
            key={`finish-${id}-${mat}`}
            geometry={geometry}
            material={materials[mat as keyof typeof materials]}
            receiveShadow
          />
        )),
      )}
      {showRoof && features.roof && (
        <mesh geometry={features.roof} material={materials.roof} castShadow receiveShadow />
      )}
      {glazingMeshes.map(({ key, geometry, mat }) => (
        <mesh
          key={key}
          geometry={geometry}
          material={materials[mat]}
          castShadow={mat === "frame"}
          receiveShadow={mat === "frame"}
        />
      ))}
      {featureMeshes.map(({ key, geometry, mat }) => (
        <mesh key={key} geometry={geometry} material={materials[mat]} castShadow receiveShadow />
      ))}
      {shown.map(({ key, group, geometry }) =>
        geometry ? (
          <mesh
            key={key}
            geometry={geometry}
            material={materials[MATERIAL_OF[group]]}
            castShadow
            receiveShadow
          />
        ) : null,
      )}
    </group>
  );
}
