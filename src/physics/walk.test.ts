/**
 * Walking the stairs, frame by frame, with the same step WalkMode runs.
 *
 * Every case here was a way the old ramp walk failed on the Rev C main stair:
 * floating at the main floor's height down through the basement hall, a 6.7 ft
 * drop from the landing beside the ramp, walking through the rails between the
 * flights, and a front door that was a wall from the landing.
 */
import { describe, it, expect } from "vitest";
import { loadModel } from "../model/loadModel";
import { planOffset, planToWorldXZ, worldToPlan } from "../geometry/coords";
import { landingQuads } from "../geometry/buildFeatures";
import { levelOfFoot, MAX_STEP_FT, standAt } from "./surfaces";
import { stepWalker, walkWorld, type Walker } from "./walk";

const model = loadModel();
const off = planOffset(model);
const world = walkWorld(model, off);
const floor = (id: string) => model.levels.find((l) => l.id === id)!.elevation + off.y;
const L1 = floor("L1");
const L2 = floor("L2");

/** The main stair's own frame, in inches: s east along the flights, t north across them. */
const R = (20.3 * Math.PI) / 180;
const O = [-531.015, 280.767] as const;
const at = (s: number, t: number): [number, number] =>
  planToWorldXZ(
    [
      O[0] + (s * Math.cos(R) + t * Math.sin(R)) / 12,
      O[1] + (-s * Math.sin(R) + t * Math.cos(R)) / 12,
    ],
    off,
  );
const sOf = (w: Walker): number => {
  const [px, py] = worldToPlan(w.x, w.z, off);
  return ((px - O[0]) * Math.cos(R) - (py - O[1]) * Math.sin(R)) * 12;
};

/** Walk through world points at 7 ft/s and 60 fps, recording the worst change in foot height. */
function walk(points: [number, number][], foot: number) {
  let me: Walker = {
    x: points[0]![0],
    z: points[0]![1],
    foot,
    level: levelOfFoot(model, off, foot),
  };
  me = stepWalker(world, me, 0, 0);
  let worst = 0;
  let stuck = false;
  for (const [gx, gz] of points.slice(1)) {
    for (let n = 0; n < 3000; n++) {
      const d = Math.hypot(gx - me.x, gz - me.z);
      if (d < 0.2) break;
      const step = Math.min(7 / 60, d);
      const prev = me;
      me = stepWalker(world, me, ((gx - me.x) / d) * step, ((gz - me.z) / d) * step);
      worst = Math.max(worst, Math.abs(me.foot - prev.foot));
      if (Math.hypot(me.x - prev.x, me.z - prev.z) < 1e-3) {
        stuck = true;
        break;
      }
    }
    if (stuck) break;
  }
  return { me, worst, stuck };
}

const UP = [
  at(-60, 50),
  at(-45, 50),
  at(62, 50),
  at(75, 45),
  at(75, 0),
  at(64, 0),
  at(-10, 0),
  at(-30, 0),
];

describe("the main stair (Rev C)", () => {
  it("climbs from the basement hall to the main floor a riser at a time", () => {
    const w = walk(UP, L1);
    expect(w.stuck).toBe(false);
    expect(w.worst, "a jump bigger than a step").toBeLessThanOrEqual(MAX_STEP_FT);
    expect(w.me.level).toBe("L2");
    expect(w.me.foot).toBeCloseTo(L2, 3);
  });

  it("comes back down to the basement floor, not floating at the main floor's height", () => {
    const w = walk([...UP].reverse(), L2);
    expect(w.stuck).toBe(false);
    expect(w.worst, "a jump bigger than a step").toBeLessThanOrEqual(MAX_STEP_FT);
    expect(w.me.level).toBe("L1");
    expect(w.me.foot).toBeCloseTo(L1, 3);
  });

  it("stands on the whole landing and walks out through D101A onto the pad", () => {
    const landing = L1 + 6.7222;
    const w = walk([at(-60, 50), at(-45, 50), at(62, 50), at(80, 30), at(95, 30)], L1);
    expect(w.me.foot, "fell off the landing beside the walk line").toBeCloseTo(landing, 3);
    const out = walk([at(95, 48), at(125, 48)], landing);
    expect(out.stuck, "D101A is a wall from the landing").toBe(false);
    expect(sOf(out.me)).toBeGreaterThan(115);
    expect(out.me.foot).toBeCloseTo(L1 + 6.7135, 3);
  });

  it("keeps D101A a wall from the basement floor below its sill", () => {
    const w = walk([at(90, 48), at(125, 48)], L1);
    expect(w.stuck).toBe(true);
    expect(sOf(w.me)).toBeLessThan(103.6);
  });

  it("stops a walker stepping sideways off either flight at the rails between them", () => {
    const lower = walk([at(-60, 50), at(-45, 50), at(30, 50), at(30, 0)], L1);
    expect(lower.stuck).toBe(true);
    expect(lower.me.foot, "fell off the lower flight").toBeGreaterThan(L1 + 4);
    const upper = walk([at(-30, 0), at(30, 0), at(30, 50)], L2);
    expect(upper.stuck).toBe(true);
    expect(upper.me.foot, "fell off the upper flight").toBeGreaterThan(L1 + 8);
  });

  it("leaves a walker downstairs on the floor under the upper flight's head", () => {
    const w = walk([at(-30, 0), at(-10, 0)], L1);
    expect(w.me.foot).toBeCloseTo(L1, 3);
  });
});

