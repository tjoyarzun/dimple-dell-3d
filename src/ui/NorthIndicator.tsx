/**
 * Which way is north, and where the sun is relative to it.
 *
 * There was no north indicator at all, which made every shadow unverifiable:
 * the building sits about 70° off north — three blocks at 69.7°, 80° and 10.2°
 * per `agent-docs/extraction.md` — so nobody can read the orientation off the
 * massing. A solar study without a compass is a picture.
 *
 * An SVG overlay rather than 3D geometry. It has to stay legible at every
 * camera angle and never be occluded by the roof, which is the definition of
 * screen-space furniture, and it costs nothing against a 25-draw-call budget.
 *
 * ## Why the dial is turned imperatively
 *
 * The card has to counter-rotate as you orbit, and the camera's bearing
 * changes every frame of a drag. Reporting it up as React state would be a
 * re-render of the whole viewer per frame — the one thing not to add to a
 * 60 fps scene. So `CameraBearing`, which lives inside the Canvas, writes the
 * rotation straight onto this `<g>` through a shared ref. React renders the
 * dial once; three.js turns it.
 *
 * ⚠️ It points at the DRAWING's north. `scene/solar.ts` records why that is
 * assumed rather than measured to be true north, and the tooltip says so, so
 * the claim on screen is never stronger than the one in the code.
 */
import type { RefObject } from "react";
import { compassLabel } from "../scene/solar";

export interface NorthIndicatorProps {
  /** Turned by `CameraBearing` from inside the Canvas. */
  dialRef: RefObject<SVGGElement>;
  /** Sun bearing in plan degrees, or null when it is below the horizon. */
  sunBearingDeg: number | null;
  /** True while the offset from drawing north to true north is an assumption. */
  northAssumed: boolean;
}

const R = 21;

/** Plan bearing to a point on the dial. 0 is up; clockwise, like a compass. */
function at(bearingDeg: number, r: number): [number, number] {
  const a = (bearingDeg * Math.PI) / 180;
  return [Math.sin(a) * r, -Math.cos(a) * r];
}

export function NorthIndicator({ dialRef, sunBearingDeg, northAssumed }: NorthIndicatorProps) {
  const [nx, ny] = at(0, R - 6);
  const [tx, ty] = at(0, R - 1.5);
  const sun = sunBearingDeg === null ? null : at(sunBearingDeg, R - 6);

  return (
    <div
      className="pointer-events-auto absolute left-1/2 top-4 z-10 -translate-x-1/2 rounded-full border border-black/5 bg-white/70 shadow-lg backdrop-blur-md"
      title={
        northAssumed
          ? "The DRAWING's north. Nothing in the plan set records whether that is true north — see src/scene/solar.ts."
          : "True north"
      }
    >
      <svg
        width={R * 2 + 10}
        height={R * 2 + 10}
        viewBox={`${-R - 5} ${-R - 5} ${R * 2 + 10} ${R * 2 + 10}`}
        role="img"
        aria-label={
          sunBearingDeg === null
            ? "Compass. The sun is below the horizon."
            : `Compass. The sun is to the ${compassLabel(sunBearingDeg)}, ${Math.round(sunBearingDeg)} degrees.`
        }
      >
        <g ref={dialRef}>
          {/* The sun first, so the north needle draws over it where they meet. */}
          {sun && (
            <>
              <line
                x1={0}
                y1={0}
                x2={sun[0]}
                y2={sun[1]}
                className="stroke-amber-500"
                strokeWidth={3}
                strokeLinecap="round"
              />
              <circle cx={sun[0]} cy={sun[1]} r={3.2} className="fill-amber-500" />
            </>
          )}
          <line
            x1={0}
            y1={0}
            x2={nx}
            y2={ny}
            className="stroke-neutral-800"
            strokeWidth={1.6}
            strokeLinecap="round"
          />
          {/* Rotates with the card, the way a compass card's letters do. */}
          <text
            x={tx}
            y={ty}
            textAnchor="middle"
            dominantBaseline="central"
            fontSize={8.5}
            className="fill-neutral-900 font-semibold"
          >
            N
          </text>
        </g>
        <circle r={1.8} className="fill-neutral-800" />
      </svg>
    </div>
  );
}
