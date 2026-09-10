/**
 * Paving seams and the foundation.
 *
 * Both exist because of things that were plain on screen and invisible in the
 * code: a score joint arriving as a hole in the driveway, and the house
 * standing on stilts once footings went under walls that begin at their own
 * floor.
 */
import { describe, it, expect } from "vitest";
import {
  buildFeatures,
  closeSeams,
  enclosedHoles,
  withoutStairs,
  PAD_BELOW_FLOOR_FT,
  SLAB_THICKNESS_FT,
  railOnWall,
} from "./buildFeatures";
import { wallTopAt } from "./buildWalls";
import { rakeProfile, stairAlong, stairProfile } from "./stairHeight";
import type { HouseModel } from "../model/schema";
import * as THREE from "three";
import { buildFloors, finishMaterial, type FloorFinish } from "./buildFloors";
import { planOffset } from "./coords";
import { loadModel } from "../model/loadModel";

const area = (rects: readonly (readonly [number, number, number, number])[]): number =>
  rects.reduce((s, r) => s + r[2] * r[3], 0);

const covers = (
  rects: readonly (readonly [number, number, number, number])[],
  x: number,
  y: number,
): boolean => rects.some((r) => x >= r[0] && x <= r[0] + r[2] && y >= r[1] && y <= r[1] + r[3]);

describe("closeSeams", () => {
  it("bridges a score joint between two slabs", () => {
    // Two 5 ft squares with a 6" seam, as the flood fill leaves them wherever
    // A002 draws a joint across the paving.
    const left: [number, number, number, number] = [0, 0, 5, 5];
    const right: [number, number, number, number] = [5.5, 0, 5, 5];
    const closed = closeSeams([left, right]);
    expect(covers(closed, 5.25, 2.5), "the seam is still open").toBe(true);
    expect(area(closed)).toBeGreaterThan(area([left, right]) + 2);
  });

  it("leaves a real gap between two slabs alone", () => {
    // 4 ft apart is a gap, not a joint. Bridging it would invent paving, which
    // is the failure this has to be trusted not to commit.
    const closed = closeSeams([
      [0, 0, 5, 5],
      [9, 0, 5, 5],
    ]);
    expect(covers(closed, 7, 2.5), "a 4 ft gap was bridged").toBe(false);
  });

  it("does not run away with the outline", () => {
    const closed = closeSeams([[0, 0, 10, 10]]);
    expect(area(closed)).toBeGreaterThan(99);
    expect(area(closed)).toBeLessThan(102);
  });

  it("is safe on nothing", () => {
    expect(closeSeams([])).toEqual([]);
  });
});

describe("the foundation", () => {
  const model = loadModel();
  const off = planOffset(model);
  const built = buildFeatures(model);
  const lowest = model.levels.reduce((a, b) => (a.elevation <= b.elevation ? a : b));

  it("puts concrete under the lowest level", () => {
    expect(built.footings, "no footings were built").not.toBeNull();
    expect(built.footingLevel).toBe(lowest.id);
  });

  it("meets the slab exactly, and reaches the ground pad", () => {
    /*
     * The check that matters, twice over.
     *
     * The walls are built from their own floor UPWARD, so a pad on its own
     * left 1.8 ft of daylight between the underside of the slab and the top of
     * the footing — the house stood on stilts. And the stem must stop at the
     * slab's UNDERSIDE, not at the floor: run up to the floor its top face
     * landed in the slab's own plane, under every perimeter wall, and the two
     * flickered across the whole edge of the basement floor.
     *
     * So: bottom at the pad, top exactly one slab thickness below the floor.
     * Exact, because a gap would show daylight and an overlap would fight.
     */
    const geo = built.footings!;
    geo.computeBoundingBox();
    const box = geo.boundingBox!;
    const floorY = lowest.elevation + off.y;
    expect(box.max.y, "the concrete does not meet the underside of the slab").toBeCloseTo(
      floorY - SLAB_THICKNESS_FT,
      3,
    );
    expect(box.min.y, "the footing does not reach the pad").toBeCloseTo(
      floorY - PAD_BELOW_FLOOR_FT,
      2,
    );
  });

  it("stands the house on the drawing's own dimensions", () => {
    // A301 STATES T.O. FOOTING at 2.29 ft below the first floor; the 10" pad
    // is measured off the same section. Neither is invented, which is the
    // whole reason this number is allowed to set the ground level.
    expect(PAD_BELOW_FLOOR_FT).toBeCloseTo(2.29 + 0.83, 3);
  });
});

