import { useMemo } from "react";

export interface LightingProps {
  /** Compass direction of the sun, degrees. 180 is due south. */
  azimuth: number;
  /** Height of the sun above the horizon, degrees. */
  elevation: number;
  /** Radius the shadow camera must cover, in feet. */
  extent: number;
}

export function Lighting({ azimuth, elevation, extent }: LightingProps) {
  const sun = useMemo<[number, number, number]>(() => {
    const az = (azimuth * Math.PI) / 180;
    const el = (elevation * Math.PI) / 180;
    const d = Math.max(extent * 1.5, 60);
    return [d * Math.cos(el) * Math.sin(az), d * Math.sin(el), d * Math.cos(el) * Math.cos(az)];
  }, [azimuth, elevation, extent]);

  // Warmer and dimmer as the sun drops, the way late light actually behaves.
  const warmth = Math.max(0, Math.min(1, elevation / 45));
  const colour = `hsl(${38 - warmth * 8}, ${60 - warmth * 45}%, ${72 + warmth * 22}%)`;
  // Softer sun than before. With the sky doing more of the work, a hard sun
  // only crushes the highlights on pale surfaces.
  const intensity = 0.45 + warmth * 1.05;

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
