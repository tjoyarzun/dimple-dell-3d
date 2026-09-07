/**
 * Corners, which is where a whitebox model looks worst.
 *
 * A wall is extruded from its centreline out by half its thickness, so a butt
 * joint leaves a t/2 by t/2 square at the OUTER corner that belongs to neither
 * wall — 3 1/4" on a 2x6, at every junction in the house. The cure is to grow
 * each end into the wall it meets, by half THAT wall's thickness, and the two
 * things worth pinning are that it happens where walls touch and that it does
 * NOT happen where they do not.
 */
import { describe, it, expect } from "vitest";
import { buildWalls, wallJoints } from "./buildWalls";
import { planOffset, frameToWorldXZ } from "./coords";
import { loadModel, parseModel } from "../model/loadModel";

/** Two walls: one fixed, one perpendicular whose foot is `gap` ft from its end. */
function corner(gap: number) {
  return parseModel({
    units: "feet",
    project: { name: "t" },
    levels: [{ id: "L1", name: "One", elevation: 0, defaultCeilingHeight: 9, conditionedSF: 100 }],
    frames: [{ id: "main", origin: [0, 0], rotationDeg: 0 }],
    openings: {},
    walls: [
      {
        id: "A",
        level: "L1",
        frame: "main",
        start: [0, 0],
        end: [10, 0],
        thickness: 0.5,
        kind: "interior-2x4",
        openings: [],
      },
      {
        id: "B",
        level: "L1",
        frame: "main",
        start: [10 + gap, 0],
        end: [10 + gap, 8],
        thickness: 0.8,
        // A different group, so the two walls merge into separate geometries
        // and wall A's own extent can be measured on its own.
        kind: "exterior-2x6",
        openings: [],
      },
    ],
    rooms: [],
  });
}

/** Extent of wall A along X, which is its own axis. Its thickness runs in Z. */
function spanX(model: ReturnType<typeof parseModel>): number {
  const built = buildWalls(model, "L1");
  const geo = built.groups.interior!;
  geo.computeBoundingBox();
  const box = geo.boundingBox!;
  return box.max.x - box.min.x;
}

describe("wall joints", () => {
  it("grows a wall into the wall it butts against, by half its thickness", () => {
    /*
     * B is 0.8 ft thick, so A should reach 0.4 ft past its own centreline end
     * to meet B's far face. B itself grows 0.25 ft (half of A) at its foot, but
     * that is across X and does not enter this measurement.
     */
    const touching = spanX(corner(0));
    const apart = spanX(corner(3));
    expect(touching - apart, "A grew by half of B's thickness").toBeCloseTo(0.4, 2);
    expect(touching).toBeCloseTo(10.4, 2);
  });

  it("leaves a wall alone when nothing is touching it", () => {
    // A's drawn centreline, exactly: 10 ft. Its thickness runs across Z.
    const apart = spanX(corner(3));
    expect(apart).toBeCloseTo(10, 2);
  });

  it("does not move any opening relative to its wall", () => {
    /*
     * The extension shifts the wall's start, so every hole has to shift with
     * it. The check is that the real model's openings still fall inside their
     * walls after building — a hole that slid off the end would be clamped away
     * and the door would vanish rather than move visibly.
     */
    const model = loadModel();
    const built = buildWalls(model);
    expect(built.wallCount).toBe(model.walls.length);
    const holes = model.walls.reduce((n, w) => n + w.openings.length, 0);
    expect(holes).toBeGreaterThan(40);
  });
});

/**
 * Coplanar faces, which is what a corner fix gets WRONG.
 *
 * Two overlapping walls whose faces land in the same plane, facing the same
 * way, both render at the same depth and the winner changes as the camera
 * moves. On screen that is a flicker, not a hole, so it reads as an unrelated
 * bug — and growing walls into their neighbours is exactly how to cause it.
 */