describe("enclosedHoles", () => {
  it("finds a hole ringed by hard surface", () => {
    // A 9x9 court with a 3x3 bite missing out of the middle, which is what the
    // driveway and the terrace decking beside it left between them.
    const ring: [number, number, number, number][] = [
      [0, 0, 9, 3],
      [0, 6, 9, 3],
      [0, 3, 3, 3],
      [6, 3, 3, 3],
    ];
    const holes = enclosedHoles(ring);
    expect(area(holes)).toBeCloseTo(9, 1);
    expect(covers(holes, 4.5, 4.5), "the middle was not filled").toBe(true);
  });

  it("returns nothing for a solid surface", () => {
    expect(enclosedHoles([[0, 0, 10, 10]])).toEqual([]);
  });

  it("leaves a notch open to the edge alone", () => {
    /*
     * The safety property. A hole with hard surface all the way round cannot
     * be somewhere paving should not go — a notch open to the outside can, and
     * filling one would push the outline out into mid air.
     */
    const notched: [number, number, number, number][] = [
      [0, 0, 9, 3],
      [0, 3, 3, 6],
      [6, 3, 3, 6],
    ];
    const holes = enclosedHoles(notched);
    expect(covers(holes, 4.5, 7), "a notch open to the edge was filled").toBe(false);
  });

  it("is safe on nothing", () => {
    expect(enclosedHoles([])).toEqual([]);
  });
});

describe("withoutStairs", () => {
  const model = loadModel();

  it("opens the deck where a stair descends through it", () => {
    /*
     * The rear deck was laid straight over the north stair, so its treads came
     * out from underneath a surface you could apparently walk across, with the
     * handrails hanging in space below.
     */
    for (const level of model.levels) {
      const deck = closeSeams(level.deck);
      const cut = withoutStairs(deck, model, level.elevation);
      const descends = model.stairs.some(
        (r) =>
          r.level === level.id &&
          r.treads.some(
            (_, i) => level.elevation + r.baseOffsetFt + (i + 1) * r.riseFt <= level.elevation - 0.1,
          ),
      );
      if (descends) expect(area(cut), `${level.id} deck was not opened`).toBeLessThan(area(deck));
      else expect(area(cut)).toBeCloseTo(area(deck), 1);
    }
  });

  it("leaves the landings of stairs that go UP alone", () => {
    /*
     * Four stairs touch the lower level and three of them go up from it. An
     * earlier cut took every footprint and removed 153 SF — a quarter of that
     * deck — because their landings and bottom steps ARE deck. That traded a
     * deck over a stair for a stair with no deck to arrive at.
     */
    const l1 = model.levels.find((l) => l.id === "L1")!;
    const opening = area(closeSeams(l1.deck)) - area(withoutStairs(closeSeams(l1.deck), model, l1.elevation));
    expect(opening).toBeGreaterThan(5);
    expect(opening, "more than one stair is being cut out").toBeLessThan(80);
  });
});

