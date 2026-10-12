/**
 * Which stair surface the walkthrough stands a player on.
 *
 * The main stair turns twice, so it stacks itself: its top flight passes over
 * its own bottom step and over the downstairs vestibule. Zones are strips in
 * plan, and the first strip containing a point used to win — which lifted a
 * player standing in that vestibule to the second floor.
 */
import { describe, it, expect } from "vitest";
import { loadModel } from "../model/loadModel";
import { planOffset, planToWorldXZ } from "../geometry/coords";
import { stairZones, zoneAt, MAX_STEP_FT } from "./stairZones";

const model = loadModel();
const off = planOffset(model);
const L1 = model.levels.find((l) => l.id === "L1")!.elevation + off.y;
const L2 = model.levels.find((l) => l.id === "L2")!.elevation + off.y;

/** The main stair's connections, foot to head: the first chain that arrives at both floors. */
function mainStairChain() {
  const all = model.stairConnections;
  const start = all.findIndex((c) => c.arrivesAtBottom);
  const end = all.findIndex((c, i) => i >= start && c.arrivesAtTop);
  return all.slice(start, end + 1);
}

/**
 * Walk the chain in 3" steps, as WalkMode does: follow the surface under the
 * player's feet, change level only at an end that is a floor.
 */
function climb(zones: ReturnType<typeof stairZones>, chain = mainStairChain()) {
  const path = chain.flatMap((c) => [c.bottom, c.top]);
  let foot = L1;
  let level = "L1";
  let worstStep = 0;
  for (let k = 1; k < path.length; k++) {
    const [ax, az] = planToWorldXZ(path[k - 1]!, off);
    const [bx, bz] = planToWorldXZ(path[k]!, off);
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 0.25));
    for (let i = 1; i <= n; i++) {
      const x = ax + ((bx - ax) * i) / n;
      const z = az + ((bz - az) * i) / n;
      const hit = zoneAt(zones, x, z, foot, level);
      if (!hit) return { fell: true, foot, level, worstStep };
      const y =
        hit.zone.bottomY + (hit.zone.topY - hit.zone.bottomY) * Math.max(0, Math.min(1, hit.t));
      worstStep = Math.max(worstStep, Math.abs(y - foot));
      foot = y;
      if (hit.zone.arrivesAtTop && hit.t > 0.85 && level === hit.zone.fromLevel)
        level = hit.zone.toLevel;
    }
  }
  return { fell: false, foot, level, worstStep };
}

describe("walking the main stair", () => {
  it("climbs from the first floor to the second without falling or jumping", () => {
    const walk = climb(stairZones(model, off));
    expect(walk.fell, "the player dropped off the stair onto the floor below").toBe(false);
    expect(walk.worstStep, "a jump bigger than a riser").toBeLessThan(MAX_STEP_FT);
    expect(walk.level).toBe("L2");
    expect(walk.foot).toBeCloseTo(L2, 2);
  });

  it("needs the landing strips to do it — the walk above can go red", () => {
    // Control: without the flat strips over the landings, the same walk falls.
    const flatsGone = stairZones(model, off).filter((z) => z.topY !== z.bottomY);
    expect(climb(flatsGone).fell).toBe(true);
  });

  it("does not lift a player standing downstairs onto the flight overhead", () => {
    // The head of the top flight is over the L1 vestibule.
    const head = mainStairChain().at(-1)!;
    const [x, z] = planToWorldXZ(head.top, off);
    const hit = zoneAt(stairZones(model, off), x, z, L1, "L1");
    if (hit) {
      const y =
        hit.zone.bottomY + (hit.zone.topY - hit.zone.bottomY) * Math.max(0, Math.min(1, hit.t));
      expect(Math.abs(y - L1), "lifted toward the second floor").toBeLessThanOrEqual(MAX_STEP_FT);
    }
  });
});

/**
 * The east site stairs: up S2 from the back yard, across the landing outside
 * D101A, and up S5 to the L2 deck.
 */
function eastChain() {
  const all = model.stairConnections;
  const s2 = all.find((c) => c.arrivesAtBottom && Math.abs(c.bottomFt - -11.5) < 0.01)!;
  // Exactly S2's height: the main stair's upper landing is 0.009 ft from it.
  const s5 = all.find((c) => c.arrivesAtTop && c.bottomFt === s2.topFt)!;
  // The strip between them, at their shared height; walked end to end, S2's
  // head to S5's foot, as a player crossing the landing would.
  const across = all.find((c) => c.topFt === c.bottomFt && c.topFt === s2.topFt)!;
  return [s2, { ...across, bottom: s2.top, top: s5.bottom }, s5];
}

describe("walking the east site stairs", () => {
  it("climbs from the back yard to the L2 deck by S2, the landing and S5", () => {
    const chain = eastChain();
    expect(chain.every(Boolean), "a piece of the route is missing").toBe(true);
    const walk = climb(stairZones(model, off), chain);
    expect(walk.fell, "the player dropped off the route").toBe(false);
    expect(walk.worstStep, "a jump bigger than a riser").toBeLessThan(MAX_STEP_FT);
    expect(walk.level).toBe("L2");
    expect(walk.foot).toBeCloseTo(L2, 2);
  });

  it("needs the strip across the landing to do it", () => {
    const flatsGone = stairZones(model, off).filter((z) => z.topY !== z.bottomY);
    expect(climb(flatsGone, eastChain()).fell).toBe(true);
  });
});
