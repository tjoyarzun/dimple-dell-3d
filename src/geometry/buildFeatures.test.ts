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
} from "./buildFeatures";
import { rakeProfile, stairAlong, stairProfile } from "./stairHeight";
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
            (_, i) =>
              level.elevation + r.baseOffsetFt + (i + 1) * r.riseFt <= level.elevation - 0.1,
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
    const opening =
      area(closeSeams(l1.deck)) - area(withoutStairs(closeSeams(l1.deck), model, l1.elevation));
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

    // Each landing of the main stair, from the model's own tread lines: the
    // point between the lower flight's last tread and the upper flight's first.
    const flights = model.stairs
      .filter((r) => r.stairId === "S1" && r.level === "L1")
      .sort((a, b) => a.baseOffsetFt - b.baseOffsetFt);
    // As built (Rev C): the lower flight in two parts, the first under the top
    // landing, then the upper flight.
    expect(flights.length, "lower flight in two parts, then the upper flight").toBe(3);
    let opened = 0;
    for (let i = 1; i < flights.length; i++) {
      const last = flights[i - 1]!.treads[flights[i - 1]!.treads.length - 1]!;
      const first = flights[i]!.treads[0]!;
      let cx = (last[0] + last[2] + first[0] + first[2]) / 4;
      let cy = (last[1] + last[3] + first[1] + first[3]) / 4;
      // A half turn: between the flights is the gap down the middle of the U,
      // so look at the middle of the landing pad it turns on instead.
      const pad = model.pads.find((p) => p.id === "PAD-S1");
      if (pad && Math.abs(flights[i]!.baseOffsetFt - pad.offsetFt) < 0.01) {
        cx = pad.outline.reduce((n, p) => n + p[0], 0) / pad.outline.length;
        cy = pad.outline.reduce((n, p) => n + p[1], 0) / pad.outline.length;
      }
      if (!covers(l2.slab, cx, cy)) continue;
      if (flights[i - 1]!.coveredAbove || flights[i]!.coveredAbove) {
        // The lower flight's fourth step is under the main floor's top landing.
        expect(covers(open, cx, cy), `landing ${i}: the top landing's floor was cut`).toBe(true);
      } else {
        expect(covers(open, cx, cy), `landing ${i}: floor still covers it`).toBe(false);
        opened++;
      }
    }
    expect(opened, "no landing was under the floor to begin with").toBeGreaterThan(0);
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
    ...model.levels.flatMap((l): [string, THREE.BufferGeometry | undefined][] => [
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
    ]),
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
          expect(prev ?? mat, `${level.id}: ${prev} and ${mat} both cover the same floor`).toBe(
            mat,
          );
          seen.set(key, mat);
        }
      }
    }
  });
});

/**
 * Railings follow the STAIR, and the ones that cannot be right are dropped.
 *
 * Tommy, on a screenshot of the east stairwell: "the railings should follow the
 * stairs NOT the walls. If you can't fix them just remove them." An earlier
 * version put a rail standing on a stairwell wall onto that wall's TOP,
 * reasoning off A201/A202 where the concrete cheek wall descends and a rail
 * sits on it. That reads correctly on the sheet and is wrong here, because
 * `stairwellProfile` already adds `STAIRWELL_GUARD_FT` so the concrete IS the
 * barrier — stacking a 3 ft rail on top of it left the rail 3 ft above the
 * flight. Reverted.
 *
 * Measuring all forty against whatever sits under them then found two real
 * defects, which are what these tests pin.
 */
