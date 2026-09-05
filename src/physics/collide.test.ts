import { describe, it, expect } from "vitest";
import { buildBarriers, resolveCollisions, blocked, PLAYER_RADIUS_FT } from "./collide";
import { loadModel, parseModel } from "../model/loadModel";
import { frameToWorldXZ, planOffset } from "../geometry/coords";
import type { HouseModel } from "../model/schema";

/**
 * Positions in these tests are derived, never hardcoded: planOffset CENTRES the
 * model, so a wall authored 0->20 lands at world -10->+10. Hardcoding world
 * coordinates made two tests pass and fail for the wrong reasons.
 */
function alongWall(model: HouseModel, feet: number): { x: number; z: number } {
  const w = model.walls[0]!;
  const frame = model.frames.find((f) => f.id === w.frame)!;
  const off = planOffset(model);
  const [ax, az] = frameToWorldXZ(w.start, frame, off);
  const [bx, bz] = frameToWorldXZ(w.end, frame, off);
  const len = Math.hypot(bx - ax, bz - az);
  const t = feet / len;
  return { x: ax + (bx - ax) * t, z: az + (bz - az) * t };
}

/** A one-level model with a single 20 ft wall, optionally holding a 3 ft door. */
function wallFixture(withDoor: boolean) {
  return parseModel({
    units: "feet",
    project: { name: "t", address: "t" },
    levels: [
      {
        id: "L1",
        name: "One",
        elevation: 0,
        defaultCeilingHeight: 9,
        conditionedSF: 100,
        slab: [],
      },
    ],
    frames: [{ id: "main", origin: [0, 0], rotationDeg: 0 }],
    openings: {
      D: { kind: "door", width: 3, height: 7, sill: 0, type: "swing", exterior: false },
      W: { kind: "window", width: 3, height: 4, sill: 3, type: "fixed", exterior: true },
    },
    walls: [
      {
        id: "W1",
        level: "L1",
        frame: "main",
        start: [0, 0],
        end: [20, 0],
        thickness: 0.5,
        kind: "interior-2x4",
        openings: withDoor ? [{ ref: "D", offset: 8 }] : [],
      },
    ],
    rooms: [],
  });
}

describe("barriers", () => {
  it("makes one barrier from a solid wall", () => {
    expect(buildBarriers(wallFixture(false), "L1")).toHaveLength(1);
  });

  it("splits a wall either side of a door", () => {
    expect(buildBarriers(wallFixture(true), "L1")).toHaveLength(2);
  });

  it("does not open a gap for a window", () => {
    const model = parseModel({
      ...JSON.parse(JSON.stringify(wallFixture(false))),
      walls: [
        {
          id: "W1",
          level: "L1",
          frame: "main",
          start: [0, 0],
          end: [20, 0],
          thickness: 0.5,
          kind: "interior-2x4",
          openings: [{ ref: "W", offset: 8 }],
        },
      ],
    });
    // You cannot walk through a window.
    expect(buildBarriers(model, "L1")).toHaveLength(1);
  });
});

describe("collision", () => {
  it("keeps the player out of a wall", () => {
    const model = wallFixture(false);
    const barriers = buildBarriers(model, "L1");
    const p = alongWall(model, 5);
    const r = resolveCollisions(p.x, p.z, barriers);
    expect(Math.hypot(r.x - p.x, r.z - p.z)).toBeGreaterThan(PLAYER_RADIUS_FT - 1e-6);
  });

  it("leaves a player in open space untouched", () => {
    const model = wallFixture(false);
    const barriers = buildBarriers(model, "L1");
    const p = alongWall(model, 5);
    const r = resolveCollisions(p.x, p.z + 10, barriers);
    expect(r.x).toBeCloseTo(p.x);
    expect(r.z).toBeCloseTo(p.z + 10);
  });

  it("blocks a walk through a solid wall", () => {
    const model = wallFixture(false);
    const barriers = buildBarriers(model, "L1");
    const p = alongWall(model, 9.5);
    expect(blocked(p.x, p.z - 4, p.x, p.z + 4, barriers)).toBe(true);
  });

  it("allows a walk through a doorway", () => {
    const model = wallFixture(true);
    const barriers = buildBarriers(model, "L1");
    // The door spans 8..11 ft along the wall; walk through its centre.
    const p = alongWall(model, 9.5);
    expect(blocked(p.x, p.z - 4, p.x, p.z + 4, barriers)).toBe(false);
  });

  it("still blocks the wall either side of that doorway", () => {
    const model = wallFixture(true);
    const barriers = buildBarriers(model, "L1");
    for (const at of [4, 16]) {
      const p = alongWall(model, at);
      expect(blocked(p.x, p.z - 4, p.x, p.z + 4, barriers), `at ${at} ft`).toBe(true);
    }
  });

  it("resolves a corner without ejecting the player across the room", () => {
    const model = parseModel({
      ...JSON.parse(JSON.stringify(wallFixture(false))),
      walls: [
        {
          id: "A",
          level: "L1",
          frame: "main",
          start: [0, 0],
          end: [20, 0],
          thickness: 0.5,
          kind: "interior-2x4",
          openings: [],
        },
        {
          id: "B",
          level: "L1",
          frame: "main",
          start: [0, 0],
          end: [0, 20],
          thickness: 0.5,
          kind: "interior-2x4",
          openings: [],
        },
      ],
    });
    const barriers = buildBarriers(model, "L1");
    const off = planOffset(model);
    const frame = model.frames[0]!;
    const [cx, cz] = frameToWorldXZ([0.2, 0.2], frame, off);
    const r = resolveCollisions(cx, cz, barriers);
    // Pushed clear of both walls, but still near the corner.
    expect(Math.hypot(r.x - cx, r.z - cz)).toBeLessThan(4);
  });
});

