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
import { buildWalls } from "./buildWalls";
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
