import { describe, expect, it } from "vitest";
import { NORTH_IS_MEASURED, NORTH_OFFSET_DEG, compassLabel } from "./solar";

/**
 * What is left of the solar module after the study was removed.
 *
 * The 23 tests that checked sun position against closed-form solstice
 * altitudes, published solar noons and the daylight-saving calendar are in
 * commit 7d3ec48 along with the code they covered. Nothing here is a
 * regression risk for those; this is a compass-point lookup and two constants
 * the UI reads to describe itself honestly.
 */
describe("compassLabel", () => {
  it("names the sixteen points", () => {
    expect(compassLabel(0)).toBe("N");
    expect(compassLabel(90)).toBe("E");
    expect(compassLabel(180)).toBe("S");
    expect(compassLabel(270)).toBe("W");
    expect(compassLabel(135)).toBe("SE");
    expect(compassLabel(225)).toBe("SW");
  });

  it("wraps instead of falling off either end", () => {
    // The azimuth slider runs 0..359 and the value is rounded, so 359.6 is
    // reachable; an unwrapped index would read past the end of the array.
    expect(compassLabel(359)).toBe("N");
    expect(compassLabel(360)).toBe("N");
    expect(compassLabel(-1)).toBe("N");
    expect(compassLabel(-90)).toBe("W");
    expect(compassLabel(720 + 45)).toBe("NE");
  });

  it("rounds to the nearest point rather than truncating", () => {
    // 11.25 is the boundary between N and NNE; 11.3 must land on NNE.
    expect(compassLabel(11)).toBe("N");
    expect(compassLabel(12)).toBe("NNE");
  });
});

describe("the north offset stays honest", () => {
  it("is not claimed to be measured while it is an assumption", () => {
    /*
     * A documentation gate. `NORTH_OFFSET_DEG` is 0 because the drawings do
     * not record whether their north is true north — see the file header for
     * what was actually checked on A002. The compass caption reads
     * NORTH_IS_MEASURED, so flipping it without doing the survey would make
     * the screen assert something nobody established.
     *
     * If you are here because this test failed: good. It means someone set
     * NORTH_IS_MEASURED, which is only legitimate alongside a real bearing in
     * NORTH_OFFSET_DEG and a note in the header saying where it came from.
     * Update this test then, deliberately.
     */
    expect(NORTH_OFFSET_DEG).toBe(0);
    expect(NORTH_IS_MEASURED).toBe(false);
  });
});
