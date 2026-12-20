/**
 * The main stair and the east entrance, against the sheets that state them.
 *
 * A303 Section 5 draws the main stair's treads every 7.333": 18 risers over
 * 11 ft. A201 dimensions the landing outside D101A 4.2865 ft below L2, which
 * is the 11th of those risers. The flights themselves are as built (Rev C). The plan-only reading had 16 risers of 8.25",
 * the door a foot above its landing, an open slot over its head, no glass, and
 * the outside landing hanging across the door head at L2.
 */
import { describe, it, expect } from "vitest";
import * as THREE from "three";
import { loadModel } from "./loadModel";
import { fromWire } from "../state/scheme";
import { drawnRailings, landingQuads, withoutDoorways } from "../geometry/buildFeatures";
import { buildGlazing } from "../geometry/buildGlazing";
import { frameToPage } from "../geometry/coords";

const model = loadModel();
const R = 11 / 18;
const L1 = model.levels.find((l) => l.id === "L1")!.elevation;
const L2 = model.levels.find((l) => l.id === "L2")!.elevation;
const s1 = model.stairs
  .filter((s) => s.stairId === "S1")
  .sort((a, b) => a.baseOffsetFt - b.baseOffsetFt);

/** D101A's placements: the L1 wall holds its foot, an L2 wall its head. */
const d101a = model.walls.flatMap((w) =>
  w.openings
    .filter((o) => o.ref === "D-36x84" && o.sill !== undefined && o.sill !== 0)
    .map((o) => ({ w, o })),
);

const area = (q: [number, number][]): number =>
  Math.abs(
    q.reduce(
      (s, p, i) => s + p[0] * q[(i + 1) % q.length]![1] - q[(i + 1) % q.length]![0] * p[1],
      0,
    ),
  ) / 2;

describe("the main stair, as built (Rev C)", () => {
  /*
   * The builder swapped the permit set's flights (tools/data/as-built.ts):
   * 11 risers straight along the north side to the entrance landing at D101A,
   * then 7 back west along the south side to the main floor. Still A303's
   * 18 risers of 7 1/3 in. The lower flight is recorded in two parts, split
   * where the main floor's top landing stops covering it.
   */
  it("climbs 11 risers to the entrance landing and 7 more to the main floor — 18 of 7 1/3 in", () => {
    expect(s1.map((f) => f.treads.length)).toEqual([3, 6, 6]);
    for (const f of s1) expect(f.riseFt * 12).toBeCloseTo(R * 12, 2);
    // 0 risers up, 4 (after the step between the two parts), and 11.
    expect(s1.map((f) => f.baseOffsetFt / R)).toEqual([0, 4, 11].map((n) => expect.closeTo(n, 2)));
    const last = s1.at(-1)!;
    expect(last.baseOffsetFt + (last.treads.length + 1) * last.riseFt).toBeCloseTo(L2 - L1, 3);
    // The part under the top landing, and only that part, is covered.
    expect(s1.map((f) => f.coveredAbove)).toEqual([true, false, false]);
  });

  it("turns on the entrance landing, wall to wall, at the 11th riser", () => {
    const pad = model.pads.find((p) => p.id === "PAD-S1")!;
    expect(pad.level).toBe("L1");
    expect(pad.offsetFt / R).toBeCloseTo(11, 2);
    // 3'-5" from the upper flight's first riser to the east wall, 7'-3" across
    // both flights.
    expect(area(pad.outline)).toBeCloseTo((41 * 87) / 144, 1);
    // Drawn as the pad, not again as a sliver between the two flights: the
    // only S1 landing quad left is the step between the lower flight's parts.
    const mine = landingQuads(model).filter((l) => Math.abs(l.topFt - (L1 + 4 * R)) < 0.01);
    expect(mine).toHaveLength(1);
    expect(mine[0]!.covered).toBe(true);
    expect(area(mine[0]!.quad)).toBeCloseTo((10 * 38) / 144, 1);
    expect(landingQuads(model).some((l) => Math.abs(l.topFt - (L1 + 11 * R)) < 0.01)).toBe(false);
  });
});