describe("floors are opened for the stairs beneath them", () => {
  const model = loadModel();

  it("cuts a floor for a stair recorded on a DIFFERENT level", () => {
    /*
     * The generalisation that makes floors work at all.
     *
     * The main stair is recorded on L1 — it climbs from there — but the floor
     * it needs a hole in is L2's. Selecting stairs by `run.level === levelId`,
     * which is what the deck version did, would never find it. What matters is
     * only whether a tread passes BELOW the surface in question.
     */
    const l2 = model.levels.find((l) => l.id === "L2")!;
    const open = withoutStairs(l2.slab, model, l2.elevation);
    const opening = area(l2.slab) - area(open);
    expect(opening, "the upper floor was not opened for the stairwell").toBeGreaterThan(20);
    // And not so much that it has eaten the floor.
    expect(opening).toBeLessThan(150);

    const onL1 = model.stairs.filter((r) => r.level === "L1");
    expect(onL1.length, "the main stair is not recorded on L1 any more").toBeGreaterThan(0);
  });

  it("includes the landing, not just the treads", () => {
    /*
     * The main stair turns on a landing. Cutting only tread footprints left a
     * tongue of floor across the middle of the opening, right where you step
     * off one flight onto the next.
     */
    const l2 = model.levels.find((l) => l.id === "L2")!;
    const open = withoutStairs(l2.slab, model, l2.elevation);

    // The landing between the main stair's two flights, from the model's own
    // tread lines: the midpoint between the lower flight's last tread and the
    // upper flight's first.
    const flights = model.stairs
      .filter((r) => r.stairId === "S1" && r.level === "L1")
      .sort((a, b) => a.baseOffsetFt - b.baseOffsetFt);
    expect(flights.length).toBe(2);
    const last = flights[0]!.treads[flights[0]!.treads.length - 1]!;
    const first = flights[1]!.treads[0]!;
    const cx = (last[0] + last[2] + first[0] + first[2]) / 4;
    const cy = (last[1] + last[3] + first[1] + first[3]) / 4;

    expect(covers(l2.slab, cx, cy), "the landing was not under the floor to begin with").toBe(true);
    expect(covers(open, cx, cy), "floor still covers the landing").toBe(false);
  });

  it("leaves the lowest floor alone", () => {
    // Nothing descends through the walk-out slab: the north stair is out on
    // the deck, not over it. A change here means the gate has drifted.
    const l1 = model.levels.find((l) => l.id === "L1")!;
    expect(area(withoutStairs(l1.slab, model, l1.elevation))).toBeCloseTo(area(l1.slab), 1);
  });
});

/**
 * No two surfaces may face the same way in the same plane where they overlap.
 *
 * This is the check that would have caught the footings flickering the
 * basement floor. The stem ran up to the floor rather than to the underside of
 * the slab, so its top face landed in the slab's plane — and it runs under
 * every perimeter wall, which is exactly where the slab reaches. Two up-facing
 * faces at one depth fight for the buffer and the winner changes as the camera
 * moves, which reads as flicker rather than as anything geometric.
 *
 * Coincident faces pointing OPPOSITE ways are fine: backface culling draws
 * only one of them from any viewpoint, which is what makes a slab bearing on a
 * stem legal.
 */
describe("horizontal surfaces never fight for the depth buffer", () => {
  const model = loadModel();
  const built = buildFeatures(model);
  const floors = buildFloors(model);

  /** Up-facing triangle centroids, bucketed by plane and a coarse XZ cell. */
  const upFacing = (g: THREE.BufferGeometry | null | undefined): Map<string, Set<string>> => {
    const out = new Map<string, Set<string>>();
    const pos = g?.getAttribute("position");
    const nrm = g?.getAttribute("normal");
    if (!pos || !nrm) return out;
    for (let t = 0; t + 2 < pos.count; t += 3) {
      if (nrm.getY(t) < 0.9) continue;
      const cx = (pos.getX(t) + pos.getX(t + 1) + pos.getX(t + 2)) / 3;
      const cy = (pos.getY(t) + pos.getY(t + 1) + pos.getY(t + 2)) / 3;
      const cz = (pos.getZ(t) + pos.getZ(t + 1) + pos.getZ(t + 2)) / 3;
      // 0.01 ft in y: coincident enough to fight. 1 ft in XZ: overlap.
      const plane = cy.toFixed(2);
      const key = `${Math.round(cx)},${Math.round(cz)}`;
      const set = out.get(plane) ?? new Set<string>();
      set.add(key);
      out.set(plane, set);
    }
    return out;
  };

  const groups: [string, THREE.BufferGeometry | null | undefined][] = [
    ["footings", built.footings],
    ["driveway", built.driveway],
    ["grade", built.grade],
    ["roof", built.roof],
    ...model.levels.flatMap(
      (l): [string, THREE.BufferGeometry | undefined][] => [
        [`slab ${l.id}`, floors.byLevel[l.id]],
        [`deck ${l.id}`, built.decks[l.id]],
        [`steps ${l.id}`, built.stairs[l.id]],
        /*
         * The FLOOR FINISHES, which this list was missing.
         *
         * That omission is why the living-room floor went on flickering after
         * the footings were fixed: all three finish plates sit at one height,
         * and two of them were drawing the same 473 SF because the rooms
         * sharing that region disagreed about the finish. A test that checks
         * every horizontal group except the ones stacked at the same height
         * checks the easy half of the problem.
         */
        ...Object.entries(floors.finishes[l.id] ?? {}).map(
          ([mat, g]): [string, THREE.BufferGeometry | undefined] => [`finish ${l.id} ${mat}`, g],
        ),
      ],
    ),
  ];

  it("has no pair of groups sharing a plane where they overlap", () => {
    const planes = groups.map(([name, g]) => [name, upFacing(g)] as const);
    const clashes: string[] = [];
    for (let i = 0; i < planes.length; i++) {
      for (let j = i + 1; j < planes.length; j++) {
        const [nameA, a] = planes[i]!;
        const [nameB, b] = planes[j]!;
        for (const [plane, cellsA] of a) {
          const cellsB = b.get(plane);
          if (!cellsB) continue;
          let shared = 0;
          for (const c of cellsA) if (cellsB.has(c)) shared++;
          // One or two shared cells is a shared EDGE, which is how a deck
          // meets a slab. A run of them is one surface laid over another.
          if (shared > 4) clashes.push(`${nameA} / ${nameB} at y=${plane}: ${shared} cells`);
        }
      }
    }
    expect(clashes, clashes.join("  |  ")).toEqual([]);
  });
});