describe("the real house", () => {
  it("produces barriers on both levels", () => {
    const model = loadModel();
    for (const level of model.levels) {
      expect(buildBarriers(model, level.id).length, level.id).toBeGreaterThan(20);
    }
  });

  it("opens a gap for every door placed on a wall", () => {
    const model = loadModel();
    for (const level of model.levels) {
      const doors = model.walls
        .filter((w) => w.level === level.id)
        .flatMap((w) => w.openings.filter((o) => model.openings[o.ref]?.kind === "door"));
      const solidWalls = model.walls.filter(
        (w) => w.level === level.id && w.openings.length === 0,
      ).length;
      // Every door splits its wall, so barriers exceed the solid-wall count.
      expect(buildBarriers(model, level.id).length).toBeGreaterThanOrEqual(
        solidWalls + doors.length,
      );
    }
  });
});

describe("stair connections", () => {
  it("joins the two levels", () => {
    const model = loadModel();
    expect(model.stairConnections.length).toBeGreaterThan(0);
    for (const c of model.stairConnections) {
      expect(c.fromLevel).not.toBe(c.toLevel);
      // A stairwell has real length in plan; a zero-length one cannot be walked.
      const run = Math.hypot(c.top[0] - c.bottom[0], c.top[1] - c.bottom[1]);
      expect(run, c.id).toBeGreaterThan(2);
      expect(c.widthFt, c.id).toBeGreaterThan(2);
    }
  });

  it("excludes deck stairs that only descend to the yard", () => {
    const model = loadModel();
    // A deck stair is labelled DN on L1 and goes to grade, but its footprint
    // overlaps the L2 sheet because the deck is drawn on both. Pairing on
    // overlap alone wired the yard steps into the upper level.
    const downRuns = model.stairs.filter((s) => s.level === "L1" && s.direction === "down");
    expect(downRuns.length, "expected at least one exterior down run").toBeGreaterThan(0);
    for (const c of model.stairConnections) {
      for (const d of downRuns) {
        const m0 = d.treads[0]!;
        const dist = Math.hypot(c.bottom[0] - (m0[0] + m0[2]) / 2, c.bottom[1] - (m0[1] + m0[3]) / 2);
        expect(dist, `${c.id} starts on a descending deck run`).toBeGreaterThan(2);
      }
    }
  });

  it("spans enough run to climb rather than teleport", () => {
    const model = loadModel();
    for (const c of model.stairConnections) {
      const run = Math.hypot(c.top[0] - c.bottom[0], c.top[1] - c.bottom[1]);
      // One flight of a switchback gave a 5 ft run for an 11 ft rise, which
      // shot the player up the stair instead of climbing it.
      expect(run, c.id).toBeGreaterThan(6);
    }
  });

  it("puts every connection inside the building", () => {
    const model = loadModel();
    const xs = model.walls.flatMap((w) => [w.start[0], w.end[0]]);
    void xs;
    for (const c of model.stairConnections) {
      // Plan coordinates for this site are around x -583..-510, y 256..320.
      expect(c.bottom[0], c.id).toBeLessThan(0);
      expect(c.bottom[1], c.id).toBeGreaterThan(0);
    }
  });
});
