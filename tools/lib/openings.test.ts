import { describe, it, expect } from "vitest";
import { reoffsetOpenings, parseBlockSize, type Placement } from "./openings.ts";

const frames = [
  { id: "flat", rotationDeg: 0 },
  { id: "main", rotationDeg: 69.7011 },
];

function placement(at: [number, number], widthFt: number, rotationDeg = 0): Placement {
  return { kind: "door", at, rotationDeg, widthFt, heightFt: 7, type: "test" };
}

/** A wall in the shape `attachOpenings` leaves it, ready for reoffsetting. */
function wall(
  frame: string,
  start: [number, number],
  end: [number, number],
  openings: { placement: Placement; offsetFt: number }[],
) {
  return {
    frame,
    start,
    end,
    thicknessFt: 0.5417,
    lengthFt: Math.hypot(end[0] - start[0], end[1] - start[1]),
    openings,
  };
}

describe("reoffsetOpenings", () => {
  /**
   * The defect this exists for.
   *
   * `attachOpenings` measures an offset, then `joinCorners` and `closeGaps`
   * extend the wall's ends to meet its neighbours. The offset is then stale by
   * however far the near end grew, and nothing complains: the opening is still
   * inside the wall, just in the wrong place along it.
   */
  it("measures from the wall's start after the wall has been extended", () => {
    // A 3 ft door centred at x = 10. Attach saw a wall from x = 8 and recorded
    // 0.5; closeGaps then pulled the start back to x = 0.
    const w = wall("flat", [0, 0], [20, 0], [{ placement: placement([10, 0], 3), offsetFt: 0.5 }]);
    reoffsetOpenings([w], frames);
    expect(w.openings[0]!.offsetFt).toBeCloseTo(8.5, 6);
  });

  it("works in a rotated frame, where walls are stored in local coordinates", () => {
    /*
     * The real case: the living room's 26 ft wall in frame `main`, its 4'-6"
     * fixed window, and the 12 ft bi-fold. Plan positions are the DXF INSERT
     * points; the expected offsets are the distances measured along the wall on
     * the drawing. The window had been recorded at 3.38 ft — mirrored about the
     * wall's centre, 14.9 ft from where the plan puts it.
     */
    const rot = (69.7011 * Math.PI) / 180;
    const toLocal = (p: [number, number]): [number, number] => [
      p[0] * Math.cos(-rot) - p[1] * Math.sin(-rot),
      p[0] * Math.sin(-rot) + p[1] * Math.cos(-rot),
    ];
    const w = wall("main", toLocal([-535.49, 310.44]), toLocal([-560.01, 319.51]), [
      { placement: placement([-554.77, 317.58], 4.5, 20.3), offsetFt: 3.38 },
      { placement: placement([-542.54, 314.04], 12, 159.7), offsetFt: 0 },
    ]);
    reoffsetOpenings([w], frames);
    expect(w.openings[0]!.offsetFt).toBeCloseTo(18.31, 1);
    expect(w.openings[1]!.offsetFt).toBeCloseTo(1.86, 1);
  });

  it("keeps an opening inside its wall", () => {
    // A wall trimmed shorter than the opening it was grown to cover. Clamping
    // beats emitting an overrun the schema will reject.
    const w = wall("flat", [0, 0], [4, 0], [{ placement: placement([10, 0], 3), offsetFt: 0 }]);
    reoffsetOpenings([w], frames);
    expect(w.openings[0]!.offsetFt).toBe(1);
  });

  it("leaves an unknown frame alone rather than guessing zero", () => {
    const w = wall("nope", [0, 0], [20, 0], [{ placement: placement([10, 0], 3), offsetFt: 7 }]);
    reoffsetOpenings([w], frames);
    expect(w.openings[0]!.offsetFt).toBe(7);
  });
});

describe("parseBlockSize", () => {
  it("reads the imperial size Revit writes into the family name", () => {
    expect(parseBlockSize("Door-Interior-Single-2_Panel-Wood - 32_ x 84_")).toEqual({
      wIn: 32,
      hIn: 84,
    });
  });

  /**
   * Two families carry no size at all, and both are the living room's glass.
   * Their marks are unambiguous in A501, so the size comes from the schedule —
   * position and rotation still come from the INSERT.
   */
  it("falls back to the A501 row for the families that state no size", () => {
    expect(parseBlockSize("Door-Sierra-Bi-Fold-Full_Glass-4-Panel-Outswing-Standard")).toEqual({
      wIn: 144,
      hIn: 100,
    });
    expect(parseBlockSize("Door_Sliding_Atrium-SafeHarbor_352-XO")).toEqual({ wIn: 72, hIn: 96 });
  });

  it("returns null for a family that names neither a size nor a known mark", () => {
    expect(parseBlockSize("Closet Shelf and Pole - 18_ Deep")).toBeNull();
  });
});