describe("railings", () => {
  const model = loadModel();
  const built = buildFeatures(model);

  it("drops the rail hovering over its own treads", () => {
    /*
     * `rakeProfile` straightens the tread-sampled profile into one line, which
     * is right for a handrail — but where the rail spans a landing or runs past
     * the end of its flight, the straightened line sits ABOVE the treads.
     * Railing #12 on the east stair is 10.9 ft long and cleared its treads by
     * 1.16 ft the whole way: fourteen inches of daylight under a guard rail.
     *
     * Threshold has room in it — every other rail sits within 0.69 ft of its
     * treads, so 1 ft catches exactly this one. 18,612 vertices with it.
     *
     * 15,984 became 18,036 when the main stair gained its turning steps, and
     * for exactly one reason, checked rail by rail: #3, the guard across the
     * west mouth of the well, now reads its height off step 1 and is drawn
     * (2,052 vertices). #12 is still dropped; every other rail is unchanged.
     *
     * 18,036 became 15,948 when S2 became one flight with cheek walls raked
     * 3 ft above it, for one reason: #15, S2's west guard (2,088 vertices), now
     * runs against that wall and is dropped as its guard drawn twice, as the
     * ADU well's are. #12 no longer hovers — S2's real rake meets it — and is
     * dropped for the same reason, so no rail in the model trips this rule now.
     *
     * 15,948 became 13,896 with the Rev C main stair (as built), for one
     * reason: #3, the guard across the old west turn, now stands between the
     * two flights and is removed (2,052 vertices). The other Rev A rails taken
     * out with it were already dropped, so they change nothing here.
     *
     * 13,896 became 12,096 when #4, the stub across the gap between the Rev C
     * flights, stood flat on the entrance landing instead of raking between
     * the two flights' treads: 2,052 vertices raked, 252 flat.
     */
    expect(built.railings["L1"]!.attributes.position!.count).toBe(12096);
  });

  it("drops the two rails that cut through a flat wall's top edge", () => {
    /*
     * A raking guard on a FLAT wall has to cross it: buried at one end,
     * standing clear at the other, with the concrete's arris cutting through
     * it partway along. Rails #22 and #23 follow S3 so their tops go
     * 7.78 -> 10.65, while W-L1-569x263-170-a/-b beside them are flat at 9 ft.
     * Tommy chose to drop the rails rather than rake the walls.
     *
     * Asserted through the vertex count, since the geometry is merged: 22,716
     * with them, 18,612 without.
     */
    expect(built.railings["L1"]!.attributes.position!.count).toBeLessThan(19000);
  });

  it("drops the rails that are wholly inside a taller wall", () => {
    /*
     * Not a rail: a 3 ft guard drawn where the concrete is already at least
     * that tall, buried in the mass and fighting its faces for the depth
     * buffer. What showed was whichever fragments won, which is most of what
     * "floating railings" looked like. Eleven of forty were in that state.
     *
     * Counted in vertices, because the geometry is merged per level and that is
     * all there is left to count. L1 was 39,384 with them, L2 5,904.
     *
     * 3,564 became 3,240 for one rail: #37, the L2 guard A102 draws along the
     * ADU stairwell's south wall (324 vertices). That wall stands on L1 and
     * rakes with the stair, so the rail hung flat at L2 over the flight, 7 ft up
     * at its foot. A stairwell wall from the other floor now stands in for any
     * rail along it.
     *
     * 3,240 became 3,492 for the guard Rev C adds on the main floor, where its
     * top landing drops to the lower flight (252 vertices).
     *
     * 3,492 became 2,232 for the five L2 rails of the old stair (252 each) that
     * Rev C left flat at L2 over the open stairwell.
     */
    // 39,384 on L1 and 5,904 on L2 before either rule.
    expect(built.railings["L1"]!.attributes.position!.count).toBeLessThan(23000);
    expect(built.railings["L2"]!.attributes.position!.count).toBe(2232);
  });

  it("keeps a rail that starts inside a wall and runs out into the open", () => {
    // Two-sided, and the half that matters: eight rails are PARTLY covered,
    // between 1 and 5 samples of 11, and each is a real rail at the top of a
    // cheek wall. Dropping those would be a louder bug than the one fixed.
    // (14,000 until Rev C took out rail #3's 2,052, and 13,000 until #4 went
    // flat on the landing, 1,800 fewer; those eight are unchanged.)
    expect(built.railings["L1"]!.attributes.position!.count).toBeGreaterThan(12000);
  });

  it("drops, rather than flattens, a rail whose rake cannot be read", () => {
    /*
     * Flattening to the level's floor was the first answer and it planted #3
     * and #16 — two short stubs at switchbacks — on the L1 slab with their own
     * stair 10.3 and 8.1 ft overhead: stray fence panels in the middle of the
     * paving. An omission is honest; a rail at an arbitrary height is not.
     *
     * Both are matched to a stair, so both went. #3 no longer needs to: it
     * sat at the main stair's west turn, which the model now has as a real
     * step, so its rake reads (flat, on step 1) and it is drawn. #16 sat at
     * the east stair's invented landing; S2 is one flight now, so its rake
     * reads too and none is left. A rail matched to NO stair still flattens to
     * the floor, which is right for a terrace guard.
     */
    const flatOnGround = model.railings.filter((r) => {
      const stair = stairAlong(model, r.a, r.b, 3, 0.6, r.level);
      if (stair === null) return false;
      const raw = stairProfile(model, r.a, r.b, stair, r.level);
      if (!raw || raw.length < 2) return false;
      const tops = rakeProfile(raw);
      const run = Math.hypot(r.b[0] - r.a[0], r.b[1] - r.a[1]);
      return run > 0.01 && Math.abs(tops[tops.length - 1]! - tops[0]!) / run > 1.5;
    });
    expect(flatOnGround).toHaveLength(0);
  });

  it("finds no rail left whose rake no stair could have", () => {
    /*
     * `stairProfile` answers with the nearest TREAD, so a short stub at a
     * switchback samples treads from both flights and returns the two heights
     * that meet there. Railing #3 is 0.8 ft long and its foot dropped 9.6 ft
     * across it — a rake of 11.5, drawn as a near-vertical rail in mid-air.
     * A 7"/8" stair is 0.875, so anything past MAX_STAIR_RAKE is a mis-match.
     *
     * Asserted against the model, so it stays meaningful if the railing
     * extraction changes what it finds. There were two; #3 reads now that the
     * main stair's west turning step exists, and #16 since S2 lost the landing
     * it never had.
     */
    const steep: string[] = [];
    for (const [i, r] of model.railings.entries()) {
      const stair = stairAlong(model, r.a, r.b, 3, 0.6, r.level);
      if (stair === null) continue;
      const raw = stairProfile(model, r.a, r.b, stair, r.level);
      if (!raw || raw.length < 2) continue;
      const tops = rakeProfile(raw);
      const run = Math.hypot(r.b[0] - r.a[0], r.b[1] - r.a[1]);
      if (run < 0.01) continue;
      const rake = Math.abs(tops[tops.length - 1]! - tops[0]!) / run;
      if (rake > 1.5) steep.push(`#${i} rake ${rake.toFixed(1)} over ${run.toFixed(1)} ft`);
    }
    expect(steep).toHaveLength(0);
  });
});
