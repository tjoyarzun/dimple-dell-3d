/**
 * Things beside a stair have to follow it down.
 *
 * A guardrail sits ON a stair, and where the stair is a well cut into the
 * slope, so does the wall retaining the ground beside it. Both were built flat
 * at their own level's floor plus their own height, which beside a stair that
 * descends a full storey leaves them 11 ft proud at one end and buried at the
 * other. The ADU stairwell showed it worst: its rails came out as two flat
 * bands, one at -8 and one at +3, with the stair running diagonally between
 * them and through both.
 */
import { describe, it, expect } from "vitest";
import { nearestTread, stairAlong, stairProfile } from "./stairHeight";
import { buildWalls } from "./buildWalls";
import { buildFeatures } from "./buildFeatures";
import { loadModel, parseModel } from "../model/loadModel";

/** A flight of `n` treads climbing +Y from `at`, 3 ft wide, 10" going. */
function flight(id: string, at: [number, number], n: number, baseOffsetFt: number) {
  const treads: [number, number, number, number][] = [];
  for (let i = 0; i < n; i++) {
    const y = at[1] + i * 0.85;
    treads.push([at[0] - 1.5, y, at[0] + 1.5, y]);
  }
  return { id, stairId: "S1", level: "L1", baseOffsetFt, riseFt: 0.6, spansLevels: true, treads };
}

/** A stair from the lower floor up a storey, with a rail and a wall beside it. */
function well() {
  return parseModel({
    units: "feet",
    project: { name: "t" },
    levels: [
      { id: "L1", name: "Lower", elevation: -11, defaultCeilingHeight: 9, conditionedSF: 100 },
      { id: "L2", name: "Upper", elevation: 0, defaultCeilingHeight: 9, conditionedSF: 100 },
    ],
    frames: [{ id: "main", origin: [0, 0], rotationDeg: 0 }],
    openings: {},
    walls: [
      {
        id: "WELL",
        level: "L1",
        frame: "main",
        start: [2.5, 0],
        end: [2.5, 15],
        thickness: 0.8,
        kind: "foundation",
        height: 14,
        stairwell: true,
        openings: [],
      },
    ],
    rooms: [],
    stairs: [flight("F1", [0, 0], 17, 0)],
    railings: [{ level: "L1", a: [1.6, 0], b: [1.6, 13.6] }],
  });
}

describe("nearestTread", () => {
  it("reads the elevation off the tread, not off the floor", () => {
    const m = well();
    // Tread 0's top is one riser above the flight's base: -11 + 0.6.
    expect(nearestTread(m, [0, 0])?.topFt).toBeCloseTo(-10.4, 3);
    // Halfway up.
    expect(nearestTread(m, [0, 8 * 0.85])?.topFt).toBeCloseTo(-11 + 9 * 0.6, 3);
  });

  it("measures to the tread's whole width, not to its midpoint", () => {
    // A tread is 3 ft wide and a rail sits at one end of it, so a midpoint
    // test would put the rail 1.5 ft from a stair it is standing on.
    const m = well();
    expect(nearestTread(m, [1.5, 0], 0.2)).not.toBeNull();
  });

  it("returns nothing when there is no stair nearby", () => {
    expect(nearestTread(well(), [40, 40])).toBeNull();
  });
});

describe("stairAlong", () => {
  it("claims a run that follows the stair", () => {
    const m = well();
    expect(stairAlong(m, [1.6, 0], [1.6, 13.6], 1.5, 0.6)).toBe("S1");
  });

  it("does not let a long run be claimed by brushing a stair's end", () => {
    /*
     * The failure this prevents: a 39 ft deck rail that merely ends beside a
     * stair's head took that stair's height along its ENTIRE length — 39 ft of
     * guardrail at the elevation of somewhere else.
     */
    const m = well();
    expect(stairAlong(m, [1.6, 0], [1.6, 60], 1.5, 0.6)).toBeNull();
    // With a low bar — how the flagged stairwell walls ask — it is claimed.
    expect(stairAlong(m, [1.6, 0], [1.6, 60], 1.5, 0.15)).toBe("S1");
  });
});

describe("stairProfile", () => {
  it("descends with the stair", () => {
    const p = stairProfile(well(), [1.6, 13.6], [1.6, 0], "S1");
    expect(p[0]!).toBeGreaterThan(p[p.length - 1]!);
    // 17 treads at 0.6 ft: about 10 ft of fall across the run.
    expect(p[0]! - p[p.length - 1]!).toBeGreaterThan(8);
  });

  it("holds level where the run carries on past the stair", () => {
    // What the ground does either side of a cut. Dropping to zero instead
    // would put the wall's top below its own floor.
    const p = stairProfile(well(), [1.6, 0], [1.6, 40], "S1");
    const top = Math.max(...p);
    expect(p[p.length - 1]!).toBeCloseTo(top, 3);
    expect(Math.min(...p)).toBeGreaterThan(-11);
  });
});

