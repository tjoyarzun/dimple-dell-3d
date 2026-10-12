/**
 * Which openings carry glass, and which must not.
 *
 * This has been wrong in both directions, so both directions are tested.
 *
 * Glazing every door whose type matched GLASS/LITE/GLAZ put tinted panels
 * across a dozen interior doorways — because openings are keyed by SIZE and
 * `D-32x84` matches thirteen A501 marks, one exterior full-lite door and twelve
 * interior ones. Glazing no door at all then left the living room's 12 ft
 * bi-fold and its 6 ft slider reading as bare holes in the wall.
 *
 * The rule the model applies is three-part: exactly one schedule row for the
 * size, that row exterior, and glass named by the row or the block. The tests
 * below pin each part, plus the by-level grouping (merging glass whole-house
 * once left windows hanging in mid-air when a level was switched off).
 */
import { describe, it, expect } from "vitest";
import * as THREE from "three";
import { buildGlazing } from "./buildGlazing";
import { wallTop } from "./buildWalls";
import { planOffset } from "./coords";
import { loadModel } from "../model/loadModel";
import type { HouseModel } from "../model/schema";
import { effectiveGlazed } from "../model/schema";
import { DOORS, parseFeetInches } from "../../tools/data/a501-schedules";

const house = loadModel();

const doors = Object.entries(house.openings).filter(([, s]) => s.kind === "door");

/** A501 rows matching a size, the same lookup the builder makes. */
function rowsFor(widthFt: number, heightFt: number) {
  const w = Math.round(widthFt * 12);
  const h = Math.round(heightFt * 12);
  return DOORS.filter(
    (d) =>
      Math.round(parseFeetInches(d.width) * 12) === w &&
      Math.round(parseFeetInches(d.height) * 12) === h,
  );
}

function paneCount(m: HouseModel): number {
  const built = buildGlazing(m);
  return Object.values(built.glass).reduce(
    (n, g) => n + (g.getAttribute("position")?.count ?? 0),
    0,
  );
}

describe("which doors are glazed", () => {
  it("glazes the living room's bi-fold and the sliding glass door", () => {
    // The two openings the user saw as gaps. Both are glass walls in A501.
    const glazedMarks = doors.filter(([, s]) => s.glazed).map(([, s]) => s.a501Mark);
    expect(glazedMarks).toContain("D202"); // 12'-0" bi-fold, 4-panel full glass
    expect(glazedMarks).toContain("D110"); // 6'-0" double sliding glass
  });

  it("never glazes a door whose size matches more than one schedule row", () => {
    /*
     * The ambiguity guard, stated as a property rather than as a list of marks.
     * `D-32x84` is the case that bit: thirteen rows, mixed interior/exterior,
     * so the schedule cannot say whether THIS 32x84 opening has glass in it.
     */
    const ambiguous = doors.filter(([, s]) => rowsFor(s.width, s.height).length > 1);
    expect(ambiguous.length).toBeGreaterThan(0); // the trap is present in the data
    for (const [ref, s] of ambiguous) {
      expect(s.glazed, `${ref} matches ${rowsFor(s.width, s.height).length} A501 rows`).toBe(false);
    }
  });

  it("never glazes an interior door", () => {
    for (const [ref, s] of doors) {
      if (!s.glazed) continue;
      const row = rowsFor(s.width, s.height)[0];
      expect(row?.function, `${ref}`).toMatch(/exterior/i);
    }
  });

  it("leaves the overhead garage door unglazed", () => {
    /*
     * The useful negative: unique in the schedule AND exterior, so it passes
     * the first two conditions and is stopped only by the third. A 18 ft glass
     * panel in the garage would be very visible on the render.
     */
    const overhead = doors.filter(([, s]) => {
      const rows = rowsFor(s.width, s.height);
      // `type` is the DXF block's family name ("garage_door_8590 large - no
      // windows"), which is why the schedule row is what gets matched here.
      return rows.length === 1 && /overhead/i.test(rows[0]!.type);
    });
    expect(overhead.length).toBe(1);
    expect(overhead[0]![1].glazed).toBe(false);
  });

  it("glazes far fewer doors than are named 'glass' by their Revit family", () => {
    // Guards the regression directly: the old rule glazed every one of these.
    const namedGlass = doors.filter(([, s]) => /GLASS|LITE|GLAZ/i.test(s.type));
    const glazed = doors.filter(([, s]) => s.glazed);
    expect(namedGlass.length).toBeGreaterThan(glazed.length);
  });
});

