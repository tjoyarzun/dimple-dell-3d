import { describe, it, expect } from "vitest";
import { outline } from "./outline";

const length = (segs: number[][]) =>
  segs.reduce((n, s) => n + Math.hypot(s[2]! - s[0]!, s[3]! - s[1]!), 0);

describe("outline", () => {
  it("traces a rectangle's perimeter", () => {
    expect(length(outline([[0, 0, 2, 1]]))).toBeCloseTo(6, 6);
  });

  it("draws no seam between rectangles that touch", () => {
    // Two 1x1 squares side by side are one 2x1 outline, not two squares.
    expect(
      length(
        outline([
          [0, 0, 1, 1],
          [1, 0, 1, 1],
        ]),
      ),
    ).toBeCloseTo(6, 6);
  });

  it("traces a hole as well as the outside", () => {
    const ring: [number, number, number, number][] = [
      [0, 0, 3, 1],
      [0, 2, 3, 1],
      [0, 1, 1, 1],
      [2, 1, 1, 1],
    ];
    expect(length(outline(ring))).toBeCloseTo(12 + 4, 6);
  });
});
