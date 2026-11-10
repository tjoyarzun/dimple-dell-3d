/**
 * What is actually known about each room, gathered in one place.
 *
 * The room list has been 59 lines of static text — number, name, floor finish —
 * while the model quietly held more: a traced area, a stated ceiling height,
 * which rooms share a space. `README.md` even claimed the list showed area. It
 * did not. This module is the answer to the question a family actually asks
 * first, which is how big a room is.
 *
 * ## Area is a property of a REGION, not of a room
 *
 * Areas come from flood-filling the wall raster from each room's label anchor,
 * and several rooms legitimately fill to the same region: Entry 201, Living Room
 * 202 and Kitchen 203 are one open-plan space of 525 SF with no doors between
 * them. So a region's area cannot be handed to one of its rooms.
 *
 * It also cannot be split between them, because some shared regions are
 * DEFECTS rather than open plan — region 9 merges BATH 208 with the 2-CAR
 * GARAGE at 460 SF, which `agent-docs/extraction.md` records as a wall that was
 * never detected. Printing "460 SF" against a bathroom would be worse than
 * printing nothing: it is a confident, plausible, wrong answer, which is the
 * one kind of output this app must never produce.
 *
 * So a shared region reports its area AND who it is shared with, and lets the
 * reader see the merge. That is honest without needing a threshold to guess
 * which merges are real — and the merges that are wrong then look wrong.
 *
 * ## Fifteen rooms have no area at all
 *
 * Twelve fills fail and three rooms carry no label anchor on the drawing
 * (204 BEDROOM #2, 205 CLOSET, 209 PANTRY — A501 has duplicate rows for two of
 * those names, so they read as stale schedule entries). Eleven of the twelve
 * escape through a gap in the walls that is wider than 2 ft — widening the
 * raster's closing radius from 0.75 ft to 2 ft recovers none of them — so they
 * are missing partitions, not misaligned corners, and they need reading off the
 * sheets by hand.
 *
 * `areaSF` is `null` for all fifteen. Null, never zero: zero is an area, and a
 * closet of no size is a different claim from a closet not yet measured.
 */
import type { HouseModel } from "../model/schema";

export interface RoomSummary {
  num: string;
  name: string;
  level: string;
  floorFinish: string;
  /** Traced area of the room's region, or null when no region was traced. */
  areaSF: number | null;
  /**
   * Other rooms filling the same region, by number. Non-empty means `areaSF` is
   * the area of a SHARED space and belongs to none of them alone.
   */
  sharedWith: string[];
  /** Ceiling height in feet, from the room or falling back to the level. */
  ceilingFt: number | null;
  /** True when `ceilingFt` came from the level rather than the room's own tag. */
  ceilingFromLevel: boolean;
  /** Where the room's label sits, for focusing a view on it. */
  labelAt: readonly [number, number] | null;
}

/** Every room the model knows, in schedule order. */
export function roomSummaries(model: HouseModel): RoomSummary[] {
  // Who else is on each region, so sharing can be reported both ways.
  const byRegion = new Map<number, string[]>();
  for (const room of model.rooms) {
    if (room.regionIndex === null) continue;
    byRegion.set(room.regionIndex, [...(byRegion.get(room.regionIndex) ?? []), room.num]);
  }

  const levelCeiling = new Map(model.levels.map((l) => [l.id, l.defaultCeilingHeight]));

  return model.rooms.map((room) => {
    const region = room.regionIndex === null ? null : model.roomRegions[room.regionIndex];
    const fallback = levelCeiling.get(room.level) ?? null;
    return {
      num: room.num,
      name: room.name,
      level: room.level,
      floorFinish: room.floorFinish,
      areaSF: region ? regionArea(region) : null,
      sharedWith:
        room.regionIndex === null
          ? []
          : (byRegion.get(room.regionIndex) ?? []).filter((n) => n !== room.num),
      ceilingFt: room.ceilingHeight ?? fallback,
      ceilingFromLevel: room.ceilingHeight === null,
      labelAt: room.labelAt,
    };
  });
}

/**
 * Filter by a free-text query over number, name and finish.
 *
 * Forty rooms across two levels, with `BEDROOM #2` appearing twice and two
 * rooms called `PANTRY`, is exactly the size at which a filter starts earning
 * its place. Matching the finish too is what makes "tile" a useful query.
 */
export function matchRooms(rooms: readonly RoomSummary[], query: string): RoomSummary[] {
  const q = query.trim().toLowerCase();
  if (q === "") return [...rooms];
  return rooms.filter((r) => `${r.num} ${r.name} ${r.floorFinish}`.toLowerCase().includes(q));
}

/** How much of the model's programme has a traced area, for saying so honestly. */
export function areaCoverage(rooms: readonly RoomSummary[]): {
  traced: number;
  total: number;
} {
  return { traced: rooms.filter((r) => r.areaSF !== null).length, total: rooms.length };
}

/** Floor area of a room region: the sum of its rectangles, square feet. */
export function regionArea(rects: readonly (readonly [number, number, number, number])[]): number {
  return rects.reduce((sum, [, , w, h]) => sum + w * h, 0);
}
