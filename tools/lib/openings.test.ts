import { describe, it, expect } from "vitest";
import {
  reoffsetOpenings,
  parseBlockSize,
  wallsForOrphanDoors,
  type Placement,
} from "./openings.ts";
import type { Seg } from "./dxf.ts";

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

describe("wallsForOrphanDoors", () => {
  /*
   * A closet front is two jamb stubs either side of a door, with nothing drawn
   * across the doorway — a hole has no linework. `detectWalls` needs 2 ft of
   * face overlap to pair a wall, so it finds nothing, the door attaches to
   * nothing, and the WALL goes missing along with it. That missing wall is what
   * let the room fill run from BATH 208 into the 2-car garage.
   *
   * These build the linework by hand at the shape the DWG actually draws:
   * faces 0.30 ft apart (a 3.5" stud wall), stubs reaching out either side of
   * the opening.
   */
  const face = (
    perp: number,
    lo: number,
    hi: number,
    layer = "A-WALL",
  ): Seg => ({ a: [lo, perp], b: [hi, perp], layer });

  /** Both faces drawn, with a gap where the door goes. */
  const closetFront = (widthFt: number): Seg[] => [
    face(0.15, -6, -widthFt / 2),
    face(-0.15, -6, -widthFt / 2),
    face(0.15, widthFt / 2, 6),
    face(-0.15, widthFt / 2, 6),
  ];

  const flat = [{ id: "flat", rotationDeg: 0 }];

  it("measures a wall from the two drawn faces", () => {
    const door = placement([0, 0], 4);
    const { walls, skipped } = wallsForOrphanDoors(closetFront(4), [door], flat);
    expect(skipped).toEqual([]);
    expect(walls).toHaveLength(1);
    const w = walls[0]!;
    // 0.15 - -0.15 = 0.30 ft, the 3.5" interior stud wall.
    expect(w.thicknessFt).toBeCloseTo(0.3, 4);
    // Centreline midway between the faces.
    expect(w.start[1]).toBeCloseTo(0, 4);
    expect(w.end[1]).toBeCloseTo(0, 4);
    // Long enough to hold the door, so attachOpenings can punch it.
    expect(w.lengthFt).toBeGreaterThan(4);
  });

  it("spans ACROSS the doorway, which is the whole point", () => {
    const door = placement([0, 0], 4);
    const w = wallsForOrphanDoors(closetFront(4), [door], flat).walls[0]!;
    const lo = Math.min(w.start[0], w.end[0]);
    const hi = Math.max(w.start[0], w.end[0]);
    // The door sits at 0 +/- 2; the wall must cover it end to end.
    expect(lo).toBeLessThanOrEqual(-2);
    expect(hi).toBeGreaterThanOrEqual(2);
  });

  it("refuses a shower screen, because its glass is not a wall", () => {
    /*
     * The five frameless screens in this house are drawn as faces half an inch
     * apart. Punching them would open a 2 ft hole in a bathroom wall that has
     * no hole in it, and `CLAUDE.md` puts fixtures out of scope. The drawing
     * says which is which, so no hand-maintained exclusion list is needed —
     * this is the rule that keeps all five out.
     */
    const screen = placement([0, 0], 2.13);
    // Half an inch total, which is what the DWG draws: 0.5 / 12 / 2 per side.
    const glass: Seg[] = [
      face(0.0208, -6, -1.07),
      face(-0.0208, -6, -1.07),
      face(0.0208, 1.07, 6),
      face(-0.0208, 1.07, 6),
    ];
    const { walls, skipped } = wallsForOrphanDoors(glass, [screen], flat);
    expect(walls).toEqual([]);
    expect(skipped).toHaveLength(1);
    expect(skipped[0]!.reason).toMatch(/apart/);
  });

  it("refuses when only one face is drawn", () => {
    // One face plus a guess about thickness is how the glazed-run code first
    // went wrong, putting a wall across a threshold that had none.
    const door = placement([0, 0], 4);
    const oneSided = closetFront(4).filter((s) => s.a[1] > 0);
    const { walls, skipped } = wallsForOrphanDoors(oneSided, [door], flat);
    expect(walls).toEqual([]);
    expect(skipped[0]!.reason).toMatch(/one face/);
  });

  it("refuses when the drawn stubs are shorter than the door", () => {
    const door = placement([0, 0], 4);
    const stumps: Seg[] = [face(0.15, -2.05, -2), face(-0.15, -2.05, -2)];
    const { walls, skipped } = wallsForOrphanDoors(stumps, [door], flat);
    expect(walls).toEqual([]);
    expect(skipped[0]!.reason).toMatch(/shorter than/);
  });

  it("ignores linework on a different line, however close", () => {
    // A parallel wall 3 ft away is a different wall. Measuring across to it
    // would invent a 3 ft thick partition.
    const door = placement([0, 0], 4);
    const other: Seg[] = [face(3.0, -6, 6), face(3.3, -6, 6)];
    const { walls } = wallsForOrphanDoors([...closetFront(4), ...other], [door], flat);
    expect(walls).toHaveLength(1);
    expect(walls[0]!.thicknessFt).toBeCloseTo(0.3, 4);
  });
});
