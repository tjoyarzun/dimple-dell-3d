/**
 * A drawn plan of one level: walls, rooms, and measurements.
 *
 * SVG rather than WebGL text. 178 labels as troika meshes would cost a
 * dependency and stay blurry at grazing angles; in SVG they are crisp at any
 * zoom, hit-testable for free, and cost nothing to add.
 *
 * Measurements come from two sources and are deliberately styled apart:
 *
 *   PLAN     the architect's own DIMENSION entities. Exact, and the numbers the
 *            house is built to. Solid line, dark, with the tick marks a drawing
 *            uses.
 *   DERIVED  computed from the extracted geometry — room areas, wall lengths.
 *            Complete where the plan is silent, but only as good as the
 *            extraction, so it is dashed, lighter, and prefixed `~`.
 *
 * Never let the two look alike. The whole point of showing both is that you can
 * tell at a glance which number you are trusting.
 */
import { useMemo } from "react";
import type { HouseModel, Point } from "../model/schema";
import { frameToPage } from "../geometry/coords";
import { planProjection, type PlanProjection } from "./projection";
import { formatFeetInches } from "../model/format";

export interface PlanViewProps {
  model: HouseModel;
  /** Which level to draw. */
  level: string;
  showPlanDimensions: boolean;
  showDerived: boolean;
  /** Hide plan dimensions shorter than this; the short ones crowd the drawing. */
  minDimensionFt?: number;
  className?: string;
  /**
   * Overlay content, given the projection so it lands in the same coordinate
   * space as the walls and dimensions. A render prop rather than plain children
   * because the furniture layer has to convert pointer positions to plan feet
   * with exactly this projection — sharing it any other way invites drift.
   */
  children?: (proj: PlanProjection) => React.ReactNode;
}

/** Sum of a region's rectangles, square feet. */
export function regionArea(rects: readonly (readonly [number, number, number, number])[]): number {
  return rects.reduce((sum, [, , w, h]) => sum + w * h, 0);
}

