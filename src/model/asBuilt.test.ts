/**
 * What the contractor built differently from the drawings, as Tommy reported
 * it with site photos (tools/data/as-built.ts): the garage apron made one flat
 * pad, and the west wall angled out so it runs into the north-west wall with
 * no step-in notch. And the builder's Rev C main stair.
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

describe("the main stair's surroundings, as built (Rev C)", () => {
  const ids = new Set(model.walls.map((w) => w.id));
  const doors = (id: string) => model.walls.find((w) => w.id === id)!.openings.map((o) => o.ref);

  it("has no storage 215 and no D101B wall", () => {
    for (const gone of ["W-L2-532x281-070", "W-L2-533x283-160", "W-L1-534x284-070"]) {
      expect(ids.has(gone), gone).toBe(false);
    }
    // The stub of the west wall still closes the stairwell's south-west corner.
    expect(ids.has("W-L1-535x281-070")).toBe(true);
    expect(doors("W-L1-535x281-070")).toEqual([]);
  });

  it("drops STOR. 215 from the rooms, so no label sits on the stair's top landing", () => {
    expect(model.rooms.map((r) => r.num)).not.toContain("215");
  });

  it("moved the coat closet's east wall 16 in west, door and all", () => {
    const [a, b] = ends("W-L1-535x283-070");
    const [c] = ends("W-L1-535x281-070");
    // Parallel to the old wall line, 16 in further from the stair.
    const R = (20.3 * Math.PI) / 180;
    const s = (p: [number, number]) =>
      ((p[0] - -531.015) * Math.cos(R) - (p[1] - 280.767) * Math.sin(R)) * 12;
    expect(s(a) - s(c)).toBeCloseTo(-16, 0);
    expect(s(b) - s(c)).toBeCloseTo(-16, 0);
    // The closet keeps its 48 in door, recentred in the shorter wall.
    expect(doors("W-L1-537x285-160")).toEqual(["D-48x84"]);
  });

  it("keeps the old west wall's finish on what is left of it", () => {
    const report = { exact: 0, remapped: 0, dropped: 0 };
    const s = fromWire({ fi: { "paint-charcoal": ["W-L1-534x284-070"] } }, model, report);
    expect(report.dropped).toBe(0);
    expect(s.finishOf["W-L1-535x281-070"]).toBe("paint-charcoal");
  });

  it("has no main-floor rail out over the open stairwell", () => {
    /*
     * East of the top landing (s > -1) the well is open from L1 to the roof, so
     * an L2 rail there is drawn flat at L2 in mid-air. Five from the old layout
     * were, running 5 ft out from the main floor. Only the landing's edge
     * guard, at s = -1, may stand on the well's boundary.
     */
    const R = (20.3 * Math.PI) / 180;
    const st = ([x, y]: readonly [number, number]) => {
      const dx = (x - -531.015) * 12;
      const dy = (y - 280.767) * 12;
      return [dx * Math.cos(R) - dy * Math.sin(R), dx * Math.sin(R) + dy * Math.cos(R)] as const;
    };
    const over = model.railings.filter((r) => {
      if (r.level !== "L2") return false;
      const [s, t] = st([(r.a[0] + r.b[0]) / 2, (r.a[1] + r.b[1]) / 2]);
      return s > 0 && s < 99 && t > -18 && t < 67;
    });
    expect(over).toEqual([]);
  });
});
