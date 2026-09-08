/**
 * How far things sit from the middle of the model, as multiples of its extent.
 *
 * These three numbers are not independent, and that is the whole reason they
 * live together in a file of their own rather than as literals down in
 * `Scene.tsx`. The far plane has to clear the far side of the sky dome as seen
 * from the furthest the camera can orbit:
 *
 *     FAR > MAX_ORBIT + BACKDROP_RADIUS
 *
 * It did not. The dome was at 8 and the orbit limit at 5, needing 13, against
 * a far plane of 12 — so zoomed all the way out, 73 ft of the dome's far side
 * fell outside the frustum and was clipped away. What shows through a clipped
 * dome is the canvas clear colour, which arrives as a clean WHITE DISC in the
 * middle of the view, sky painted correctly all around it. Nothing about that
 * looks like a near/far problem, which is exactly why the relationship is
 * written down here and asserted in framing.test.ts.
 *
 * The comment that used to sit beside the dome radius said it was "comfortably
 * inside the camera's far plane". It was not, and a sentence cannot check
 * itself.
 */

/** Furthest the camera may orbit from its target. */
export const MAX_ORBIT = 5;
/** Radius of the backdrop dome. */
export const BACKDROP_RADIUS = 8;
/** Nearest the camera renders, in feet — absolute, not a multiple. */
export const NEAR_PLANE_FT = 0.5;

/**
 * Headroom over the strict minimum.
 *
 * The camera orbits a target 8 ft above the origin, so its distance from the
 * dome's centre can exceed `MAX_ORBIT` by the target's own offset, and the
 * dome's tangent is further still than its far pole. Fifteen per cent covers
 * both without pushing the depth range further than it needs to go.
 */
const FAR_MARGIN = 1.15;

/** Multiple of the extent to put the far plane at. */
export const FAR = Math.ceil((MAX_ORBIT + BACKDROP_RADIUS) * FAR_MARGIN);
