/**
 * Does the walkthrough respect the walls?
 *
 * ## Why this test exists
 *
 * I claimed it did not. I flood-filled the collision barriers with every
 * doorway sealed, found the fill covering 29,079 SF against a 1,755 SF level
 * and escaping outdoors, and concluded the player was walking through walls
 * rather than through doorways.
 *
 * It was measured wrong, twice. First the flood was run in PLAN coordinates
 * while `buildBarriers` works in WORLD coordinates, which are about 600 ft
 * away — so the grid it flooded had no barriers in it. Then, worse, it called
 * `blocked(barriers, x, z, r)`. `blocked` is a PATH test whose signature is
 * `(fromX, fromZ, toX, toZ, barriers, radius)`, so the barrier array arrived as
 * `fromX`, `Math.hypot` returned NaN, `steps` became NaN, the loop never ran
 * and it returned **false for every point in silence**. Nothing was ever
 * blocking anything.
 *
 * The walls were fine the whole time. That is the point of this file: the claim
 * is now asserted rather than measured once by hand, in a shape that cannot
 * pass for the wrong reason.
 *
 * ## The invariant, and why it is two-sided
 *
 *   sealed  with every doorway shut, a player must be confined to their own
 *           room — or to their own open-plan REGION, since Entry 201, Living
 *           202 and Kitchen 203 have no doors between them — and must not
 *           reach the outdoors.
 *   open    with doorways as the model has them, every labelled room must be
 *           reachable.
 *
 * Either half alone is satisfiable by a mistake. All-walls-solid passes the
 * first and fails the second; no-walls-at-all passes the second and fails the
 * first. Only a building with real walls and real doorways in them passes both.
 */
import { describe, it, expect } from "vitest";
import { buildBarriers, resolveCollisions, PLAYER_RADIUS_FT } from "./collide";
import { loadModel } from "../model/loadModel";
import { planToWorldXZ, planOffset } from "../geometry/coords";
import type { HouseModel } from "../model/schema";

const model = loadModel();
const off = planOffset(model);

/** Grid step, feet. Fine enough to pass through a 2 ft doorway. */
const CELL = 0.5;
/** Generous, so a doorway is not squeezed shut by the test's own margin. */
const RADIUS = PLAYER_RADIUS_FT * 0.75;

/**
 * A POINT test.
 *
 * Deliberately not `blocked`, which tests a path and takes six arguments — it
 * is what produced the false finding above, because passing an array where a
 * number belongs yields NaN and NaN comparisons are quietly false.
 */
function occupied(bars: ReturnType<typeof buildBarriers>, x: number, z: number): boolean {
  const out = resolveCollisions(x, z, bars, RADIUS);
  return Math.hypot(out.x - x, out.z - z) > 1e-6;
}

interface Flood {
  areaSF: number;
  escaped: boolean;
  reached: string[];
}

