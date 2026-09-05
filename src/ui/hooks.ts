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
