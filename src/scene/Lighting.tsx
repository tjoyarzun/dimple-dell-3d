import { Sky } from "@react-three/drei";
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
  const intensity = 0.6 + warmth * 1.7;

  return (
    <>
      <Sky sunPosition={sun} turbidity={6} rayleigh={1.4} mieCoefficient={0.006} />
      <hemisphereLight args={["#cfe0ef", "#6d6a60", 0.55]} />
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