describe("what gets built", () => {
  it("rakes a stairwell wall instead of standing it at full height", () => {
    /*
     * Compared against the same wall built flat, rather than against an
     * absolute number: the geometry is in world coordinates, which carry the
     * plan offset, and the point is the difference anyway.
     */
    const built = (stairwell: boolean) => {
      const raw = JSON.parse(JSON.stringify(well())) as Record<string, unknown>;
      (raw.walls as { stairwell: boolean }[])[0]!.stairwell = stairwell;
      const geo = buildWalls(parseModel(raw), "L1").groups.foundation!;
      geo.computeBoundingBox();
      /*
       * The top edge at each END of the run, not the bounding box and not the
       * mean.
       *
       * A box cannot see a rake — the wall's highest point is at the head of
       * the stair either way, so max.y barely moves. Nor can the mean vertex
       * height: a raked wall carries 17 profile vertices along its top against
       * the flat one's 2, which drags the average UP even as the wall gets
       * shorter. What the rake actually means is that the two ends differ.
       */
      const pos = geo.attributes.position!;
      const box = geo.boundingBox!;
      // The run lies along Z in world space.
      const near = { lo: box.min.z, hi: box.min.z + 2 };
      const far = { lo: box.max.z - 2, hi: box.max.z };
      const topIn = (w: { lo: number; hi: number }): number => {
        let top = -Infinity;
        for (let i = 0; i < pos.count; i++) {
          const z = pos.getZ(i);
          if (z < w.lo || z > w.hi) continue;
          top = Math.max(top, pos.getY(i));
        }
        return top;
      };
      return { near: topIn(near), far: topIn(far), box };
    };
    const raked = built(true);
    const flat = built(false);

    // Flat: both ends the same height. Raked: they differ by most of the rise.
    expect(Math.abs(flat.near - flat.far)).toBeCloseTo(0, 2);
    expect(Math.abs(raked.near - raked.far), "the top follows the stair").toBeGreaterThan(5);
    // It still stands: never raked away to nothing.
    expect(raked.box.max.y - raked.box.min.y).toBeGreaterThan(3);
  });

  it("rakes a rail on a stair, and leaves one off it flat", () => {
    const m = well();
    const onStair = buildFeatures(m).railings.L1!;
    onStair.computeBoundingBox();
    const raked = onStair.boundingBox!;
    // A raked rail spans the stair's rise; a flat one spans only its own 3 ft.
    expect(raked.max.y - raked.min.y).toBeGreaterThan(8);

    const flatModel = parseModel({
      ...JSON.parse(JSON.stringify(m)),
      // The same rail, moved well clear of the stair.
      railings: [{ level: "L1", a: [40, 0], b: [40, 13.6] }],
    });
    const off = buildFeatures(flatModel).railings.L1!;
    off.computeBoundingBox();
    const flat = off.boundingBox!;
    expect(flat.max.y - flat.min.y).toBeCloseTo(3, 1);
  });
});

describe("the real ADU stairwell", () => {
  const model = loadModel();

  it("flags the walls that retain it", () => {
    const flagged = model.walls.filter((w) => w.stairwell);
    expect(flagged.length).toBeGreaterThanOrEqual(4);
    for (const w of flagged) expect(w.height).toBeGreaterThan(11);
  });

  it("gives each of them a top that follows the stair down", () => {
    for (const w of model.walls) {
      if (!w.stairwell) continue;
      const frame = model.frames.find((f) => f.id === w.frame)!;
      const rot = (frame.rotationDeg * Math.PI) / 180;
      const toPage = (p: readonly [number, number]): [number, number] => [
        p[0] * Math.cos(rot) - p[1] * Math.sin(rot) + frame.origin[0],
        p[0] * Math.sin(rot) + p[1] * Math.cos(rot) + frame.origin[1],
      ];
      const id = stairAlong(model, toPage(w.start), toPage(w.end), 4, 0.15);
      expect(id, `${w.id} found no stair to follow`).not.toBeNull();
      const tops = stairProfile(model, toPage(w.start), toPage(w.end), id!);
      const level = model.levels.find((l) => l.id === w.level)!;
      // Every sample below the flat height it would otherwise stand at.
      for (const t of tops) {
        expect(t + 3 - level.elevation, `${w.id}`).toBeLessThanOrEqual(w.height! + 0.01);
      }
    }
  });
});
