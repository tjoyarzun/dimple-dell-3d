/**
 * The room list is about to start stating numbers, and a wrong area is worse
 * than no area — it is a confident, plausible answer to the first question
 * anyone asks about a house. So these tests are mostly about what the summary
 * REFUSES to claim.
 */
import { describe, it, expect } from "vitest";
import { roomSummaries, matchRooms, areaCoverage, regionArea } from "./summary";
import { loadModel } from "../model/loadModel";

const model = loadModel();
const rooms = roomSummaries(model);
const by = (num: string) => rooms.find((r) => r.num === num)!;

describe("roomSummaries", () => {
  it("covers every room in the schedule, once", () => {
    expect(rooms).toHaveLength(model.rooms.length);
    expect(new Set(rooms.map((r) => r.num)).size).toBe(rooms.length);
  });

  it("reports an area for exactly the rooms that have a traced region", () => {
    const withRegion = model.rooms.filter((r) => r.regionIndex !== null).map((r) => r.num);
    const withArea = rooms.filter((r) => r.areaSF !== null).map((r) => r.num);
    expect(withArea.sort()).toEqual(withRegion.sort());
  });

  it("uses NULL, never zero, for an untraced room", () => {
    // Zero is an area. A closet of no size is a different claim from a closet
    // that has not been measured, and the UI has to be able to tell them apart.
    for (const r of rooms) {
      if (r.areaSF === null) continue;
      expect(r.areaSF, `${r.num} has a zero area`).toBeGreaterThan(0);
    }
    expect(rooms.some((r) => r.areaSF === null)).toBe(true);
  });

  it("matches regionArea exactly, so there is one definition of area", () => {
    for (const room of model.rooms) {
      if (room.regionIndex === null) continue;
      expect(by(room.num).areaSF).toBeCloseTo(regionArea(model.roomRegions[room.regionIndex]!), 6);
    }
  });

  it("names the other rooms sharing a region, symmetrically", () => {
    /*
     * Entry 201, Living Room 202 and Kitchen 203 are one open-plan space. Each
     * must name the other two, or the reader cannot tell that the area belongs
     * to all three rather than to whichever row they happen to be reading.
     */
    expect(by("201").sharedWith.sort()).toEqual(["202", "203"]);
    expect(by("202").sharedWith.sort()).toEqual(["201", "203"]);
    expect(by("203").sharedWith.sort()).toEqual(["201", "202"]);
    for (const r of rooms) {
      for (const other of r.sharedWith) {
        expect(by(other).sharedWith, `${r.num} <-> ${other}`).toContain(r.num);
      }
    }
  });

  it("does not attribute a merged region's area to one of its rooms", () => {
    /*
     * Region 9 merges BATH 208 with the 2-CAR GARAGE at 460 SF, which
     * extraction.md records as a wall that was never detected. A bathroom is
     * not 460 SF. The summary cannot know which merges are defects, so its
     * contract is that a shared area is always flagged as shared — that is
     * what stops the UI printing it as a bathroom's size.
     */
    const bath = by("208");
    expect(bath.sharedWith).toContain("217");
    expect(bath.areaSF).toBeGreaterThan(400);
    // Every room reporting a large area must either own it alone or say who
    // else is in it.
    for (const r of rooms) {
      if ((r.areaSF ?? 0) > 200) {
        expect(
          r.sharedWith.length > 0 || ["109", "202", "217"].includes(r.num),
          `${r.num} ${r.name} claims ${r.areaSF?.toFixed(0)} SF alone`,
        ).toBe(true);
      }
    }
  });

  it("falls back to the level's ceiling height, and says when it did", () => {
    const stated = rooms.filter((r) => !r.ceilingFromLevel);
    // Four rooms carry their own tag off the reflected ceiling plans. Five
    // until Rev C took out STOR. 215 and its 9'-0" tag with it.
    expect(stated).toHaveLength(4);
    for (const r of stated) {
      expect(r.ceilingFt).toBeGreaterThan(0);
      expect(model.rooms.find((x) => x.num === r.num)!.ceilingHeight).toBe(r.ceilingFt);
    }
    // And everything else still reports something, from its level.
    for (const r of rooms) expect(r.ceilingFt, `${r.num} has no ceiling`).not.toBeNull();
  });

  it("carries the label anchor, so a room can be focused", () => {
    const anchored = rooms.filter((r) => r.labelAt !== null);
    expect(anchored.length).toBe(model.rooms.filter((r) => r.labelAt).length);
    expect(anchored.length).toBeGreaterThan(30);
  });
});

describe("matchRooms", () => {
  it("finds by name, number and finish", () => {
    expect(matchRooms(rooms, "bedroom").length).toBeGreaterThanOrEqual(4);
    expect(matchRooms(rooms, "217").map((r) => r.num)).toEqual(["217"]);
    // Finish matters: "which rooms are tiled" is a real question.
    const tile = matchRooms(rooms, "tile");
    expect(tile.length).toBeGreaterThan(0);
    for (const r of tile) expect(r.floorFinish.toLowerCase()).toContain("tile");
  });

  it("is case and space insensitive, and returns everything for an empty query", () => {
    expect(matchRooms(rooms, "  KITCHEN ").length).toBe(matchRooms(rooms, "kitchen").length);
    expect(matchRooms(rooms, "").length).toBe(rooms.length);
    expect(matchRooms(rooms, "   ").length).toBe(rooms.length);
  });

  it("returns nothing rather than everything for a miss", () => {
    expect(matchRooms(rooms, "conservatory")).toEqual([]);
  });
});

describe("areaCoverage", () => {
  it("states how much of the programme is actually measured", () => {
    /*
     * The number the UI must show rather than imply. It was hardcoded in the
     * walk HUD as "21 of 37" and was wrong on both counts.
     */
    const c = areaCoverage(rooms);
    // 40 on A501, less STOR. 215, which Rev C took out.
    expect(c.total).toBe(39);
    expect(c.traced).toBe(25);
  });
});
