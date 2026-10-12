/**
 * The main stair and the east entrance, against the sheets that state them.
 *
 * A303 Section 5 draws the main stair's treads every 7.333": 18 risers over
 * 11 ft. A201 dimensions the landing outside D101A 4.2865 ft below L2, which
 * is the 11th of those risers. The plan-only reading had 16 risers of 8.25",
 * the door a foot above its landing, an open slot over its head, no glass, and
 * the outside landing hanging across the door head at L2.
 */
import { describe, it, expect } from "vitest";
import * as THREE from "three";
import { loadModel } from "./loadModel";
import { fromWire } from "../state/scheme";
import { landingQuads, withoutDoorways } from "../geometry/buildFeatures";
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

describe("the main stair, as A303 Section 5 draws it", () => {
  it("turns twice: a step, six treads, a step, six treads — 18 risers of 7 1/3 in", () => {
    expect(s1.map((f) => f.treads.length)).toEqual([1, 6, 1, 6]);
    for (const f of s1) expect(f.riseFt * 12).toBeCloseTo(R * 12, 2);
    // Each flight starts where the one below left off: 0, 2, 9 and 11 risers up.
    expect(s1.map((f) => f.baseOffsetFt / R)).toEqual(
      [0, 2, 9, 11].map((n) => expect.closeTo(n, 2)),
    );
    const last = s1.at(-1)!;
    expect(last.baseOffsetFt + (last.treads.length + 1) * last.riseFt).toBeCloseTo(L2 - L1, 3);
  });

  it("lands on three landings the size of the boxes between their risers", () => {
    const mine = landingQuads(model).filter((l) =>
      [2, 9, 11].some((n) => Math.abs(l.topFt - (L1 + n * R)) < 0.01),
    );
    expect(mine.map((l) => Number(((l.topFt - L1) / R).toFixed(2)))).toEqual([2, 9, 11]);
    // West, east and upper landings: about 36.5x36.5, 37.6x36.5 and 39.1x39.7
    // inches. Each nosing is drawn as a double line half an inch apart, so the
    // boxes are good to a few tenths of a square foot — and the tread-to-tread
    // quad this replaced gave a 1-3 SF sliver.
    const expected = [9.25, 9.53, 10.78];
    mine.forEach((l, i) =>
      expect(Math.abs(area(l.quad) - expected[i]!), `landing ${i}`).toBeLessThan(0.3),
    );
    // The west landing and its step are under storage 215's floor.
    expect(mine.map((l) => l.covered)).toEqual([true, false, false]);
  });
});

describe("D101A, the east entrance off the upper landing", () => {
  it("has its sill on the main stair's upper landing — two sheets, one height", () => {
    const foot = d101a.find((p) => p.w.level === "L1")!;
    expect(foot.o.sill).toBeCloseTo(6.7135, 4);
    const landing = L1 + s1[3]!.baseOffsetFt;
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
