import { useEffect, useState } from "react";

/**
 * Respects the viewer's reduced-motion setting.
 *
 * The highest-value accessibility control in this app: 3D camera motion causes
 * real vestibular symptoms. When set, orbit damping and camera transitions are
 * disabled rather than merely shortened.
 */
export function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => {
    if (typeof window === "undefined" || !window.matchMedia) return false;
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  });

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = (e: MediaQueryListEvent): void => setReduced(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  return reduced;
}

/**
 * Is WebGL2 available? Without it the Canvas renders nothing and throws no
 * useful error, so the app shows the room list and an explanation instead of a
 * blank rectangle.
 */
export function useWebGL2Support(): boolean | null {
  const [supported, setSupported] = useState<boolean | null>(null);

  useEffect(() => {
    try {
      const canvas = document.createElement("canvas");
      setSupported(Boolean(canvas.getContext("webgl2")));
    } catch {
      setSupported(false);
    }
  }, []);

  return supported;
}

/** `?debug` in the URL turns on the perf overlay. */
export function useDebugFlag(): boolean {
  return typeof window !== "undefined" && new URLSearchParams(window.location.search).has("debug");
}

/**
 * Can this device drive the first-person walkthrough?
 *
 * The gate is Pointer Lock, not screen width. Walk mode is mouse-look: it
 * captures the cursor and turns raw mouse deltas into camera rotation. A touch
 * screen has no cursor to capture, so the mode does not degrade on a phone — it
 * simply does nothing, leaving a canvas that looks broken.
 *
 * Two conditions, both required:
 *   - `requestPointerLock` exists. iOS Safari has no Pointer Lock at all.
 *   - The primary input is fine (a mouse or trackpad). Android Chrome DOES
 *     expose `requestPointerLock`, so the API check alone would offer walk mode
 *     on a phone that cannot use it.
 *
 * Orbit mode needs neither and is left enabled everywhere: OrbitControls
 * handles touch natively (one finger rotates, two pinch and pan).
 */
export function useWalkSupported(): boolean {
  const [supported, setSupported] = useState(true);

  useEffect(() => {
    const hasPointerLock = typeof document.body.requestPointerLock === "function";
    const finePointer =
      typeof window.matchMedia === "function"
        ? window.matchMedia("(pointer: fine)").matches
        : true;
    setSupported(hasPointerLock && finePointer);
  }, []);

  return supported;
}

/**
 * Is the app running inside an iframe?
 *
 * Only used to soften the layout for the embed on oyarzun.com, where the frame
 * is smaller than a full window. Reading `window.top` cross-origin throws, and
 * that throw is itself the answer.
 */
export function useEmbedded(): boolean {
  const [embedded, setEmbedded] = useState(false);
  useEffect(() => {
    try {
      setEmbedded(window.self !== window.top);
    } catch {
      setEmbedded(true);
    }
  }, []);
  return embedded;
}
