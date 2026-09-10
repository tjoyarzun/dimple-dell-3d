import { useMemo, useEffect } from "react";
import type { HouseModel } from "../model/schema";
import { buildWalls, type WallGroup } from "../geometry/buildWalls";
import { buildFloors } from "../geometry/buildFloors";
import { buildFeatures } from "../geometry/buildFeatures";
import { buildGlazing } from "../geometry/buildGlazing";
import { materials } from "./Materials";
import { finishMaterialFor } from "./textures";
import { paintableWalls, wallAtPoint } from "../geometry/buildWalls";
import type { ThreeEvent } from "@react-three/fiber";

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
  /** Wall id -> finish id, for walls the viewer has painted. */
  finishOf?: Readonly<Record<string, string>>;
  /** Roof covering, or undefined for the model's default light zinc. */
  roofFinish?: string;
  /** Called with the wall under the pointer, or null when nothing was hit. */
  onPickWall?: (wallId: string | null) => void;
  /**
   * Was the gesture now ending a click rather than a camera drag?
   *
   * r3f fires click handlers on any pointer-up, so releasing an orbit over a
   * wall used to select that wall — and the palette would then paint a wall
   * the viewer had not chosen. Owned by `Scene`, which sees the whole pointer
   * sequence on the canvas container.
   */
  wasClick?: () => boolean;
}