describe("buildGlazing", () => {
  it("puts glass in every window and in the glazed doors, and nowhere else", () => {
    // Glass is the PLACEMENT's word over its type's (D101A shares D-36x84 with
    // an interior fire-rated door), so the filter has to ask the placement.
    const withoutRefs = (
      drop: (
        s: HouseModel["openings"][string],
        o: HouseModel["walls"][number]["openings"][number],
      ) => boolean,
    ) => ({
      ...house,
      walls: house.walls.map((w) => ({
        ...w,
        openings: w.openings.filter((o) => {
          const s = house.openings[o.ref];
          return !s || !drop(s, o);
        }),
      })),
    });

    expect(paneCount(house)).toBeGreaterThan(0);
    // Strip everything the model marks as glass-carrying: no panes may survive.
    expect(paneCount(withoutRefs((s, o) => s.kind === "window" || effectiveGlazed(s, o)))).toBe(0);
    // Strip only the windows: the bi-fold and slider must still be there.
    expect(paneCount(withoutRefs((s) => s.kind === "window"))).toBeGreaterThan(0);
  });

  it("keys glass and frames by level so they can be hidden", () => {
    const built = buildGlazing(house);
    const ids = new Set(house.levels.map((l) => l.id));

    expect(Object.keys(built.glass).length).toBeGreaterThan(1);
    for (const id of Object.keys(built.glass)) expect(ids.has(id)).toBe(true);
    for (const id of Object.keys(built.frames)) expect(ids.has(id)).toBe(true);
  });

  it("puts a frame on unglazed doorways too", () => {
    // A doorway with no leaf and no frame is a hole. The surround is what makes
    // it read as a door from outside.
    const plainDoors = {
      ...house,
      walls: house.walls.map((w) => ({
        ...w,
        openings: w.openings.filter((o) => {
          const s = house.openings[o.ref];
          return s?.kind === "door" && !effectiveGlazed(s, o);
        }),
      })),
    };
    const built = buildGlazing(plainDoors);
    expect(Object.keys(built.frames).length).toBeGreaterThan(0);
    expect(Object.keys(built.glass).length).toBe(0);
  });
});

/**
 * Glass is clamped to its wall, exactly as `wallShape` clamps the hole.
 *
 * The hole has always been clamped (`y1 = min(sill + height, height - EPS)`);
 * the glass was not. Nothing caught it because no opening in the model
 * overran its wall — all 61 placed openings clear the wall above them by at
 * least 1 ft. D101A is the first that does not: it spans a floor line, so its
 * host holds 4.29 ft of a 7 ft door and the other 2.71 ft belongs to the wall
 * above. Unclamped, the pane stood the full 7 ft proud of an 11 ft wall.
 */
describe("openings that overrun their wall", () => {
  const house = loadModel();
  const PLAN_Y = planOffset(house).y;

  /** Highest point of any geometry in `built`, or null when empty. */
  const topOf = (geos: Record<string, THREE.BufferGeometry>): number | null => {
    let top = -Infinity;
    for (const g of Object.values(geos)) {
      const pos = g.attributes.position!;
      for (let i = 0; i < pos.count; i++) top = Math.max(top, pos.getY(i));
    }
    return top === -Infinity ? null : top;
  };

  /** Just the wall carrying D101A, with just that opening. */
  const soloWall = (sill: number): HouseModel => {
    const wall = house.walls.find((w) => w.id === "W-L1-522x280-070")!;
    return {
      ...house,
      walls: [{ ...wall, openings: [{ ref: "D-36x84", offset: 4.4542, sill }] }],
    };
  };

  it("keeps the pane inside the wall when the opening runs past its top", () => {
    const wall = house.walls.find((w) => w.id === "W-L1-522x280-070")!;
    const level = house.levels.find((l) => l.id === wall.level)!;
    const { height } = wallTop(house, wall);
    const spec = house.openings["D-36x84"]!;
    const sill = 6.7135;

    // The premise: this opening genuinely overruns. Without it the test is
    // vacuous, so assert it rather than trust it.
    expect(sill + spec.height).toBeGreaterThan(height);

    const built = buildGlazing(soloWall(sill));
    const top = topOf(built.frames)!;
    const wallTopY = level.elevation + height + PLAN_Y;

    expect(top).toBeLessThanOrEqual(wallTopY + 0.01);
    // ...and it must not be clamped to nothing: the visible 4.29 ft is there.
    expect(top).toBeGreaterThan(wallTopY - 0.1);
  });

  it("leaves an opening that fits entirely alone", () => {
    // Same wall, same door, lowered so all 7 ft fit. The frame must then be a
    // full 7 ft tall — proof the clamp only acts when it has to.
    const built = buildGlazing(soloWall(1));
    const pos = Object.values(built.frames)[0]!.attributes.position!;
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i < pos.count; i++) {
      lo = Math.min(lo, pos.getY(i));
      hi = Math.max(hi, pos.getY(i));
    }
    expect(hi - lo).toBeCloseTo(7, 1);
  });

  it("draws nothing for an opening wholly above its wall", () => {
    // Degenerate slivers are worse than absence: `wallShape` skips the hole
    // too, so glass there would float against solid wall.
    expect(Object.keys(buildGlazing(soloWall(40)).frames).length).toBe(0);
  });
});
