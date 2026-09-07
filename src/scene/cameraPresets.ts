/**
 * Named camera positions.
 *
 * The isometric views mirror the architect's own A902 exterior renderings, so
 * the model can be compared against them side by side. `top` is a plan view for
 * checking geometry directly against A101/A102 — the fastest way to spot a wall
 * in the wrong place.
 *
 * Positions are expressed as multiples of the plan's largest dimension, so they
 * stay sensible whatever the building measures.
 */
export interface CameraPreset {
  id: string;
  label: string;
  /** [x, y, z] as multiples of the plan extent. */
  position: [number, number, number];
  /** Look-at point in feet. */
  target: [number, number, number];
}

export const CAMERA_PRESETS: CameraPreset[] = [
  /*
   * The overview, lowered so the HORIZON is in frame.
   *
   * At 0.55 the view pitched 19 degrees down, and with a 45 degree field that
   * left 3.4 degrees of sky — 7% of the screen — above the horizon. Fine while
   * the background was flat grey; useless once there is a landscape painted
   * behind the house, since the whole of it sat above the frame. At 0.38 the
   * pitch is 11 and about a fifth of the frame is sky, which is also a better
   * architectural view: less top-down, more the way the house will be seen.
   */
  { id: "iso", label: "Overview", position: [0.9, 0.38, 0.9], target: [0, 9, 0] },
  { id: "front", label: "Front", position: [0, 0.3, 1.15], target: [0, 8, 0] },
  { id: "back", label: "Back", position: [0, 0.3, -1.15], target: [0, 8, 0] },
  { id: "entry", label: "Entry", position: [0.75, 0.22, 0.75], target: [0, 6, 0] },
  { id: "deck", label: "Deck", position: [-0.85, 0.3, 0.6], target: [0, 8, 0] },
  { id: "top", label: "Plan", position: [0, 1.5, 0.001], target: [0, 0, 0] },
];

export function presetById(id: string | null): CameraPreset {
  return CAMERA_PRESETS.find((p) => p.id === id) ?? CAMERA_PRESETS[0]!;
}

export function presetPosition(preset: CameraPreset, extent: number): [number, number, number] {
  return [
    preset.position[0] * extent,
    preset.position[1] * extent,
    preset.position[2] * extent,
  ];
}
