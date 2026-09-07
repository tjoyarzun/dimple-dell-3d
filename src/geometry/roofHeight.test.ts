/**
 * Walls have to meet the roof, and the roof slopes.
 *
 * A wall given one flat height either leaves a wedge of daylight where the roof
 * rises away from it or pokes through where the roof falls — and under the
 * tower the gap was the whole storey between an 11 ft wall and a 22 ft soffit.
 */
import { describe, it, expect } from "vitest";
import { loadModel } from "../model/loadModel";
import { planeTopAt, roofUndersideAt } from "./roofHeight";
import { frameToPage } from "./coords";

const model = loadModel();

/** Every point along a wall, in plan. */
function samples(wall: (typeof model.walls)[number], n = 24): [number, number][] {
  const frame = model.frames.find((f) => f.id === wall.frame)!;
  const a = frameToPage(wall.start, frame);
  const b = frameToPage(wall.end, frame);
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n;
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t] as [number, number];
  });
}

describe("walls meeting the roof", () => {
  it("rakes the envelope and the tower up, and nothing else", () => {
    const rising = model.walls.filter((w) => w.risesToRoof);
    expect(rising.length).toBeGreaterThan(20);
    // A retaining wall stands outside the building at 3 ft and must never be
    // pulled up to a soffit it has nothing to do with.
    for (const w of rising) expect(w.height).not.toBe(3);
  });

  it("takes at least eight walls up to the tower soffit", () => {
    // The tower is an open shaft over the stairwell; its walls all go up. With
    // them at 11 ft the roof floated a full storey above them.
    const tower = model.roof.find((r) => r.tower)!;
    let reaching = 0;
    for (const w of model.walls) {
      if (!w.risesToRoof || w.level !== tower.level) continue;
      const hi = Math.max(
        ...samples(w).map((p) => roofUndersideAt(model, w.level, p) ?? 0),
      );
      if (hi > 20) reaching++;
    }
    expect(reaching).toBeGreaterThanOrEqual(8);
  });

  it("never lets a wall poke through the roof above it", () => {
    /*
     * The trap: taking the highest soffit across a slack radius let a wall
     * standing under the 13 ft plane, but a foot from the tower, take the
     * tower's 22 ft soffit — and then push straight through the roof it was
     * actually under. Five walls did exactly that.
     */
    for (const w of model.walls) {
      if (!w.risesToRoof) continue;
      for (const p of samples(w)) {
        const soffit = roofUndersideAt(model, w.level, p);
        if (soffit === null) continue;
        for (const plane of model.roof) {
          if (plane.level !== w.level) continue;
          const inside = plane.rects.some(
            (r) => p[0] >= r[0] && p[0] <= r[0] + r[2] && p[1] >= r[1] && p[1] <= r[1] + r[3],
          );
          if (!inside) continue;
          expect(soffit, `${w.id} at ${p.map((v) => v.toFixed(0)).join(",")}`).toBeLessThanOrEqual(
            planeTopAt(plane, p) + 0.01,
          );
        }
      }
    }
  });

  it("returns null where there is no roof", () => {
    // Well outside the building. A wall there must keep its own height rather
    // than reach for a soffit that is not above it.
    expect(roofUndersideAt(model, "L2", [0, 0])).toBeNull();
  });

  it("puts the soffit a roof thickness below the top", () => {
    const plane = model.roof[0]!;
    const r = plane.rects[0]!;
    const at: [number, number] = [r[0] + r[2] / 2, r[1] + r[3] / 2];
    expect(roofUndersideAt(model, plane.level, at)).toBeCloseTo(
      planeTopAt(plane, at) - plane.thicknessFt,
      6,
    );
  });
});
