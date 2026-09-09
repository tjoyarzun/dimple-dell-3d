import { useMemo } from "react";

export interface LightingProps {
  /**
   * Compass bearing of the sun, degrees clockwise from PLAN north:
   * 0 north, 90 east, 180 south, 270 west.
   */
  azimuth: number;
  /** Height of the sun above the horizon, degrees. */
  elevation: number;
  /** Radius the shadow camera must cover, in feet. */
  extent: number;
}

/**
 * Compass bearing and altitude to a position in the scene.
 *
 * ## The north-south axis was mirrored, against this file's own doc comment
 *
 * The Z term was `+cos(az)`, which put azimuth 0 in the SOUTH and azimuth 180
 * in the NORTH — the exact opposite of the "180 is due south" above it. The
 * east-west axis was right, which is why nothing looked obviously broken: the
 * sun rose and set on the correct sides and only the seasonal, north-south
 * half of its motion was inverted. That is precisely the half a solar study is
 * for, so it had to be fixed before the study could mean anything.
 *
 * North is -Z in this scene (`geometry/coords.ts` explains why), so the sun's
 * horizontal direction is `east * sin(az)` and `north * cos(az)`, giving
 * `X = +sin(az)` and `Z = -cos(az)`.
 *
 * The old default of 35 rendered as a south-east sun under the broken sign,
 * which is what the "145 put the sun behind it" note in `App.tsx` was reacting
 * to. Corrected, that same light is azimuth 145 — and the default now comes
 * from a date and a time instead.
 */
export function sunVector(
  azimuthDeg: number,
  elevationDeg: number,
  distance: number,
): [number, number, number] {
  const az = (azimuthDeg * Math.PI) / 180;
  const el = (elevationDeg * Math.PI) / 180;
  return [
    distance * Math.cos(el) * Math.sin(az),
    distance * Math.sin(el),
    -distance * Math.cos(el) * Math.cos(az),
  ];
}

export function Lighting({ azimuth, elevation, extent }: LightingProps) {
  const sun = useMemo<[number, number, number]>(
    () => sunVector(azimuth, elevation, Math.max(extent * 1.5, 60)),
    [azimuth, elevation, extent],
  );

  // Warmer and dimmer as the sun drops, the way late light actually behaves.
  const warmth = Math.max(0, Math.min(1, elevation / 45));
  const colour = `hsl(${38 - warmth * 8}, ${60 - warmth * 45}%, ${72 + warmth * 22}%)`;
  /*
   * Softer sun than before. With the sky doing more of the work, a hard sun
   * only crushes the highlights on pale surfaces.
   *
   * And at or below the horizon there is no sun at all — 6pm in December is
   * genuinely dark here, and the honest answer to "will the deck still catch
   * the light" is sometimes no. The hemisphere light stays on, so the scene
   * goes flat and dim rather than black; the readout says the sun is down.
   * Zeroing the intensity rather than moving the light underground, which
   * would leak up through the geometry and light the wrong faces.
   */
  const intensity = elevation <= 0 ? 0 : 0.45 + warmth * 1.05;

  return (
    <>
      {/*
        There is deliberately NO <Sky> here. `Backdrop` paints the sky.

        This is where three attempts at the backdrop went to die, and the reason
        is worth keeping: drei's <Sky> is a BackSide box at scale 1000 whose
        material sets `depthWrite: false`. The backdrop dome is also BackSide
        with `depthWrite: false`, and carries `renderOrder: -1` so it cannot
        occlude the building — so it draws FIRST, neither mesh writes depth,
        and the Sky therefore painted straight over it. Every frame. Silently.

        That defeated an equirectangular `scene.background`, a cube render
        target, and the dome, because the failure was never in any of them. If a
        sky ever needs to come back, the backdrop has to go with it — two things
        drawing a sky means whichever draws last wins, and that is a coin toss
        settled by a render order nobody is looking at.
      */}
      {/*
        Sky and bounce, raised hard.
        
        The old 0.55 left shadowed faces almost black, which is what made the
        model read as murky. Real daylight fills shade from the whole sky dome,
        and a pale ground bounces a lot back up; 1.15 with a much lighter ground
        term is closer to that, and it is what lets the sun be gentler.
      */}
      <hemisphereLight args={["#dceaf6", "#cdc9bd", 1.15]} />
      <directionalLight
        position={sun}
        intensity={intensity}
        color={colour}
        castShadow
        shadow-mapSize={[4096, 4096]}
        /*
         * normalBias is the fix for the acne, and it was simply missing.
         *
         * A depth bias alone offsets along the light ray, which does nothing for
         * a surface seen at a grazing angle — exactly the case for wall tops and
         * the underside of the roof, where the shadow map was breaking up into
         * dark sawtooth bands. normalBias offsets along the SURFACE NORMAL
         * instead, which is what those faces need. It is in world units, so 0.06
         * is under an inch: enough to clear the texel, small enough not to
         * detach a shadow from what casts it.
         *
         * With it doing the work, the depth bias can come back nearly to zero,
         * which stops thin things like the 0.5 ft slabs losing their contact
         * shadow.
         */
        shadow-normalBias={0.06}
        shadow-bias={-0.00008}
        shadow-camera-near={1}
        shadow-camera-far={extent * 4}
        shadow-camera-left={-extent}
        shadow-camera-right={extent}
        shadow-camera-top={extent}
        shadow-camera-bottom={-extent}
      />
    </>
  );
}
