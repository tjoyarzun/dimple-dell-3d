import { useCallback, useEffect, useState } from "react";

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
      typeof window.matchMedia === "function" ? window.matchMedia("(pointer: fine)").matches : true;
    setSupported(hasPointerLock && finePointer);
  }, []);

  return supported;
}

/**
 * Is the app running inside an iframe?
 *
 * Softens the layout for the embed on oyarzun.com, where the frame is smaller
 * than a full window: the control panel starts collapsed there, so a visitor
 * arriving at the page sees the house rather than a card of switches over it.
 * Reading `window.top` cross-origin throws, and that throw is itself the
 * answer.
 *
 * Read once at first render rather than in an effect. It cannot change for the
 * life of the document, and a value that arrives one frame late is no use for
 * deciding a component's INITIAL state — which was the whole reason this hook
 * sat implemented and unused. The app is client-only (see `CLAUDE.md`), so
 * there is no server render to guard against.
 */
export function useEmbedded(): boolean {
  const [embedded] = useState(() => {
    try {
      return window.self !== window.top;
    } catch {
      return true;
    }
  });
  return embedded;
}

/**
 * Presentation mode: the model, full screen, nothing else.
 *
 * For casting to a television, where every control is both unreadable and
 * unusable — nobody is going to drag a sun slider from the sofa. It also
 * removes the letterboxing, since the canvas already fills its container and
 * the chrome was the only thing taking space off it.
 *
 * Two things happen together, and they are separate mechanisms:
 *   - the UI hides, which is just React state;
 *   - the browser goes fullscreen, which needs a user gesture and can be
 *     refused, so it is requested but never assumed.
 *
 * `?present` enters it on load, which is what makes it castable: a TV's browser
 * or a cast target opens a URL and cannot click anything.
 */
export function usePresentMode(): {
  present: boolean;
  toggle: () => void;
  exit: () => void;
} {
  const [present, setPresent] = useState(
    () =>
      typeof window !== "undefined" && new URLSearchParams(window.location.search).has("present"),
  );

  // Leaving fullscreen by any route — Esc, the browser's own UI, the OS —
  // must bring the controls back, or the app looks broken with no way out.
  useEffect(() => {
    const onChange = (): void => {
      if (!document.fullscreenElement) setPresent(false);
    };
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  const toggle = useCallback(() => {
    setPresent((was) => {
      const next = !was;
      // Requested, not assumed: fullscreen needs a gesture and can be denied,
      // and presentation mode is still worth having without it.
      if (next) void document.documentElement.requestFullscreen?.().catch(() => {});
      else if (document.fullscreenElement) void document.exitFullscreen?.().catch(() => {});
      return next;
    });
  }, []);

  const exit = useCallback(() => {
    setPresent(false);
    if (document.fullscreenElement) void document.exitFullscreen?.().catch(() => {});
  }, []);

  return { present, toggle, exit };
}
