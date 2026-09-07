/**
 * Stair assembly, where the drawing is ambiguous by nature.
 *
 * Each sheet is cut at its own floor, so a flight appears twice at two
 * different lengths, is labelled UP or DN on at most one of them, and shares a
 * stairwell with flights of an entirely different stair. Three bugs came out of
 * that, and each one is pinned here.
 */
import { describe, it, expect } from "vitest";
import { assembleStairs, type StairRun, type DirectionLabel } from "./features.ts";

const LEVELS = { L1: -11, L2: 0 };

/** A flight of `n` treads from `at`, running along `dir`, `width` wide. */
function flight(
  at: [number, number],
  dir: [number, number],
  n: number,
  width = 3,
  goingFt = 0.85,
): StairRun {
  const len = Math.hypot(dir[0], dir[1]);
  const ux = dir[0] / len;
  const uy = dir[1] / len;
  // Treads run across the direction of travel.
  const px = -uy * (width / 2);
  const py = ux * (width / 2);
  const treads: [number, number, number, number][] = [];
  for (let i = 0; i < n; i++) {
    const cx = at[0] + ux * goingFt * i;
    const cy = at[1] + uy * goingFt * i;
    treads.push([cx - px, cy - py, cx + px, cy + py]);
  }
  return { treads };
}

describe("assembleStairs", () => {
  it("joins two flights across a quarter-turn landing", () => {
    /*
     * The ADU stair. Its flights' end treads are 7.06 ft apart — the drawn gap
     * across its landing — which a 5 ft join radius could never bridge, so the
     * one stair from the garage down to the ADU arrived as two.
     */
    const up = flight([0, 0], [0, 1], 7); // head at (0, 5.1)
    // Foot 7.06 ft from that head, the gap this drawing actually has.
    const across = flight([4.3, 10.7], [1, 0], 14);
    // As drawn: the lower flight is on both sheets, the upper one only on the
    // sheet above it — which is what makes the assembled stair span the levels.
    const stairs = assembleStairs(
      [
        { level: "L1", runs: [up], labels: [] },
        { level: "L2", runs: [up, across], labels: [] },
      ],
      LEVELS,
      11,
    );
    expect(new Set(stairs.map((s) => s.stairId)).size, "one stair, two flights").toBe(1);
    expect(stairs).toHaveLength(2);
    // 7 + 14 treads plus a riser per flight, over 11 ft.
    expect(stairs[0]!.riseFt * 12).toBeCloseTo((11 / 23) * 12, 2);
  });

  it("lets the nearest flight claim a landing, and leaves the loser out", () => {
    /*
     * The reason distance alone cannot decide.
     *
     * On this drawing the main stair's upper flight has its foot 4.2 ft from
     * its own lower flight's head AND 6.4 ft from the head of an unrelated
     * stair across the corridor. Both look exactly like a landing, and the
     * false one is CLOSER than the ADU stair's real 7.06 ft landing, so no
     * threshold separates them. What does is that a flight has at most one
     * flight below it: the shortest link is taken first and the other then has
     * nowhere to go.
     */
    const lower = flight([0, 0], [1, 0], 7); // head at (5.1, 0)
    const upper = flight([5.1, 4.2], [-1, 0], 7); // foot 4.2 ft from that head
    const stranger = flight([11.5, 9.3], [0, -1], 7); // head 6.4 ft from the same foot
    const stairs = assembleStairs(
      [{ level: "L1", runs: [lower, upper, stranger], labels: [] }],
      LEVELS,
      11,
    );
    const groups = new Map<string, number>();
    for (const s of stairs) groups.set(s.stairId, (groups.get(s.stairId) ?? 0) + 1);
    expect([...groups.values()].sort(), "one stair of two flights, one of one").toEqual([1, 2]);
  });

  it("gives an UP label to the one flight it is nearest, not to every flight in range", () => {
    /*
     * The main stair is a switchback labelled once, at the foot of its lower
     * flight. Both flights were within 14 ft of that label, so both read it and
     * both climbed the same way — and two parallel flights climbing in the same
     * direction is not a stair. Here the label sits at the lower flight's foot;
     * the upper flight must NOT take it and must keep its drawn order.
     */
    const lower = flight([0, 0], [1, 0], 7);
    const upper = flight([6, 4], [-1, 0], 7);
    const labels: DirectionLabel[] = [{ word: "up", at: [-1.5, 0] }];
    const stairs = assembleStairs(
      [
        { level: "L1", runs: [lower], labels },
        { level: "L2", runs: [lower, upper], labels: [] },
      ],
      LEVELS,
      11,
    );
    expect(new Set(stairs.map((s) => s.stairId)).size, "one switchback").toBe(1);
    const first = stairs.find((s) => s.baseOffsetFt === 0)!;
    // Climbing away from the label, which sits at the foot.
    const a = first.treads[0]!;
    const b = first.treads[first.treads.length - 1]!;
    expect((b[0] + b[2]) / 2).toBeGreaterThan((a[0] + a[2]) / 2);
  });

  it("keeps a labelled direction when the other sheet shows more of the flight", () => {
    /*
     * A101 labels the main stair UP but shows only 5 of its 7 treads, because
     * the sheet is cut at its own floor. Taking A102's fuller geometry
     * wholesale discarded the only statement of which way the stair runs, and
     * the flight reverted to the order it happened to be drawn in — backwards.
     */
    const short = flight([0, 0], [1, 0], 5);
    const long = flight([0, 0], [1, 0], 7);
    const reversed: StairRun = { treads: [...long.treads].reverse() };
    const stairs = assembleStairs(
      [
        { level: "L1", runs: [short], labels: [{ word: "up", at: [-1.5, 0] }] },
        { level: "L2", runs: [reversed], labels: [] },
      ],
      LEVELS,
      11,
    );
    expect(stairs).toHaveLength(1);
    expect(stairs[0]!.treads).toHaveLength(7);
    const a = stairs[0]!.treads[0]!;
    const b = stairs[0]!.treads[6]!;
    expect((b[0] + b[2]) / 2, "climbs away from the UP label").toBeGreaterThan((a[0] + a[2]) / 2);
  });
});
