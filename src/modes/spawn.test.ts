/**
 * Where a walkthrough starts.
 *
 * The room list can now say "walk here", which makes the spawn a decision with
 * two inputs instead of one — and the precedence between them is the whole of
 * the new behavior, so it is tested rather than left as a branch nobody ran.
 */
import { describe, it, expect } from "vitest";
import { spawnPoint } from "./WalkMode";

/** Plan -> world, as `planToWorldXZ` does it: X passes through, Y negates. */
const toWorld = (p: [number, number]): [number, number] => [p[0] - 100, -(p[1] - 200)];

const ROOMS = [
  { x: 0, z: 0 },
  { x: 10, z: 0 },
  { x: 40, z: 0 }, // far out, so the centroid is not on a room
];

describe("spawnPoint", () => {
  it("uses the asked-for room, converted to world", () => {
    expect(spawnPoint([130, 180], ROOMS, toWorld)).toEqual([30, 20]);
  });

  it("prefers the asked-for room over the central one", () => {
    // Two-sided: the same rooms with no request give a different answer, so
    // this cannot pass by the fallback happening to agree.
    const asked = spawnPoint([130, 180], ROOMS, toWorld);
    const fallback = spawnPoint(null, ROOMS, toWorld);
    expect(asked).not.toEqual(fallback);
  });

  it("falls back to the room nearest the centroid", () => {
    // Centroid of x = 0, 10, 40 is 16.7, so the nearest room is x = 10 — not
    // the first in the list, and not the centroid itself.
    expect(spawnPoint(null, ROOMS, toWorld)).toEqual([10, 0]);
  });

  it("returns null with no request and no traced room", () => {
    /*
     * Not the origin. On this lot the world origin sits outside the building,
     * so defaulting there drops the player in the dirt looking at a wall; the
     * caller leaves the camera alone instead.
     */
    expect(spawnPoint(null, [], toWorld)).toBeNull();
  });

  it("does not need a traced room when one was asked for", () => {
    expect(spawnPoint([130, 180], [], toWorld)).toEqual([30, 20]);
  });
});
