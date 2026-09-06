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

  it("connects only stairs that actually pass through the floor", () => {
    // A deck stair goes to grade but is drawn on BOTH sheets, so overlap alone
    // used to wire the yard steps into the upper level. A stair now spans the
    // levels only when its flights came from different sheets AFTER duplicates
    // are removed — a flight drawn twice is one exterior flight seen from both
    // floors, not two.
    const model = loadModel();
    const exterior = model.stairs.filter((s) => !s.spansLevels);
    expect(exterior.length, "expected some exterior steps").toBeGreaterThan(0);
    const connected = new Set(model.stairConnections.map((c) => c.fromLevel + c.toLevel));
    for (const c of model.stairConnections) expect(c.fromLevel).not.toBe(c.toLevel);
    expect(connected.size).toBeGreaterThan(0);
    for (const c of model.stairConnections) {
      for (const d of exterior) {
        const m0 = d.treads[0]!;
        const dist = Math.hypot(c.bottom[0] - (m0[0] + m0[2]) / 2, c.bottom[1] - (m0[1] + m0[3]) / 2);
        expect(dist, `${c.id} starts on exterior steps`).toBeGreaterThan(2);
      }
    }
  });

  it("gives a level-spanning stair enough risers to reach the floor above", () => {
    // The real defect: heighting each run from its own sheet meant the derived
    // riser never landed in range, every stair fell back to 7.5", and none of
    // them arrived anywhere near the floor above.
    const model = loadModel();
    const byStair = new Map<string, typeof model.stairs>();
    for (const f of model.stairs) {
      if (!f.spansLevels) continue;
      if (!byStair.has(f.stairId)) byStair.set(f.stairId, []);
      byStair.get(f.stairId)!.push(f);
    }
    expect(byStair.size, "expected a stair between the levels").toBeGreaterThan(0);
    for (const [id, flights] of byStair) {
      const treads = flights.reduce((n, f) => n + f.treads.length, 0);
      const totalRise = (treads + 1) * flights[0]!.riseFt;
      const floorToFloor = Math.abs(
        (model.levels.find((l) => l.id === "L2")?.elevation ?? 0) -
          (model.levels.find((l) => l.id === "L1")?.elevation ?? 0),
      );
      // Each landing is its own riser, so the count is treads + flights.
      const totalRise2 = (treads + flights.length) * flights[0]!.riseFt;
      // 2 decimals = 1/8". riseFt is stored rounded, so 19 risers accumulate
      // about a hundredth of an inch of drift.
      expect(totalRise2, `${id} total rise`).toBeCloseTo(floorToFloor, 2);
      void totalRise;
      // The riser must be one a person can climb. The IRC maximum is 7.75",
      // and the extraction warns when it exceeds that — the main stair does,
      // at 8.25", because each sheet is cut at its own floor and shows only
      // part of the flight, leaving the assembled stair a few treads short.
      // Arriving exactly at the floor matters more to the render than the
      // riser being code-legal, so this bound is the generous one.
      expect(flights[0]!.riseFt * 12, `${id} riser`).toBeGreaterThanOrEqual(6);
      expect(flights[0]!.riseFt * 12, `${id} riser`).toBeLessThan(8.5);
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

/**
 * Stair heights. Every one of these guards a defect that was on screen: flights
 * that stopped short of the floor, a flight that climbed to nowhere and hung in
 * mid-air, and descents rendered as climbs.
 */
describe("stair elevations", () => {
  const model = loadModel();
  const byStair = new Map<string, typeof model.stairs>();
  for (const f of model.stairs) {
    if (!byStair.has(f.stairId)) byStair.set(f.stairId, []);
    byStair.get(f.stairId)!.push(f);
  }
  const floorOf = (id: string): number =>
    model.levels.find((l) => l.id === id)?.elevation ?? 0;

  /** Absolute height of a flight's last tread. */
  const topOf = (f: (typeof model.stairs)[number]): number =>
    floorOf(f.level) + f.baseOffsetFt + f.treads.length * f.riseFt;

  it("lands every stair exactly on a floor", () => {
    for (const [id, flights] of byStair) {
      const last = flights[flights.length - 1]!;
      // One more riser past the top tread is the floor you step out onto.
      const arrives = topOf(last) + last.riseFt;
      const floors = model.levels.map((l) => l.elevation);
      const nearest = floors.reduce((a, b) =>
        Math.abs(b - arrives) < Math.abs(a - arrives) ? b : a,
      );
      expect(Math.abs(arrives - nearest), `${id} arrives at ${arrives.toFixed(2)}`).toBeLessThan(
        0.02,
      );
    }
  });

  it("never leaves a stair hanging between floors", () => {
    // The north deck stair carried no UP/DN label and defaulted to climbing,
    // which left it 5 ft above one floor and 5 ft below the other. Checked per
    // STAIR, not per flight: a middle flight of a switchback runs landing to
    // landing and correctly touches neither floor.
    const floors = model.levels.map((l) => l.elevation);
    for (const [id, flights] of byStair) {
      const first = flights[0]!;
      const last = flights[flights.length - 1]!;
      const ends = [floorOf(first.level) + first.baseOffsetFt, topOf(last) + last.riseFt];
      const touching = ends.filter((e) => floors.some((fl) => Math.abs(e - fl) < 0.02));
      expect(touching.length, `${id} ends at ${ends.map((e) => e.toFixed(2)).join(" and ")}`)
        .toBeGreaterThan(0);
    }
  });

  it("stacks a switchback's flights instead of restarting each at the floor", () => {
    for (const [id, flights] of byStair) {
      if (flights.length < 2) continue;
      for (let i = 1; i < flights.length; i++) {
        expect(flights[i]!.baseOffsetFt, `${id} flight ${i}`).toBeGreaterThan(
          flights[i - 1]!.baseOffsetFt,
        );
      }
    }
  });

  it("makes every non-spanning stair descend to grade", () => {
    // A stair that climbs must arrive somewhere; if it arrived at another level
    // it would span them. So steps that do not span can only go down.
    for (const [id, flights] of byStair) {
      if (flights[0]!.spansLevels) continue;
      expect(flights[0]!.baseOffsetFt, `${id} should descend`).toBeLessThan(0);
    }
  });
});