describe("every floor region has exactly one finish", () => {
  const model = loadModel();

  it("never draws one region as two materials", () => {
    /*
     * Two rooms can share a region — the fill leaks, or a space is open-plan —
     * and if they disagree about the finish the region was drawn once per
     * material: identical geometry, identical height, guaranteed to fight.
     * 473 SF of it under the living room.
     */
    const byRegion = new Map<number, Set<FloorFinish>>();
    for (const room of model.rooms) {
      if (room.regionIndex === null) continue;
      const set = byRegion.get(room.regionIndex) ?? new Set<FloorFinish>();
      set.add(finishMaterial(room.floorFinish));
      byRegion.set(room.regionIndex, set);
    }

    // The model DOES contain disagreements — two of them, both from leaked
    // fills — so this is a statement about what gets built, not about the
    // model being clean.
    const disputed = [...byRegion].filter(([, mats]) => mats.size > 1);
    expect(disputed.length, "no disputed regions left to prove anything with").toBeGreaterThan(0);

    const floors = buildFloors(model);
    for (const level of model.levels) {
      const groups = Object.entries(floors.finishes[level.id] ?? {});
      const seen = new Map<string, string>();
      for (const [mat, g] of groups) {
        const pos = g!.getAttribute("position");
        for (let t = 0; t + 2 < pos.count; t += 3) {
          if ((g!.getAttribute("normal")?.getY(t) ?? 0) < 0.9) continue;
          const key = `${Math.round(pos.getX(t) * 4)},${Math.round(pos.getZ(t) * 4)}`;
          const prev = seen.get(key);
          expect(prev ?? mat, `${level.id}: ${prev} and ${mat} both cover the same floor`).toBe(mat);
          seen.set(key, mat);
        }
      }
    }
  });
});

/**
 * A guard rail standing on a wall follows the WALL, not the stair.
 *
 * Reported as a floating railing at the west (ADU) exterior stair. Four
 * theories died before the answer, and the answer came from Tommy reading
 * A201/A202: the concrete cheek wall descends with the stair and the rail
 * (`E-15`) sits on top of the concrete (`E-19`), both at the same angle.
 *
 * The rail was taking the STAIR's own surface instead. A stairwell wall's top
 * carries `STAIRWELL_GUARD_FT` above the treads — the concrete is meant to be
 * the barrier — so the rail sat exactly 3 ft low, buried in the wall with only
 * its top edge grazing the coping. What you saw was the last inch of a rail
 * and none of what holds it up.
 */