export function House({
  model,
  visibleLevels,
  showRoof = true,
  onStats,
  finishOf,
  roofFinish,
  onPickWall,
  wasClick,
}: HouseProps) {
  // Re-merging on every paint is cheap; re-extruding 123 walls would not be, so
  // the assignment map is the only thing that invalidates this.
  const built = useMemo(() => buildWalls(model, undefined, finishOf ?? {}), [model, finishOf]);
  /*
   * The roof is one merged mesh over all six planes, so one material. Falls
   * back to the module default rather than to nothing when the chosen finish
   * is gone — a roof with no material renders black.
   */
  const roofMaterial = useMemo(
    () => (roofFinish ? finishMaterialFor(roofFinish) : null) ?? materials.roof,
    [roofFinish],
  );
  const floors = useMemo(() => buildFloors(model), [model]);
  const features = useMemo(() => buildFeatures(model), [model]);
  const glazing = useMemo(() => buildGlazing(model), [model]);

  /*
   * Only walls with an outside face can be painted.
   *
   * The palette is an exterior palette, and every interior surface is white.
   * Without this a click on a partition selected a wall that then refused to
   * change colour, which reads as a bug rather than as a deliberate limit.
   */
  const paintable = useMemo(() => paintableWalls(model), [model]);

  const handlePick = useMemo(() => {
    if (!onPickWall) return undefined;
    return (e: ThreeEvent<MouseEvent>): void => {
      // Only the nearest hit matters; without this every wall behind it fires.
      e.stopPropagation();
      // Releasing an orbit is not a pick, whatever the cursor is over.
      if (wasClick && !wasClick()) return;
      onPickWall(wallAtPoint(model, e.point, 1.5, paintable));
    };
  }, [model, onPickWall, paintable, wasClick]);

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

  const paintedMeshes = useMemo(() => {
    const all = visible.length === model.levels.length;
    const entries = all
      ? Object.entries(built.finishes).map(([id, g]) => ({ key: id, finish: id, geometry: g }))
      : visible.flatMap((lvl) =>
          Object.entries(built.finishesByLevel[lvl] ?? {}).map(([id, g]) => ({
            key: `${lvl}:${id}`,
            finish: id,
            geometry: g,
          })),
        );
    return entries.flatMap((e) => {
      const material = finishMaterialFor(e.finish);
      return material ? [{ ...e, material }] : [];
    });
  }, [built, visible, model.levels.length]);

  useEffect(() => {
    onStats?.({
      wallCount: built.wallCount,
      meshCount:
        shown.length +
        floorMeshes.length +
        featureMeshes.length +
        glazingMeshes.length +
        paintedMeshes.length +
        (features.footings ? 1 : 0) +
        (features.driveway ? 1 : 0) +
        (features.grade ? 1 : 0) +
        (showRoof && features.roof ? 1 : 0),
    });
  }, [
    built.wallCount,
    shown.length,
    paintedMeshes.length,
    floorMeshes.length,
    featureMeshes.length,
    glazingMeshes.length,
    showRoof,
    features.roof,
    features.driveway,
    features.grade,
    features.footings,
    features.footingLevel,
    onStats,
  ]);

  useEffect(() => {
    return () => {
      for (const group of [features.decks, features.railings, features.stairs]) {
        for (const g of Object.values(group)) g.dispose();
      }
      features.footings?.dispose();
      features.roof?.dispose();
      features.driveway?.dispose();
      features.grade?.dispose();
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
      for (const g of Object.values(built.finishes)) g.dispose();
      for (const byFinish of Object.values(built.finishesByLevel)) {
        for (const g of Object.values(byFinish)) g.dispose();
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
        /*
         * The structural slab is CONCRETE; the room finishes sit on top of it.
         *
         * It used to carry the wood-laminate material, which was invisible
         * while the slab edge was buried in the ground pad. Lifting the house
         * onto its footings exposed that edge all the way round the building,
         * and a 6" band of wood laminate at the base of a concrete foundation
         * is the wrong read. Rooms whose finish region traced successfully get
         * their own plate over this; the rest now show the slab, which is an
         * honest answer for a room whose finish was never established.
         */
        <mesh
          key={`floor-${id}`}
          name={`floor-${id}`}
          geometry={geometry}
          material={materials.floorConcrete}
          receiveShadow
        />
      ))}
      {visible.flatMap((id) =>
        Object.entries(floors.finishes[id] ?? {}).map(([mat, geometry]) => (
          <mesh
            key={`finish-${id}-${mat}`}
            name={`floorfinish-${id}-${mat}`}
            geometry={geometry}
            material={materials[mat as keyof typeof materials]}
            receiveShadow
          />
        )),
      )}
      {/* The building's own base: shown with the level it carries, so
          isolating the upper floor does not leave footings hanging. */}
      {visible.includes(features.footingLevel) && features.footings && (
        <mesh
          name="footings"
          geometry={features.footings}
          material={materials.foundation}
          receiveShadow
        />
      )}
      {showRoof && features.roof && (
        <mesh
          name="roof"
          geometry={features.roof}
          material={roofMaterial}
          castShadow
          receiveShadow
        />
      )}
      {/* Site paving and the fill beneath it, shown with the level it meets. */}
      {visible.includes(features.drivewayLevel) && features.grade && (
        <mesh name="grade" geometry={features.grade} material={materials.grade} receiveShadow />
      )}
      {visible.includes(features.drivewayLevel) && features.driveway && (
        <mesh
          name="driveway"
          geometry={features.driveway}
          material={materials.paving}
          receiveShadow
        />
      )}
      {glazingMeshes.map(({ key, geometry, mat }) => (
        <mesh
          key={key}
          name={key}
          geometry={geometry}
          material={materials[mat]}
          castShadow={mat === "frame"}
          receiveShadow={mat === "frame"}
        />
      ))}
      {featureMeshes.map(({ key, geometry, mat }) => (
        <mesh
          key={key}
          name={key}
          geometry={geometry}
          material={materials[mat]}
          castShadow
          receiveShadow
        />
      ))}
      {/* Walls the viewer has painted. Materials are shared and cached, so a
          finish used on twenty walls still costs one texture. */}
      {paintedMeshes.map(({ key, geometry, material }) => (
        <mesh
          key={key}
          name={`painted-${key}`}
          geometry={geometry}
          material={material}
          onClick={handlePick}
          castShadow
          receiveShadow
        />
      ))}
      {shown.map(({ key, group, geometry }) =>
        geometry ? (
          <mesh
            key={key}
            name={`wall-${key}`}
            geometry={geometry}
            material={materials[MATERIAL_OF[group]]}
            onClick={handlePick}
            castShadow
            receiveShadow
          />
        ) : null,
      )}
    </group>
  );
}
