/**
 * What the contractor built differently from the drawings, as Tommy reported
 * it with site photos (tools/data/as-built.ts): the garage apron made one flat
 * pad, and the west wall angled out so it runs into the north-west wall with
 * no step-in notch.
 */
import { describe, it, expect } from "vitest";
import { loadModel } from "./loadModel";
import { fromWire } from "../state/scheme";
import { frameToPage } from "../geometry/coords";

const model = loadModel();
const ends = (id: string): [[number, number], [number, number]] => {
  const w = model.walls.find((x) => x.id === id);
  expect(w, `${id} is gone`).toBeTruthy();
  const f = model.frames.find((x) => x.id === w!.frame)!;
  return [frameToPage(w!.start, f), frameToPage(w!.end, f)];
};
const covers = (rects: readonly (readonly number[])[], p: readonly [number, number]): boolean =>
  rects.some(
    (r) => p[0] >= r[0]! && p[0] <= r[0]! + r[2]! && p[1] >= r[1]! && p[1] <= r[1]! + r[3]!,
  );

describe("the garage apron, as built", () => {
  it("has no walls across it, and is paved where the gap between them was", () => {
    // The strip A102 draws between the driveway and the garage pad.
    const inStrip = (p: [number, number]) => p[0] > -561 && p[0] < -543 && p[1] > 256 && p[1] < 263;
    const across = model.walls.filter((w) => {
      const f = model.frames.find((x) => x.id === w.frame)!;
      const [a, b] = [frameToPage(w.start, f), frameToPage(w.end, f)];
      return inStrip([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
    });
    expect(across.map((w) => w.id)).toEqual([]);
    for (const p of [
      [-558.5, 261],
      [-555, 260],
      [-548, 259.5],
      [-546, 262.5],
    ] as [number, number][]) {
      expect(covers(model.driveway.rects, p), `no paving at ${p}`).toBe(true);
    }
  });

  it("leaves the ADU stair beside it as drawn", () => {
    const s3 = model.stairs.filter((s) => s.stairId === "S3");
    expect(s3.map((f) => f.treads.length)).toEqual([7, 14]);
  });
});

describe("the west wall, as built", () => {
  const nw = { L1: "W-L1-569x308-070", L2: "W-L2-569x308-070" };
  const sw = { L1: "W-L1-572x296-085", L2: "W-L2-572x296-085" };

  it("runs on into the north-west wall at an angle, with no notch between them", () => {
    for (const level of ["L1", "L2"] as const) {
      const [, swEnd] = ends(sw[level]);
      const [nwStart] = ends(nw[level]);
      expect(Math.hypot(swEnd[0] - nwStart[0], swEnd[1] - nwStart[1]), level).toBeLessThan(0.01);
      // Pivoted on its south end, from 80 degrees to about 84.5: a slight angle
      // against the north-west wall's 70.
      const [s, e] = ends(sw[level]);
      const bearing = (Math.atan2(e[1] - s[1], e[0] - s[0]) * 180) / Math.PI;
      expect(bearing, level).toBeGreaterThan(84);
      expect(bearing, level).toBeLessThan(85);
    }
    // Nothing still ends at the old notch.
    for (const w of model.walls) {
      const f = model.frames.find((x) => x.id === w.frame)!;
      for (const p of [frameToPage(w.start, f), frameToPage(w.end, f)]) {
        expect(Math.hypot(p[0] - -570.08, p[1] - 301.46), w.id).toBeGreaterThan(0.5);
      }
    }
  });

  it("has floor out to it on both levels", () => {
    for (const level of ["L1", "L2"] as const) {
      const [s, e] = ends(sw[level]);
      const slab = model.levels.find((l) => l.id === level)!.slab;
      for (let t = 0.1; t <= 0.95; t += 0.05) {
        const p: [number, number] = [s[0] + (e[0] - s[0]) * t, s[1] + (e[1] - s[1]) * t];
        expect(covers(slab, p), `${level} floor stops short of the wall at ${t.toFixed(2)}`).toBe(
          true,
        );
      }
    }
  });

  it("keeps the finishes saved on the walls that moved", () => {
    const report = { exact: 0, remapped: 0, dropped: 0 };
    const s = fromWire(
      { fi: { "render-white": ["W-L1-571x295-080", "W-L2-571x295-080", "W-L2-565x300-160"] } },
      model,
      report,
    );
    expect(report.dropped).toBe(0);
    expect(Object.keys(s.finishOf).sort()).toEqual([
      "W-L1-572x296-085",
      "W-L2-565x300-159",
      "W-L2-572x296-085",
    ]);
  });
});
