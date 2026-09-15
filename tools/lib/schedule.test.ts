/**
 * The contractor schedule's three load-bearing measurements.
 *
 * This feeds a document a builder prices off, so the failures that matter are
 * the quiet ones: an area that looks plausible but treats a raked wall as a
 * rectangle, a deduction that takes off more window than the wall ever had, or
 * an exterior test that trusts the drawing's wall-type labels.
 */
import { describe, it, expect } from "vitest";
import { loadModel } from "../../src/model/loadModel.ts";
import { wallFaces } from "../../src/geometry/buildWalls.ts";
import { planOffset } from "../../src/geometry/coords.ts";
import { areaUnderTop, buildSchedule, ELEVATION_ORDER } from "./schedule.ts";

const model = loadModel();
const meta = { schemeName: "test", sourceFile: "test.json" };
const empty = buildSchedule(model, {}, meta);
const kindOf = new Map(model.walls.map((w) => [w.id, w.kind]));

describe("what counts as exterior", () => {
  it("includes every wall with a face on the weather, and nothing else", () => {
    const faces = wallFaces(model, planOffset(model));
    for (const w of empty.walls) {
      expect(faces.get(w.id)?.outer, `${w.tag} ${w.id} has no outdoor face`).toBeTruthy();
    }
    // Two-sided: an interior partition with no weather face must be absent.
    const inScope = new Set(empty.walls.map((w) => w.id));
    const indoor = model.walls.filter((w) => !faces.get(w.id)?.outer);
    expect(indoor.length).toBeGreaterThan(0);
    for (const w of indoor) expect(inScope.has(w.id), `${w.id} is indoors`).toBe(false);
  });

  it("does not go by the drawing's wall-type label", () => {
    /*
     * Six of this house's outer walls are drawn `interior-2x4` — four of them
     * the ADU's. A kind-based test drops them from the schedule entirely, and
     * they are real exterior area someone has to clad.
     */
    const mislabelled = empty.walls.filter((w) => kindOf.get(w.id) === "interior-2x4");
    expect(mislabelled.length).toBe(6);
  });
});

describe("area under the wall's top edge", () => {
  it("integrates a raked head instead of calling it a rectangle", () => {
    const raked = empty.walls
      .filter((w) => w.maxH - w.minH > 1)
      .sort((a, b) => b.maxH - b.minH - (a.maxH - a.minH))[0];
    expect(raked, "no raked wall in the model — this test has lost its subject").toBeDefined();
    const w = raked!;
    // Strictly between the two rectangles it is NOT. On W-28 that is
    // 56.2 < 105.2 < 113.9 — a rectangle at maxH overstates by 8.7 sf.
    expect(w.grossSf).toBeGreaterThan(w.lengthFt * w.minH);
    expect(w.grossSf).toBeLessThan(w.lengthFt * w.maxH);
  });

  it("is exactly the rectangle when the head is flat", () => {
    // Tested on the integrator itself rather than on a schedule row: a row's
    // length and area are each rounded to 0.1, so multiplying the rounded
    // length and comparing to the rounded area compares two different things.
    expect(areaUnderTop(null, 11, 4.34)).toEqual({ grossSf: 4.34 * 11, minH: 11, maxH: 11 });
    const flat = areaUnderTop(
      [
        [0, 9],
        [1, 9],
      ],
      9,
      10,
    );
    expect(flat.grossSf).toBeCloseTo(90, 6);
  });

  it("averages a linear rake and follows a step", () => {
    // A straight rake from 10 to 20 over a 10 ft wall is the trapezoid: 150.
    const rake = areaUnderTop(
      [
        [0, 10],
        [1, 20],
      ],
      20,
      10,
    );
    expect(rake.grossSf).toBeCloseTo(150, 6);
    expect(rake.minH).toBe(10);
    expect(rake.maxH).toBe(20);

    // A step at halfway: 5 ft at 10 plus 5 ft at 20 is 150 too — so the step
    // must be a PAIR of points a hair apart, or the integral smears it into
    // the same answer as a rake and the distinction is lost.
    const step = areaUnderTop(
      [
        [0, 10],
        [0.5, 10],
        [0.5, 20],
        [1, 20],
      ],
      20,
      10,
    );
    expect(step.grossSf).toBeCloseTo(150, 6);
    // Where they differ: shift the step to 80% along and a rake cannot match.
    const late = areaUnderTop(
      [
        [0, 10],
        [0.8, 10],
        [0.8, 20],
        [1, 20],
      ],
      20,
      10,
    );
    expect(late.grossSf).toBeCloseTo(0.8 * 10 * 10 + 0.2 * 10 * 20, 6);
    expect(late.grossSf).toBeLessThan(rake.grossSf);
  });
});