export function PlanView({
  model,
  level,
  showPlanDimensions,
  showDerived,
  minDimensionFt = 2,
  className,
  children,
}: PlanViewProps) {
  const proj = useMemo(() => planProjection(model), [model]);

  const walls = useMemo(() => {
    const byFrame = new Map(model.frames.map((f) => [f.id, f]));
    return model.walls
      .filter((w) => w.level === level)
      .flatMap((w) => {
        const frame = byFrame.get(w.frame);
        if (!frame) return [];
        const a = proj.toSvg(frameToPage(w.start, frame));
        const b = proj.toSvg(frameToPage(w.end, frame));
        return [{ id: w.id, a, b, thickness: w.thickness }];
      });
  }, [model, level, proj]);

  const rooms = useMemo(() => {
    if (!showDerived) return [];
    // One label per REGION, not per room: Entry / Living / Kitchen share a
    // region here because they are one open-plan space, and three stacked
    // labels on the same floor would be worse than one.
    const byRegion = new Map<number, { names: string[]; areaSF: number; at: Point }>();
    for (const room of model.rooms) {
      if (room.level !== level || room.regionIndex === null || !room.labelAt) continue;
      const rects = model.roomRegions[room.regionIndex];
      if (!rects) continue;
      const entry = byRegion.get(room.regionIndex);
      if (entry) entry.names.push(room.name);
      else
        byRegion.set(room.regionIndex, {
          names: [room.name],
          areaSF: regionArea(rects),
          at: room.labelAt,
        });
    }
    return [...byRegion.entries()].map(([index, r]) => ({
      index,
      label: r.names.join(" / "),
      areaSF: r.areaSF,
      at: proj.toSvg(r.at),
    }));
  }, [model, level, proj, showDerived]);

  const dims = useMemo(() => {
    if (!showPlanDimensions) return [];
    return model.dimensions
      .filter((d) => d.level === level && d.valueFt >= minDimensionFt)
      .map((d) => {
        const a = proj.toSvg(d.a);
        const b = proj.toSvg(d.b);
        // The dimension line runs parallel to a-b through the text position, so
        // it sits off the building the way the sheet draws it.
        const anchor = d.textAt ? proj.toSvg(d.textAt) : null;
        let la = a;
        let lb = b;
        if (anchor) {
          const dx = b[0] - a[0];
          const dy = b[1] - a[1];
          const len = Math.hypot(dx, dy) || 1;
          const ux = dx / len;
          const uy = dy / len;
          const proj1 = (a[0] - anchor[0]) * ux + (a[1] - anchor[1]) * uy;
          const proj2 = (b[0] - anchor[0]) * ux + (b[1] - anchor[1]) * uy;
          la = [anchor[0] + ux * proj1, anchor[1] + uy * proj1];
          lb = [anchor[0] + ux * proj2, anchor[1] + uy * proj2];
        }
        const mid: [number, number] = anchor ?? [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        const angle = (Math.atan2(lb[1] - la[1], lb[0] - la[0]) * 180) / Math.PI;
        return {
          key: `${d.a.join()}-${d.b.join()}-${d.label}`,
          a,
          b,
          la,
          lb,
          mid,
          // Keep text upright: a label rotated past vertical reads upside down.
          angle: angle > 90 || angle < -90 ? angle + 180 : angle,
          label: d.label,
          overridden: d.overridden,
        };
      });
  }, [model, level, proj, showPlanDimensions, minDimensionFt]);

  const slab = model.levels.find((l) => l.id === level);

  return (
    <svg
      viewBox={proj.viewBox}
      className={className}
      role="img"
      aria-label={`Plan of ${slab?.name ?? level} with measurements`}
    >
      {/*
        Floor area, so rooms read as enclosed rather than as loose lines.

        POLYGONS, not <rect>. The slab rectangles are axis-aligned in PLAN
        coordinates, but the projection un-rotates the building by ~70 degrees,
        which turns each one into a diamond on the page. Drawing a <rect> from
        two opposite corners then produced the diagonal's bounding box — a
        different shape, a different size, in the wrong place. One 1'-6" x 2'-3"
        rect came out as 2'-8" x 0'-8", and all ~150 of them were wrong, which
        is what made the floor fill disagree with the walls and dimensions.
      */}
      {slab?.slab.map(([x, y, w, h], i) => (
        <polygon
          key={`s${i}`}
          points={(
            [
              [x, y],
              [x + w, y],
              [x + w, y + h],
              [x, y + h],
            ] as [number, number][]
          )
            .map((c) => proj.toSvg(c).join(","))
            .join(" ")}
          className="fill-neutral-200/70"
        />
      ))}

      {/* Driveway, on the level it meets. Polygons for the same reason the slab
          is: the projection rotates, so a plan-aligned rect is a diamond here. */}
      {model.driveway.level === level &&
        model.driveway.rects.map(([x, y, w, h], i) => (
          <polygon
            key={`d${i}`}
            points={(
              [
                [x, y],
                [x + w, y],
                [x + w, y + h],
                [x, y + h],
              ] as [number, number][]
            )
              .map((c) => proj.toSvg(c).join(","))
              .join(" ")}
            className="fill-neutral-300/80"
          />
        ))}

      {walls.map((w) => (
        <line
          key={w.id}
          x1={w.a[0]}
          y1={w.a[1]}
          x2={w.b[0]}
          y2={w.b[1]}
          strokeWidth={Math.max(w.thickness, 0.25)}
          strokeLinecap="butt"
          className="stroke-neutral-800"
        />
      ))}

      {/* Anything the caller overlays — furniture, selection — sits above the
          shell but below the annotation, so labels stay readable. */}
      {children?.(proj)}

      {dims.map((d) => (
        <g key={d.key} className="stroke-sky-800 text-sky-900">
          {/* Extension lines, from the measured point out to the dimension line. */}
          <line
            x1={d.a[0]}
            y1={d.a[1]}
            x2={d.la[0]}
            y2={d.la[1]}
            strokeWidth={0.06}
            opacity={0.5}
          />
          <line
            x1={d.b[0]}
            y1={d.b[1]}
            x2={d.lb[0]}
            y2={d.lb[1]}
            strokeWidth={0.06}
            opacity={0.5}
          />
          <line x1={d.la[0]} y1={d.la[1]} x2={d.lb[0]} y2={d.lb[1]} strokeWidth={0.08} />
          {[d.la, d.lb].map((p, i) => (
            <circle key={i} cx={p[0]} cy={p[1]} r={0.14} className="fill-sky-800 stroke-none" />
          ))}
          <text
            x={d.mid[0]}
            y={d.mid[1] - 0.35}
            transform={`rotate(${d.angle} ${d.mid[0]} ${d.mid[1]})`}
            textAnchor="middle"
            fontSize={1.25}
            className="fill-sky-900 stroke-none [paint-order:stroke]"
            stroke="white"
            strokeWidth={0.35}
          >
            {d.label}
          </text>
        </g>
      ))}

      {rooms.map((r) => (
        <g key={r.index}>
          <text
            x={r.at[0]}
            y={r.at[1]}
            textAnchor="middle"
            fontSize={1.3}
            className="fill-neutral-700 stroke-none [paint-order:stroke]"
            stroke="white"
            strokeWidth={0.4}
          >
            {r.label}
          </text>
          <text
            x={r.at[0]}
            y={r.at[1] + 1.6}
            textAnchor="middle"
            fontSize={1.1}
            className="fill-neutral-500 stroke-none [paint-order:stroke]"
            stroke="white"
            strokeWidth={0.4}
          >
            {/* `~` marks a derived number. The plan never states a room area. */}~
            {Math.round(r.areaSF)} SF
          </text>
        </g>
      ))}
    </svg>
  );
}

export { formatFeetInches };