describe("every stair with a floor at its foot", () => {
  /*
   * Up the tread centres and back, through the landing between flights. A
   * stair whose foot is well below the lowest floor (S4) has nothing to start from.
   */
  const ids = [...new Set(model.stairs.map((r) => r.stairId))];
  for (const id of ids) {
    const runs = model.stairs
      .filter((r) => r.stairId === id)
      .map((r) => ({ r, base: floor(r.level) + r.baseOffsetFt }))
      .sort((a, b) => a.base - b.base);
    const bottom = runs[0]!.base;
    // S2's foot is grade, 6" below L1, which the walk takes as the floor.
    if (bottom < L1 - MAX_STEP_FT) continue;
    const last = runs[runs.length - 1]!;
    const top = last.base + (last.r.treads.length + 1) * last.r.riseFt;

    const pts: [number, number][] = [];
    runs.forEach(({ r, base }, k) => {
      if (k > 0) {
        // Across the landing: its quad, or the pad at that height.
        const quad =
          landingQuads(model).find(
            (l) => l.level === r.level && Math.abs(l.topFt + off.y - base) < 0.01,
          )?.quad ??
          model.pads.find((p) => Math.abs(floor(p.level) + p.offsetFt - base) < 0.01)?.outline;
        if (quad) {
          const c = quad.reduce(
            (a, q) => [a[0] + q[0] / quad.length, a[1] + q[1] / quad.length],
            [0, 0],
          );
          pts.push(planToWorldXZ([c[0], c[1]], off));
        }
      }
      for (const t of r.treads)
        pts.push(planToWorldXZ([(t[0] + t[2]) / 2, (t[1] + t[3]) / 2], off));
    });
    const past = (a: [number, number], b: [number, number]): [number, number] => {
      const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      return [a[0] + ((a[0] - b[0]) / d) * 2.5, a[1] + ((a[1] - b[1]) / d) * 2.5];
    };
    const route = [past(pts[0]!, pts[1]!), ...pts, past(pts.at(-1)!, pts.at(-2)!)];

    it(`${id} goes up a riser at a time`, () => {
      const w = walk(route, bottom);
      expect(w.stuck).toBe(false);
      expect(w.worst).toBeLessThanOrEqual(MAX_STEP_FT);
      expect(w.me.foot).toBeCloseTo(top, 2);
    });
    it(`${id} comes down a riser at a time`, () => {
      const w = walk([...route].reverse(), top);
      expect(w.stuck).toBe(false);
      expect(w.worst).toBeLessThanOrEqual(MAX_STEP_FT);
      expect(w.me.foot).toBeCloseTo(Math.max(bottom, L1), 2);
    });
  }
});

describe("the floor beside a stair's head", () => {
  it("is not there over S5's top step, which is stood on at its own height", () => {
    // The deck is assumed outside the slab, and a step 6" below it still
    // means there is no deck there: standing on it at deck height put the
    // eye 6" high, and the next step down became a 13" drop.
    const s5 = model.stairs.find((r) => r.stairId === "S5")!;
    const t = s5.treads.at(-1)!;
    const [x, z] = planToWorldXZ([(t[0] + t[2]) / 2, (t[1] + t[3]) / 2], off);
    const top = floor(s5.level) + s5.baseOffsetFt + s5.treads.length * s5.riseFt;
    expect(standAt(world.surfaces, x, z, top)!.y).toBeCloseTo(top, 3);
  });
});