describe("a rail on a wall follows the wall", () => {
  const railAt = (model: HouseModel, i: number) => model.railings[i]!;

  it("lifts the four rails standing on the raked cheek walls onto them", () => {
    const model = loadModel();
    // Measured: each of these sat 3.0-3.3 ft below the wall carrying it.
    for (const i of [17, 18, 20, 21]) {
      const r = railAt(model, i);
      const foot = railOnWall(model, r.a, r.b, r.level);
      expect(foot, `rail #${i} should be carried by a wall`).not.toBeNull();
      const stair = stairAlong(model, r.a, r.b, 3, 0.6, r.level);
      const onStair = rakeProfile(stairProfile(model, r.a, r.b, stair!, r.level)!);
      // Strictly higher than the stair it used to sit on, by about the guard.
      const lift = foot![0]! - onStair[0]!;
      expect(lift).toBeGreaterThan(2.5);
      expect(lift).toBeLessThan(3.6);
    }
  });

  it("leaves a rail alone when no RAKING wall carries it", () => {
    /*
     * Two-sided, and this is the half that matters. Rails 22 and 23 sit on
     * `W-L1-569x263-170-a`, which is flat, and rail 19 sits on no wall at all.
     * Reading a flat wall's top here would lift every terrace rail onto its
     * parapet by a whole storey, which is a much louder bug than the one being
     * fixed.
     */
    const model = loadModel();
    for (const i of [19, 22, 23]) {
      const r = railAt(model, i);
      expect(railOnWall(model, r.a, r.b, r.level), `rail #${i}`).toBeNull();
    }
  });

  it("changes nothing anywhere else in the house", () => {
    // Only 4 of 40 railings are carried, and all four are on the west stair.
    // A wider blast radius means the gate has come loose.
    const model = loadModel();
    const carried = model.railings.filter((r) => railOnWall(model, r.a, r.b, r.level) !== null);
    expect(carried).toHaveLength(4);
    // Every stairwell wall in the model is on that one stair, which is why.
    expect(model.walls.filter((w) => w.stairwell)).toHaveLength(4);
  });

  it("reads the wall's top as a rake, not as one number", () => {
    const model = loadModel();
    const wall = model.walls.find((w) => w.id === "W-L1-570x259-170")!;
    const lo = wallTopAt(model, wall, 0);
    const hi = wallTopAt(model, wall, 1);
    // It descends westward with the stair; a flat answer would mean the
    // profile was lost somewhere between here and `stairwellProfile`.
    expect(Math.abs(hi - lo)).toBeGreaterThan(2);
    // And interpolates: the midpoint sits between the ends, not on one of them.
    const mid = wallTopAt(model, wall, 0.5);
    expect(mid).toBeGreaterThan(Math.min(lo, hi));
    expect(mid).toBeLessThan(Math.max(lo, hi));
  });

  it("clamps outside 0..1 rather than reading past the profile", () => {
    const model = loadModel();
    const wall = model.walls.find((w) => w.id === "W-L1-570x259-170")!;
    expect(wallTopAt(model, wall, -1)).toBeCloseTo(wallTopAt(model, wall, 0), 6);
    expect(wallTopAt(model, wall, 2)).toBeCloseTo(wallTopAt(model, wall, 1), 6);
  });
});

/**
 * And that `buildFeatures` actually USES it.
 *
 * The tests above pass with the wiring torn out — they exercise `railOnWall`
 * directly and say nothing about whether the built geometry reads it. That is
 * the same vacuous shape that let three earlier diagnostics come back green on
 * this exact bug, so it gets its own assertion against real vertices.
 */
describe("the built railing geometry sits on the wall", () => {
  it("puts railing vertices above the height the stair alone could reach", () => {
    const model = loadModel();
    const off = planOffset(model);
    const rail = buildFeatures(model).railings["L1"];
    expect(rail).toBeDefined();

    /*
     * Rail 20 runs plan (-574.3,260.1) -> (-568.4,259.1), which is world XZ
     * about (-27.9, 27.8) -> (-22.0, 28.8). On the stair its top reached
     * 11.13; carried by the wall it reaches 14.09. So vertices above 12 ft
     * near there exist only if the lift happened.
     */
    const pos = rail!.attributes.position!;
    let high = 0;
    for (let i = 0; i < pos.count; i++) {
      const dx = pos.getX(i) - -25;
      const dz = pos.getZ(i) - 28.3;
      if (Math.hypot(dx, dz) > 5) continue;
      if (pos.getY(i) > 12) high++;
    }
    expect(high, "no railing vertex above 12 ft at the west stair").toBeGreaterThan(0);

    // Sanity on the frame of reference, so a coordinate slip cannot make the
    // check pass somewhere else in the building.
    expect(off.y).toBeCloseTo(11, 6);
  });
});
