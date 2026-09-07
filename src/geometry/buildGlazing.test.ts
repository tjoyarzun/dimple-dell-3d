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
import { buildGlazing } from "./buildGlazing";
import { loadModel } from "../model/loadModel";
import type { HouseModel } from "../model/schema";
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
    const withoutRefs = (drop: (s: HouseModel["openings"][string]) => boolean) => ({
      ...house,
      walls: house.walls.map((w) => ({
        ...w,
        openings: w.openings.filter((o) => {
          const s = house.openings[o.ref];
          return !s || !drop(s);
        }),
      })),
    });

    expect(paneCount(house)).toBeGreaterThan(0);
    // Strip everything the model marks as glass-carrying: no panes may survive.
    expect(paneCount(withoutRefs((s) => s.kind === "window" || s.glazed))).toBe(0);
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
          return s?.kind === "door" && !s.glazed;
        }),
      })),
    };
    const built = buildGlazing(plainDoors);
    expect(Object.keys(built.frames).length).toBeGreaterThan(0);
    expect(Object.keys(built.glass).length).toBe(0);
  });
});
