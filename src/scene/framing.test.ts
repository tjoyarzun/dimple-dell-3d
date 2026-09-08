/**
 * That the far plane clears the sky dome.
 *
 * The one relationship in the scene's framing that is not obvious and cannot
 * be seen in a screenshot for what it is. When it broke, the dome's far side
 * was clipped and the canvas clear colour showed through as a clean white disc
 * in the middle of the view, with the sky painted correctly all around it —
 * which reads as a hole in the texture, not as a frustum problem.
 */
import { describe, it, expect } from "vitest";
import { BACKDROP_RADIUS, FAR, MAX_ORBIT, NEAR_PLANE_FT } from "./framing";
import { planExtent } from "../geometry/coords";
import { loadModel } from "../model/loadModel";

describe("scene framing", () => {
  it("puts the far plane beyond the far side of the dome", () => {
    // The camera can be MAX_ORBIT from its target, and the dome's far surface
    // is BACKDROP_RADIUS beyond the centre. Everything nearer than the far
    // plane survives; the dome must, in whole.
    expect(FAR, `far ${FAR} does not clear ${MAX_ORBIT} + ${BACKDROP_RADIUS}`).toBeGreaterThan(
      MAX_ORBIT + BACKDROP_RADIUS,
    );
  });

  it("clears it in real feet on this model, with the orbit target's offset", () => {
    const { width, depth } = planExtent(loadModel());
    const extent = Math.max(width, depth);
    // OrbitControls targets 8 ft above the origin, so the camera's distance
    // from the dome's centre can exceed the orbit limit by that much.
    const worstCase = extent * MAX_ORBIT + 8 + extent * BACKDROP_RADIUS;
    expect(extent * FAR).toBeGreaterThan(worstCase);
  });

  it("keeps the depth range sane", () => {
    // A far plane large enough to hold the dome still has to leave usable
    // depth precision, or the fix trades a white disc for z-fighting on the
    // wall corners. Under about 4000:1 is comfortable on a 24-bit buffer.
    const { width, depth } = planExtent(loadModel());
    const extent = Math.max(width, depth);
    expect((extent * FAR) / NEAR_PLANE_FT).toBeLessThan(4000);
  });

  it("leaves the dome outside anything the model occupies", () => {
    // The dome must not cut through the ground pad, which is extent * 4 across
    // and so reaches extent * 2 from the middle.
    expect(BACKDROP_RADIUS).toBeGreaterThan(2);
  });
});
