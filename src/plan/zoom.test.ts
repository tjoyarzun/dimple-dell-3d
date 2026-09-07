/**
 * Zoom framing maths.
 *
 * The window into the drawing is a narrowed viewBox, and the two things that
 * matter are that it stays over the plan (so you cannot pan into blank space)
 * and that zooming about the cursor keeps the point under the cursor fixed —
 * without that you chase whatever you are trying to look at across the panel.
 *
 * The formulas are duplicated here rather than exported: they are three lines
 * inside a component, and a test that restates them still catches a sign error
 * or an inverted ratio, which is what actually goes wrong.
 */
import { describe, it, expect } from "vitest";

const MIN_ZOOM = 1;
const MAX_ZOOM = 10;
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

/** The visible window, as PlanView computes it. */
function windowFor(
  width: number,
  height: number,
  zoom: number,
  centre: [number, number],
): { x: number; y: number; w: number; h: number } {
  const w = width / zoom;
  const h = height / zoom;
  const cx = clamp(centre[0], w / 2, width - w / 2);
  const cy = clamp(centre[1], h / 2, height - h / 2);
  return { x: cx - w / 2, y: cy - h / 2, w, h };
}

/** Re-centring that keeps `at` fixed while zoom goes from `from` to `to`. */
function centreKeeping(
  at: [number, number],
  centre: [number, number],
  from: number,
  to: number,
): [number, number] {
  return [at[0] + (centre[0] - at[0]) * (from / to), at[1] + (centre[1] - at[1]) * (from / to)];
}

const W = 92;
const H = 88;

describe("plan zoom", () => {
  it("shows the whole drawing at 1x", () => {
    const v = windowFor(W, H, 1, [W / 2, H / 2]);
    expect(v).toEqual({ x: 0, y: 0, w: W, h: H });
  });

  it("never lets the window leave the drawing", () => {
    // Pan hard into every corner at several zooms.
    for (const zoom of [1, 1.5, 3, 10]) {
      for (const centre of [
        [-999, -999],
        [999, 999],
        [-999, 999],
        [999, -999],
      ] as [number, number][]) {
        const v = windowFor(W, H, zoom, centre);
        expect(v.x, `zoom ${zoom}`).toBeGreaterThanOrEqual(-1e-9);
        expect(v.y, `zoom ${zoom}`).toBeGreaterThanOrEqual(-1e-9);
        expect(v.x + v.w, `zoom ${zoom}`).toBeLessThanOrEqual(W + 1e-9);
        expect(v.y + v.h, `zoom ${zoom}`).toBeLessThanOrEqual(H + 1e-9);
      }
    }
  });

  it("keeps the point under the cursor fixed while zooming", () => {
    const at: [number, number] = [30, 62];
    let centre: [number, number] = [W / 2, H / 2];
    let zoom = 1;
    // Zoom in five steps, as a wheel would.
    for (let i = 0; i < 5; i++) {
      const next = clamp(zoom * 1.4, MIN_ZOOM, MAX_ZOOM);
      centre = centreKeeping(at, centre, zoom, next);
      zoom = next;
      const v = windowFor(W, H, zoom, centre);
      // `at` expressed as a fraction of the window must not move.
      const fx = (at[0] - v.x) / v.w;
      const fy = (at[1] - v.y) / v.h;
      expect(fx, `step ${i} x`).toBeCloseTo((at[0] - 0) / W, 6);
      expect(fy, `step ${i} y`).toBeCloseTo((at[1] - 0) / H, 6);
    }
  });

  it("clamps to the zoom limits", () => {
    expect(clamp(0.2, MIN_ZOOM, MAX_ZOOM)).toBe(MIN_ZOOM);
    expect(clamp(50, MIN_ZOOM, MAX_ZOOM)).toBe(MAX_ZOOM);
  });

  it("makes a doorway workable at full zoom", () => {
    // The point of zooming: at 1x a 30 rem panel over a 92 ft drawing is about
    // 2 inches per pixel, which is not enough to set a nightstand against a
    // wall. At 10x it is a fifth of an inch.
    const panelPx = 480;
    expect((W / panelPx) * 12).toBeGreaterThan(2); // inches per pixel at 1x
    expect((W / MAX_ZOOM / panelPx) * 12).toBeLessThan(0.3);
  });
});