describe("D101A, the east entrance off the upper landing", () => {
  it("has its sill on the main stair's upper landing — two sheets, one height", () => {
    const foot = d101a.find((p) => p.w.level === "L1")!;
    expect(foot.o.sill).toBeCloseTo(6.7135, 4);
    const landing = L1 + s1[2]!.baseOffsetFt;
    expect(
      Math.abs(L1 + foot.o.sill! - landing) * 12,
      "inches between sill and landing",
    ).toBeLessThan(0.25);
  });

  it("is glass, and has a wall over its head", () => {
    expect(d101a.map((p) => p.w.level).sort()).toEqual(["L1", "L2"]);
    for (const p of d101a) expect(p.o.glazed, `${p.w.id}`).toBe(true);
    const head = d101a.find((p) => p.w.level === "L2")!;
    expect(head.o.sill).toBeCloseTo(6.7135 - 11, 4);
  });

  it("opens onto a landing at its own sill, which the site stair comes down to", () => {
    const pad = model.pads.find((p) => p.id === "PAD-D101A")!;
    expect(L2 + pad.offsetFt).toBeCloseTo(L1 + 6.7135, 4);
    const s5 = model.stairs.find((s) => s.stairId === "S5")!;
    expect(s5.baseOffsetFt).toBeCloseTo(pad.offsetFt, 4);
    expect(
      s5.baseOffsetFt + (s5.treads.length + 1) * s5.riseFt,
      "S5 tops out at the L2 deck",
    ).toBeCloseTo(0, 3);
    expect(
      area(pad.outline),
      "the landing, not the 10 SF of deck sliver read there",
    ).toBeGreaterThan(20);
  });

  it("keeps saved schemes painting the wall that was extended over it", () => {
    // Its id moved with its midpoint; schemes written before must still find it.
    const head = d101a.find((p) => p.w.level === "L2")!;
    const s = fromWire({ fi: { "stone-ashlar-sawn": ["W-L2-523x278-070"] } }, model);
    expect(s.finishOf[head.w.id]).toBe("stone-ashlar-sawn");
  });

  it("has no floor through it, and no rail across its glass at the floor line", () => {
    // The L2 slab reached into the wall and ran across the glass at 11 ft.
    const foot = d101a.find((p) => p.w.level === "L1")!;
    const frame = model.frames.find((f) => f.id === foot.w.frame)!;
    const a = frameToPage(foot.w.start, frame);
    const b = frameToPage(foot.w.end, frame);
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const at = foot.o.offset + 1.5;
    const p: [number, number] = [a[0] + ((b[0] - a[0]) * at) / L, a[1] + ((b[1] - a[1]) * at) / L];
    const l2 = model.levels.find((l) => l.id === "L2")!;
    const covers = (rects: readonly (readonly number[])[]) =>
      rects.some(
        (r) => p[0] >= r[0]! && p[0] <= r[0]! + r[2]! && p[1] >= r[1]! && p[1] <= r[1]! + r[3]!,
      );
    expect(covers(l2.slab), "the slab never reached the door — the cut proves nothing").toBe(true);
    expect(covers(withoutDoorways(l2.slab, model, l2.elevation)), "floor across the door").toBe(
      false,
    );

    // Each wall's pane runs to the floor line instead of stopping at a rail.
    const only = { ...model, walls: d101a.map((x) => ({ ...x.w, openings: [x.o] })) };
    const glass = buildGlazing(only).glass;
    const box = (g: THREE.BufferGeometry): THREE.Box3 => {
      g.computeBoundingBox();
      return g.boundingBox!;
    };
    const lower = box(glass["L1"]!);
    const upper = box(glass["L2"]!);
    expect((upper.min.y - lower.max.y) * 12, "inches of rail between the panes").toBeLessThan(0.5);
  });
});

describe("the rail across the gap between the Rev C flights", () => {
  it("stands flat on the entrance landing, not raked between the flights' treads", () => {
    const pad = model.pads.find((p) => p.id === "PAD-S1")!;
    const inside = ([x, y]: readonly [number, number]): boolean => {
      let hit = false;
      const q = pad.outline;
      for (let i = 0, j = q.length - 1; i < q.length; j = i++) {
        const [xi, yi] = q[i]!;
        const [xj, yj] = q[j]!;
        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
      }
      return hit;
    };
    const onLanding = drawnRailings(model, "L1").filter((r) => inside(r.a) && inside(r.b));
    expect(onLanding).toHaveLength(1);
    for (const y of onLanding[0]!.foot) expect(y).toBeCloseTo(L1 + 11 * R, 3);
  });
});