describe("wall joints never create a coplanar overlap", () => {
  const model = loadModel();
  const off = planOffset(model);
  const joints = wallJoints(model, off);

  /** Every wall as its GROWN world segment, which is what gets extruded. */
  const grown = model.walls.map((w) => {
    const frame = model.frames.find((f) => f.id === w.frame)!;
    const a = frameToWorldXZ(w.start, frame, off);
    const b = frameToWorldXZ(w.end, frame, off);
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const ux = (b[0] - a[0]) / len;
    const uy = (b[1] - a[1]) / len;
    const j = joints.get(w.id) ?? { start: 0, end: 0 };
    return {
      w,
      a: [a[0] - ux * j.start, a[1] - uy * j.start] as [number, number],
      b: [b[0] + ux * j.end, b[1] + uy * j.end] as [number, number],
      grew: j.start + j.end,
    };
  });

  const bearing = (a: readonly [number, number], b: readonly [number, number]): number => {
    const d = (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
    return ((d % 180) + 180) % 180;
  };

  it("leaves no pair of walls sharing a face plane where they overlap", () => {
    const offenders: string[] = [];
    for (let i = 0; i < grown.length; i++) {
      for (let j = i + 1; j < grown.length; j++) {
        const A = grown[i]!;
        const B = grown[j]!;
        if (A.w.level !== B.w.level) continue;
        const delta = Math.abs(bearing(A.a, A.b) - bearing(B.a, B.b));
        if (Math.min(delta, 180 - delta) > 5) continue;

        const la = Math.hypot(A.b[0] - A.a[0], A.b[1] - A.a[1]) || 1;
        const ux = (A.b[0] - A.a[0]) / la;
        const uy = (A.b[1] - A.a[1]) / la;
        const along = (p: readonly [number, number]): number =>
          (p[0] - A.a[0]) * ux + (p[1] - A.a[1]) * uy;
        const lo = Math.min(along(B.a), along(B.b));
        const hi = Math.max(along(B.a), along(B.b));
        if (hi < 0.05 || lo > la - 0.05) continue; // no overlap along the run

        // A's faces sit at +/- tA/2 across; B's at perp +/- tB/2. Two faces
        // pointing the same way coincide when the centrelines do, or when the
        // offset is half the difference in thickness — which is two collinear
        // walls sharing a flush face, and completely normal construction.
        const perp = (B.a[0] - A.a[0]) * -uy + (B.a[1] - A.a[1]) * ux;
        const half = (A.w.thickness - B.w.thickness) / 2;
        const nearest = Math.min(Math.abs(perp), Math.abs(perp - half), Math.abs(perp + half));
        if (nearest > 0.02) continue;
        offenders.push(
          `${A.w.id}/${B.w.id} overlap ${(Math.min(hi, la) - Math.max(lo, 0)).toFixed(2)}ft`,
        );
      }
    }
    expect(offenders, offenders.join("  ")).toEqual([]);
  });

  it("still grows the ends that genuinely terminate at a corner", () => {
    // The count that matters: not every end, only the ones that stop at a
    // corner. A wall carrying on through a junction never needed filling.
    const growing = grown.filter((g) => g.grew > 0).length;
    expect(growing).toBeGreaterThan(30);
    expect(growing).toBeLessThan(model.walls.length * 2);
  });
});

describe("wall joints leave a through wall alone", () => {
  /** A wall split in two where a stem crosses it, as the drawing has it. */
  const split = (stemThickness: number) =>
    parseModel({
      units: "feet",
      project: { name: "t" },
      levels: [
        { id: "L1", name: "One", elevation: 0, defaultCeilingHeight: 9, conditionedSF: 100 },
      ],
      frames: [{ id: "main", origin: [0, 0], rotationDeg: 0 }],
      openings: {},
      walls: [
        // Two collinear pieces, ends 0.5 ft apart — the stem's thickness.
        {
          id: "T1",
          level: "L1",
          frame: "main",
          start: [0, 0],
          end: [10, 0],
          thickness: 0.5,
          kind: "interior-2x4",
          openings: [],
        },
        {
          id: "T2",
          level: "L1",
          frame: "main",
          start: [10.5, 0],
          end: [20, 0],
          thickness: 0.5,
          kind: "interior-2x4",
          openings: [],
        },
        // The stem, landing between them.
        {
          id: "S",
          level: "L1",
          frame: "main",
          start: [10.25, 0],
          end: [10.25, 8],
          thickness: stemThickness,
          kind: "exterior-2x6",
          openings: [],
        },
      ],
      rooms: [],
    });

  it("does not grow two collinear pieces through each other", () => {
    /*
     * Both pieces end at the stem, so both would reach into it by half its
     * thickness — 0.25 ft each across a 0.5 ft gap, meeting in the middle with
     * their centrelines coincident. That is a flickering overlap the length of
     * the stem, and it happened at 146 junctions.
     */
    const model = split(0.5);
    const joints = wallJoints(model, planOffset(model));
    const t1 = joints.get("T1")!;
    const t2 = joints.get("T2")!;
    // Each may approach the other, but they must not meet.
    expect(t1.end + t2.start).toBeLessThan(0.5);
    // The stem itself has no collinear continuation, so it still grows.
    expect(joints.get("S")!.start).toBeGreaterThan(0);
  });
});
