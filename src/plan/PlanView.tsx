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
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type WheelEvent as ReactWheelEvent,
} from "react";
import type { HouseModel, Point } from "../model/schema";
import { frameToPage } from "../geometry/coords";
import { planProjection, type PlanProjection } from "./projection";
import { outline } from "./outline";
import { closeSeams, withoutStairs } from "../geometry/buildFeatures";
import { formatFeetInches } from "../model/format";

export interface PlanViewProps {
  model: HouseModel;
  /** Which level to draw. */
  level: string;
  showPlanDimensions: boolean;
  /**
   * Show derived AREAS. Room names are shown regardless: a name is a label, not
   * a measurement, and without them you cannot tell which room you are
   * dragging a sofa into.
   */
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
  children?: (proj: PlanProjection, zoom: number) => React.ReactNode;
}

/** Zoom limits. 1 fits the whole plan; 10 puts a doorway across the panel. */
const MIN_ZOOM = 1;
const MAX_ZOOM = 10;

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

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
  }, [model, level, proj]);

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
  /*
   * The deck exactly as the 3D view builds it — seams closed, stair openings
   * cut — so a piece placed inside this outline stands on deck in 3D.
   */
  const deck = useMemo(
    () => (slab ? withoutStairs(closeSeams(slab.deck), model, slab.elevation) : []),
    [model, slab],
  );
  const deckEdge = useMemo(
    () =>
      outline(deck)
        .map(
          ([x0, y0, x1, y1]) =>
            `M${proj.toSvg([x0, y0]).join(",")}L${proj.toSvg([x1, y1]).join(",")}`,
        )
        .join(""),
    [deck, proj],
  );

  /*
   * Zoom and pan, by narrowing the viewBox.
   *
   * Placing a nightstand against a wall on a plan that fits a 74 ft building
   * into a 30 rem panel is guesswork — one screen pixel is about two inches.
   *
   * Done through the viewBox rather than a CSS transform on purpose: the
   * furniture drag converts pointer positions with `getScreenCTM`, which
   * already accounts for the viewBox, so dragging keeps working at any zoom
   * without touching that code at all.
   */
  const [zoom, setZoom] = useState(1);
  const [centre, setCentre] = useState<[number, number]>([proj.width / 2, proj.height / 2]);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const pan = useRef<{ id: number; from: [number, number]; centre: [number, number] } | null>(null);

  // A new level is a new drawing; carrying the old framing over is disorienting.
  useEffect(() => {
    setZoom(1);
    setCentre([proj.width / 2, proj.height / 2]);
  }, [level, proj.width, proj.height]);

  const view = useMemo(() => {
    const w = proj.width / zoom;
    const h = proj.height / zoom;
    // Keep the window over the drawing, so you cannot pan into empty space.
    const cx = clamp(centre[0], w / 2, proj.width - w / 2);
    const cy = clamp(centre[1], h / 2, proj.height - h / 2);
    return { x: cx - w / 2, y: cy - h / 2, w, h };
  }, [proj.width, proj.height, zoom, centre]);

  /** Pointer position in the SVG's own units. */
  const svgAt = useCallback((clientX: number, clientY: number): [number, number] | null => {
    const svg = svgRef.current;
    if (!svg) return null;
    const pt = svg.createSVGPoint();
    pt.x = clientX;
    pt.y = clientY;
    const ctm = svg.getScreenCTM();
    if (!ctm) return null;
    const local = pt.matrixTransform(ctm.inverse());
    return [local.x, local.y];
  }, []);

  const onWheel = useCallback(
    (e: ReactWheelEvent<SVGSVGElement>) => {
      e.preventDefault();
      const at = svgAt(e.clientX, e.clientY);
      const next = clamp(zoom * Math.exp(-e.deltaY * 0.0018), MIN_ZOOM, MAX_ZOOM);
      if (next === zoom) return;
      if (!at) {
        setZoom(next);
        return;
      }
      /*
       * Zoom about the cursor: keep whatever is under the pointer under it.
       * Zooming about the centre instead makes you chase the thing you are
       * trying to look at across the panel.
       */
      setCentre(([cx, cy]) => [
        at[0] + (cx - at[0]) * (zoom / next),
        at[1] + (cy - at[1]) * (zoom / next),
      ]);
      setZoom(next);
    },
    [svgAt, zoom],
  );

  const onPanDown = useCallback(
    (e: ReactPointerEvent<SVGRectElement>) => {
      // Only the background pans; a piece stops propagation before this.
      const at = svgAt(e.clientX, e.clientY);
      if (!at) return;
      pan.current = { id: e.pointerId, from: at, centre };
      (e.target as Element).setPointerCapture?.(e.pointerId);
    },
    [svgAt, centre],
  );

  const onPanMove = useCallback(
    (e: ReactPointerEvent<SVGRectElement>) => {
      const p = pan.current;
      if (!p) return;
      const at = svgAt(e.clientX, e.clientY);
      if (!at) return;
      setCentre([p.centre[0] - (at[0] - p.from[0]), p.centre[1] - (at[1] - p.from[1])]);
    },
    [svgAt],
  );

  const endPan = useCallback((e: ReactPointerEvent<SVGRectElement>) => {
    pan.current = null;
    (e.target as Element).releasePointerCapture?.(e.pointerId);
  }, []);

  // Annotation keeps a constant SIZE ON SCREEN, so zooming in shows more of the
  // drawing rather than simply magnifying the labels.
  const k = 1 / zoom;

  /** Zoom about the panel centre, for the buttons. */
  const nudgeZoom = (factor: number): void => setZoom((z) => clamp(z * factor, MIN_ZOOM, MAX_ZOOM));

  const reset = (): void => {
    setZoom(1);
    setCentre([proj.width / 2, proj.height / 2]);
  };

  return (
    <div className={`relative ${className ?? ""}`}>
      {/*
        Zoom controls sit over the drawing rather than in the panel header.
        Keeping the state here means the header need not know about it, and a
        plan that can be zoomed should say so where you are already looking.
      */}
      <div className="pointer-events-none absolute right-2 top-2 z-10 flex flex-col items-end gap-1">
        <div className="pointer-events-auto flex items-center gap-0.5 rounded-full border border-black/5 bg-white/85 p-0.5 shadow-sm backdrop-blur">
          <button
            type="button"
            onClick={() => nudgeZoom(1 / 1.6)}
            disabled={zoom <= MIN_ZOOM + 1e-6}
            title="Zoom out"
            className="rounded-full px-2 py-0.5 text-sm leading-none text-neutral-700 transition hover:bg-neutral-500/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900 disabled:opacity-30"
          >
            &minus;<span className="sr-only">Zoom out</span>
          </button>
          <button
            type="button"
            onClick={reset}
            title="Fit the whole plan"
            className="rounded-full px-1.5 py-0.5 text-[10px] tabular-nums text-neutral-500 transition hover:bg-neutral-500/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900"
          >
            {zoom < 1.05 ? "Fit" : `${zoom.toFixed(1)}×`}
          </button>
          <button
            type="button"
            onClick={() => nudgeZoom(1.6)}
            disabled={zoom >= MAX_ZOOM - 1e-6}
            title="Zoom in"
            className="rounded-full px-2 py-0.5 text-sm leading-none text-neutral-700 transition hover:bg-neutral-500/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900 disabled:opacity-30"
          >
            +<span className="sr-only">Zoom in</span>
          </button>
        </div>
        {zoom > 1.05 && (
          <span className="rounded-full bg-neutral-900/60 px-2 py-0.5 text-[10px] text-white/90">
            drag the background to pan
          </span>
        )}
      </div>

      <svg
        ref={svgRef}
        viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
        className="h-full w-full"
        onWheel={onWheel}
        style={{ touchAction: "none" }}
        role="img"
        aria-label={`Plan of ${slab?.name ?? level} with measurements`}
      >
        {/*
        A background that catches a drag to pan. Must be first so everything
        else draws over it, and it covers the WHOLE drawing rather than the
        current window so panning does not run off its own edge.
      */}
        <rect
          x={-proj.width}
          y={-proj.height}
          width={proj.width * 3}
          height={proj.height * 3}
          fill="transparent"
          onPointerDown={onPanDown}
          onPointerMove={onPanMove}
          onPointerUp={endPan}
          onPointerCancel={endPan}
          style={{ cursor: zoom > 1 ? "grab" : "default" }}
        />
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

        {/* Deck, with its edge drawn so furniture can be placed to it. */}
        {deck.map(([x, y, w, h], i) => (
          <polygon
            key={`k${i}`}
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
            className="fill-amber-100/80"
          />
        ))}
        <path d={deckEdge} fill="none" strokeWidth={0.1 * k} className="stroke-amber-700" />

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
        {children?.(proj, zoom)}

        {dims.map((d) => (
          <g key={d.key} className="stroke-sky-800 text-sky-900">
            {/* Extension lines, from the measured point out to the dimension line. */}
            <line
              x1={d.a[0]}
              y1={d.a[1]}
              x2={d.la[0]}
              y2={d.la[1]}
              strokeWidth={0.06 * k}
              opacity={0.5}
            />
            <line
              x1={d.b[0]}
              y1={d.b[1]}
              x2={d.lb[0]}
              y2={d.lb[1]}
              strokeWidth={0.06 * k}
              opacity={0.5}
            />
            <line x1={d.la[0]} y1={d.la[1]} x2={d.lb[0]} y2={d.lb[1]} strokeWidth={0.08 * k} />
            {[d.la, d.lb].map((p, i) => (
              <circle
                key={i}
                cx={p[0]}
                cy={p[1]}
                r={0.14 * k}
                className="fill-sky-800 stroke-none"
              />
            ))}
            <text
              x={d.mid[0]}
              y={d.mid[1] - 0.35}
              transform={`rotate(${d.angle} ${d.mid[0]} ${d.mid[1]})`}
              textAnchor="middle"
              fontSize={1.25 * k}
              className="fill-sky-900 stroke-none [paint-order:stroke]"
              stroke="white"
              strokeWidth={0.35 * k}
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
              fontSize={1.3 * k}
              className="fill-neutral-700 stroke-none [paint-order:stroke]"
              stroke="white"
              strokeWidth={0.4 * k}
            >
              {r.label}
            </text>
            {showDerived && (
              <text
                x={r.at[0]}
                y={r.at[1] + 1.6}
                textAnchor="middle"
                fontSize={1.1 * k}
                className="fill-neutral-500 stroke-none [paint-order:stroke]"
                stroke="white"
                strokeWidth={0.4 * k}
              >
                {/* `~` marks a derived number. The plan never states a room area. */}~
                {Math.round(r.areaSF)} SF
              </text>
            )}
          </g>
        ))}
      </svg>
    </div>
  );
}

export { formatFeetInches };
