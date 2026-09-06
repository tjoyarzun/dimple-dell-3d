import { describe, it, expect } from "vitest";
import { formatFeetInches, readDimensions, expandOverride } from "./dimensions.ts";
import type { DxfEntity } from "./dxf.ts";

describe("formatFeetInches", () => {
  it("writes whole feet and inches", () => {
    expect(formatFeetInches(4)).toBe("4'-0\"");
    expect(formatFeetInches(4 + 4 / 12)).toBe("4'-4\"");
  });

  it("reduces the fraction", () => {
    expect(formatFeetInches(11 + 6.125 / 12)).toBe("11'-6 1/8\"");
    expect(formatFeetInches(3 + 0.5 / 12)).toBe("3'-0 1/2\""); // 4/8 -> 1/2
    expect(formatFeetInches(3 + 0.75 / 12)).toBe("3'-0 3/4\""); // 6/8 -> 3/4
  });

  /**
   * The sheet rounds to 1/8", so the label must too. The DXF holds exact
   * geometry the drawing deliberately does not print.
   */
  it("rounds to 1/8\" the way the sheet's dimension style does", () => {
    expect(formatFeetInches(649.9375 / 12)).toBe("54'-2\""); // stored 54'-1 15/16"
    expect(formatFeetInches((6 * 12 + 10.0625) / 12)).toBe("6'-10 1/8\"");
    expect(formatFeetInches((21 * 12 + 7.4375) / 12)).toBe("21'-7 1/2\"");
    expect(formatFeetInches((1 * 12 + 1.8125) / 12)).toBe("1'-1 7/8\"");
  });

  it("carries a rounded-up inch into the feet", () => {
    // The trap: rounding inches separately prints 11'-12".
    expect(formatFeetInches(11.99999)).toBe("12'-0\"");
    expect(formatFeetInches(4 + 11.999 / 12)).toBe("5'-0\"");
  });

  it("matches the values the sheet actually prints", () => {
    // Sampled from A101/A102 code-42 values, in feet.
    expect(formatFeetInches(51.993 / 12)).toBe("4'-4\"");
    expect(formatFeetInches(138.0993 / 12)).toBe("11'-6 1/8\"");
    expect(formatFeetInches(180.7202 / 12)).toBe("15'-0 3/4\"");
  });
});

describe("readDimensions", () => {
  const dim = (over: Partial<DxfEntity> = {}): DxfEntity => ({
    type: "DIMENSION",
    layer: "A-ANNO-DIMS-48",
    measurement: 120, // inches -> 10 ft
    dimA: [0, 0],
    dimB: [120, 0],
    ...over,
  });

  it("reads the measured value rather than any drawn text", () => {
    const [d] = readDimensions([dim()], null);
    expect(d?.valueFt).toBe(10);
    expect(d?.label).toBe("10'-0\"");
  });

  it("lets a text override win over the number", () => {
    // "EQ" and "V.I.F." withhold a number on purpose.
    const [d] = readDimensions([dim({ override: "V.I.F." })], null);
    expect(d?.label).toBe("V.I.F.");
    expect(d?.overridden).toBe(true);
    expect(d?.valueFt).toBe(10);
  });

  it("treats '<>' as no override — it means 'use the measurement'", () => {
    const [d] = readDimensions([dim({ override: "<>" })], null);
    expect(d?.label).toBe("10'-0\"");
    expect(d?.overridden).toBe(false);
  });

  it("skips entities missing a value or an endpoint", () => {
    expect(readDimensions([dim({ measurement: undefined })], null)).toHaveLength(0);
    expect(readDimensions([dim({ dimB: undefined })], null)).toHaveLength(0);
  });

  it("drops runs shorter than the minimum", () => {
    expect(readDimensions([dim({ measurement: 6 })], null, 1)).toHaveLength(0);
  });

  it("clips to the building extent", () => {
    const inside = { x0: -10, y0: -10, x1: 20, y1: 20 };
    expect(readDimensions([dim()], inside)).toHaveLength(1);
    expect(readDimensions([dim({ dimA: [12000, 0], dimB: [12120, 0] })], inside)).toHaveLength(0);
  });

  it("collapses a run duplicated in either direction", () => {
    const flipped = dim({ dimA: [120, 0], dimB: [0, 0] });
    expect(readDimensions([dim(), dim(), flipped], null)).toHaveLength(1);
  });
});

describe("expandOverride", () => {
  const measured = "4'-4\"";

  it("treats an empty or <> override as no override", () => {
    expect(expandOverride(undefined, measured)).toEqual({ label: measured, overridden: false });
    expect(expandOverride("<>", measured)).toEqual({ label: measured, overridden: false });
  });

  it("expands the sheet's stacked notes, keeping the measurement", () => {
    // Real values from A101/A102. `\X` separates text above/below the line.
    expect(expandOverride("<>\\XCLR.", measured).label).toBe("4'-4\" CLR.");
    expect(expandOverride("<>\\XEXTEND AS REQ.", measured).label).toBe("4'-4\" EXTEND AS REQ.");
  });

  it("lets a note with no <> replace the number entirely", () => {
    // "EQ" and "V.I.F." withhold a measurement on purpose.
    expect(expandOverride("EQ", measured)).toEqual({ label: "EQ", overridden: true });
    expect(expandOverride("V.I.F.", measured)).toEqual({ label: "V.I.F.", overridden: true });
  });

  it("strips MTEXT formatting codes", () => {
    expect(expandOverride("\\A1;{<>}", measured).label).toBe(measured);
  });
});