/** Flood from one room's label anchor and report what it touched. */
function flood(m: HouseModel, levelId: string, fromRoom: string): Flood {
  const bars = buildBarriers(m, levelId);
  const rooms = model.rooms.filter((r) => r.level === levelId && r.labelAt);
  const seeds = rooms.map((r) => planToWorldXZ(r.labelAt!, off));
  // Padding wide enough that "reached the edge" unambiguously means outdoors.
  const pad = 55;
  const x0 = Math.min(...seeds.map((s) => s[0])) - pad;
  const z0 = Math.min(...seeds.map((s) => s[1])) - pad;
  const nx = Math.ceil((Math.max(...seeds.map((s) => s[0])) + pad - x0) / CELL) + 1;
  const nz = Math.ceil((Math.max(...seeds.map((s) => s[1])) + pad - z0) / CELL) + 1;

  const start = rooms.find((r) => r.num === fromRoom)!;
  const [sxw, szw] = planToWorldXZ(start.labelAt!, off);
  const si = Math.round((sxw - x0) / CELL);
  const sj = Math.round((szw - z0) / CELL);

  const seen = new Uint8Array(nx * nz);
  const stack = new Int32Array(nx * nz);
  let sp = 0;
  stack[sp++] = sj * nx + si;
  seen[sj * nx + si] = 1;
  let escaped = false;
  while (sp > 0) {
    const k = stack[--sp]!;
    const i = k % nx;
    const j = (k - i) / nx;
    if (i <= 1 || j <= 1 || i >= nx - 2 || j >= nz - 2) escaped = true;
    for (const [di, dj] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const ni = i + di;
      const nj = j + dj;
      if (ni < 0 || nj < 0 || ni >= nx || nj >= nz) continue;
      const mm = nj * nx + ni;
      if (seen[mm] || occupied(bars, x0 + ni * CELL, z0 + nj * CELL)) continue;
      seen[mm] = 1;
      stack[sp++] = mm;
    }
  }

  let cells = 0;
  for (let k = 0; k < nx * nz; k++) if (seen[k]) cells++;
  const reached = rooms
    .filter((r) => {
      const [wx, wz] = planToWorldXZ(r.labelAt!, off);
      const i = Math.round((wx - x0) / CELL);
      const j = Math.round((wz - z0) / CELL);
      return i >= 0 && j >= 0 && i < nx && j < nz && seen[j * nx + i] === 1;
    })
    .map((r) => r.num);
  return { areaSF: cells * CELL * CELL, escaped, reached };
}

/** The same model with every doorway bricked up. */
const sealed: HouseModel = { ...model, walls: model.walls.map((w) => ({ ...w, openings: [] })) };

describe("with every doorway sealed", () => {
  it("confines a player to one room, and does not let them outdoors", () => {
    // Closet 107, beside the main stair. (The stair itself was the room here
    // until Rev C took out its basement door: see the next test.)
    const f = flood(sealed, "L1", "107");
    expect(f.escaped, "sealed on L1 and still reaches the outdoors").toBe(false);
    expect(f.reached).toEqual(["107"]);
    // A closet, so small — the figure is here to catch a leak into a
    // neighbour, which would show as hundreds of square feet.
    expect(f.areaSF).toBeLessThan(200);
  });

  it("opens the main stair onto the basement hall with no door between", () => {
    // As built (Rev C): D101B and its wall are gone, so the stair's foot is in
    // the open-plan region of the hall and living room even with every door shut.
    const f = flood(sealed, "L1", "101");
    expect(f.escaped).toBe(false);
    expect(f.reached.sort()).toEqual(["101", "108", "109", "110", "114"]);
  });

  it("confines a player to their open-plan REGION, not to their room", () => {
    /*
     * Entry 201, Living Room 202 and Kitchen 203 are one space with no doors
     * between them, so a sealed flood SHOULD reach all three. Asserting
     * room-level confinement here would be asserting a wall the house does not
     * have — and the area landing within a few per cent of region 7's own
     * 525 SF is the corroboration that the flood is measuring the real room.
     */
    const f = flood(sealed, "L2", "201");
    expect(f.escaped, "sealed on L2 and still reaches the outdoors").toBe(false);
    expect(f.reached.sort()).toEqual(["201", "202", "203"]);
    expect(f.areaSF).toBeGreaterThan(400);
    expect(f.areaSF).toBeLessThan(700);
  });
});

describe("with the doorways the model has", () => {
  it("reaches every labelled room on each level", () => {
    for (const [level, from] of [
      ["L1", "101"],
      ["L2", "201"],
    ] as const) {
      const all = model.rooms.filter((r) => r.level === level && r.labelAt).map((r) => r.num);
      const f = flood(model, level, from);
      const missed = all.filter((n) => !f.reached.includes(n));
      expect(missed, `${level}: unreachable from ${from} — ${missed.join(", ")}`).toEqual([]);
    }
  });

  it("lets a player outdoors, because a front door is for going out of", () => {
    // The other half of the two-sided check. A model that sealed the exterior
    // would pass every confinement test above and be wrong.
    expect(flood(model, "L1", "101").escaped).toBe(true);
    expect(flood(model, "L2", "201").escaped).toBe(true);
  });
});
