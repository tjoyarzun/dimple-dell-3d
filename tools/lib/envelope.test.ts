/**
 * The perimeter trace, and the registration it depends on.
 *
 * These matter because an envelope is a BARRIER. A trace that is merely
 * approximate does not leave a room leaking — it walls that room out of the
 * building, which is worse than the leak it was meant to fix. So the tests are
 * about the two ways this can be silently wrong: a registration that looks
 * plausible and is feet off, and a trace that does not actually close.
 */
import { describe, it, expect } from "vitest";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { registerByGrid, traceEnvelope, shoelace } from "./envelope.ts";
import { readDxf, segmentsOnLayers, type Seg } from "./dxf.ts";

const OUT = join(import.meta.dirname, "..", "out");
const has = (f: string): boolean => existsSync(join(OUT, f));

/** A closed rectangle of linework, as four segments. */
const box = (x0: number, y0: number, x1: number, y1: number): Seg[] => [
  { a: [x0, y0], b: [x1, y0], layer: "T" },
  { a: [x1, y0], b: [x1, y1], layer: "T" },
  { a: [x1, y1], b: [x0, y1], layer: "T" },
  { a: [x0, y1], b: [x0, y0], layer: "T" },
];

describe("traceEnvelope", () => {
  it("traces a closed rectangle at very nearly its own area", () => {
    const t = traceEnvelope(box(0, 0, 40, 30), { minSF: 100 })!;
    expect(t).not.toBeNull();
    // 1,200 SF, plus the half-cell the raster adds around the linework.
    expect(t.rasterSF).toBeGreaterThan(1100);
    expect(t.rasterSF).toBeLessThan(1250);
    // Four corners, give or take the raster's stair-stepping.
    expect(t.polygon.length).toBeLessThanOrEqual(8);
    expect(t.polygonSF).toBeGreaterThan(1100);
  });

  it("REFUSES linework with a hole in it, rather than tracing something", () => {
    /*
     * The whole failure mode. A perimeter with a 6 ft gap floods straight
     * through, and a trace of that is not a perimeter — it is the outline of
     * the padded grid. Returning null is what makes the caller say so.
     */
    const open = box(0, 0, 40, 30).filter((_, i) => i !== 0);
    const patched: Seg[] = [
      ...open,
      { a: [0, 0], b: [17, 0], layer: "T" },
      { a: [23, 0], b: [40, 0], layer: "T" },
    ];
    expect(traceEnvelope(patched, { minSF: 100 })).toBeNull();
  });

  it("refuses an area too small to be a building", () => {
    expect(traceEnvelope(box(0, 0, 4, 4), { minSF: 500 })).toBeNull();
  });

  it("refuses empty linework instead of throwing", () => {
    expect(traceEnvelope([])).toBeNull();
  });

  it("keeps the simplified polygon close to the raster it came from", () => {
    // Simplification is where a trace can quietly lose a bay window or a wing.
    const t = traceEnvelope([...box(0, 0, 40, 30)], { minSF: 100 })!;
    expect(Math.abs(t.polygonSF - t.rasterSF) / t.rasterSF).toBeLessThan(0.15);
  });
});

describe("shoelace", () => {
  it("measures a rectangle", () => {
    expect(
      Math.abs(
        shoelace([
          [0, 0],
          [10, 0],
          [10, 5],
          [0, 5],
        ]),
      ),
    ).toBeCloseTo(50, 6);
  });
});

describe("registerByGrid, against the real sheets", () => {
  /*
   * Skipped rather than failed when the DXFs are absent: they are gitignored
   * (a DXF of a floor plan IS the floor plan — see README > Privacy), so a
   * fresh clone has not run `pnpm dxf:convert` yet.
   */
  const ready = has("a050.dxf") && has("a101.dxf") && has("a102.dxf");

  it.skipIf(!ready)("registers A050 onto the floor plans EXACTLY", () => {
    /*
     * A050 is drawn about 605 ft away in X from A101, which is why the offset
     * went unnoticed: its coordinates look perfectly plausible. The grid is the
     * datum the drawing itself uses to relate its sheets, so this is a
     * measurement rather than a fit — and the residual says which.
     */
    const reg = registerByGrid(join(OUT, "a050.dxf"), join(OUT, "a101.dxf"))!;
    expect(reg).not.toBeNull();
    expect(reg.lines).toBeGreaterThanOrEqual(12);
    expect(reg.residualFt).toBeLessThan(0.01);
    expect(reg.dx).toBeCloseTo(-604.87, 1);
    expect(reg.dy).toBeCloseTo(0, 2);
  });

  it.skipIf(!ready)("finds no offset between sheets already in one space", () => {
    // A101, A102 and A103 share a coordinate space; only A050 is displaced.
    const reg = registerByGrid(join(OUT, "a102.dxf"), join(OUT, "a101.dxf"))!;
    expect(reg.residualFt).toBeLessThan(0.01);
    expect(Math.hypot(reg.dx, reg.dy)).toBeLessThan(0.01);
  });

  it.skipIf(!ready)("closes the footing plan, which the floor plans do not", () => {
    /*
     * The measurement behind the whole approach. `agent-docs/extraction.md`
     * records four failed attempts on A101/A102; the footing plan closes first
     * time because a foundation has no doorways to leak through.
     */
    const fndn = segmentsOnLayers(readDxf(join(OUT, "a050.dxf")), new Set(["S-FNDN"]));
    const traced = traceEnvelope(fndn);
    expect(traced, "A050 no longer encloses anything").not.toBeNull();
    expect(traced!.rasterSF).toBeGreaterThan(1800);
    expect(traced!.rasterSF).toBeLessThan(2600);

    // And the floor plan does not close, however many wall layers are thrown at it.
    const walls = segmentsOnLayers(
      readDxf(join(OUT, "a102.dxf")),
      new Set(["A-WALL", "I-WALL", "S-FNDN", "A-GENM"]),
    );
    const open = traceEnvelope(walls, { minSF: 800 });
    expect(open, "A102's perimeter now closes — the envelope can come from there").toBeNull();
  });
});