describe("opening deductions", () => {
  it("deducts the punched size, not the nominal leaf", () => {
    /*
     * D101A crosses a floor line: a 3 x 7 door whose host tops out at 11 ft
     * holds only 4.27 ft of it. `wallShape` clamps the hole, so the deduction
     * has to clamp with it — taking the full 21 sf off would credit this wall
     * with 8 sf of window it does not have.
     */
    const host = empty.walls.find((w) => w.id === "W-L1-522x280-070");
    expect(host, "D101A's host is gone — re-derive, do not re-point").toBeDefined();
    const spec = model.openings["D-36x84"]!;
    const nominal = spec.width * spec.height;
    expect(host!.openSf).toBeGreaterThan(0);
    expect(host!.openSf).toBeLessThan(nominal);
    expect(host!.openSf).toBeCloseTo(spec.width * (host!.maxH - 0.02 - 6.7135), 1);
  });

  it("prints columns that add up exactly", () => {
    /*
     * Not approximately. Someone pricing this will check gross minus openings
     * against net, and a 0.1 sf mismatch — which is what rounding the three
     * independently produced on W-46 — makes them distrust the whole page.
     */
    for (const w of empty.walls) {
      expect(w.netSf, `${w.tag}: ${w.grossSf} - ${w.openSf} != ${w.netSf}`).toBe(
        Math.max(0, Math.round((w.grossSf - w.openSf) * 10) / 10),
      );
      expect(w.netSf, w.tag).toBeGreaterThanOrEqual(0);
    }
  });

  it("ignores an opening with no sill, which punches nothing", () => {
    // W-18x34 has sill null in the model, so it cuts no hole and must not be
    // deducted anywhere. If it ever gains a sill this goes red on purpose.
    const unpositioned = Object.entries(model.openings).filter(([, s]) => s.sill === null);
    expect(unpositioned.length).toBeGreaterThan(0);
    const ids = new Set(unpositioned.map(([id]) => id));
    for (const w of empty.walls) {
      for (const ref of w.openings) expect(ids.has(ref), `${w.tag} deducted ${ref}`).toBe(false);
    }
  });
});

describe("tags", () => {
  it("walk one elevation at a time", () => {
    let last = -1;
    for (const w of empty.walls) {
      const i = ELEVATION_ORDER.indexOf(w.facing);
      expect(i, `${w.tag} faces ${w.facing}, out of order`).toBeGreaterThanOrEqual(last);
      last = i;
    }
  });

  it("number from one with no gaps", () => {
    expect(empty.walls.map((w) => w.tag)).toEqual(
      empty.walls.map((_, i) => `W-${String(i + 1).padStart(2, "0")}`),
    );
  });
});

describe("scheme wire forms", () => {
  it("reads the inverted map the app writes", () => {
    const id = empty.walls[0]!.id;
    const s = buildSchedule(model, { fi: { "stone-pale": [id] } }, meta);
    expect(s.walls.find((w) => w.id === id)!.finish).toBe("stone-pale");
    expect(s.walls.find((w) => w.id === id)!.finishLabel).toBe("Pale limestone");
  });

  it("still reads the legacy wall -> finish map", () => {
    // Old saves use `f`. Dropping support would silently unpaint them, which
    // looks like a scheme that was never saved rather than one that failed.
    const id = empty.walls[0]!.id;
    const s = buildSchedule(model, { f: { [id]: "stone-pale" } }, meta);
    expect(s.walls.find((w) => w.id === id)!.finish).toBe("stone-pale");
  });

  it("leaves a wall unspecified when the scheme says nothing", () => {
    expect(empty.walls.every((w) => w.finish === null)).toBe(true);
  });
});
