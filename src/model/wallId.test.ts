/**
 * Wall ids are the keys saved user schemes store finishes against, so these
 * tests are about not losing someone's work. The load-bearing one is
 * "parses back to its own wall": if that holds, a stale id from an older model
 * can be re-resolved by geometry, and a rebuild stops being destructive.
 */
import { describe, it, expect } from "vitest";
import {
  assignWallIds,
  baseWallId,
  bearingGap,
  isLegacyWallId,
  parseWallId,
  resolveWallId,
  wallPlacement,
  assertPlanIsWest,
  type IdFrame,
  type IdWall,
} from "./wallId";
import { loadModel } from "./loadModel";

const model = loadModel();
const frames = model.frames as unknown as IdFrame[];
const walls = model.walls as unknown as (IdWall & { id: string })[];

describe("wall id format", () => {
  const f: IdFrame[] = [{ id: "main", origin: [0, 0], rotationDeg: 0 }];

  it("encodes the plan midpoint and bearing", () => {
    const w: IdWall = { level: "L2", frame: "main", start: [-100, 40], end: [-80, 40] };
    // Midpoint (-90, 40), running due east -> bearing 0.
    expect(baseWallId(w, f)).toBe("W-L2-90x40-000");
  });

  it("treats a wall and its reverse as the same wall", () => {
    const a: IdWall = { level: "L2", frame: "main", start: [-100, 40], end: [-80, 50] };
    const b: IdWall = { level: "L2", frame: "main", start: [-80, 50], end: [-100, 40] };
    expect(baseWallId(a, f)).toBe(baseWallId(b, f));
  });

  it("never prints a negative bearing", () => {
    // Running north-west: atan2 gives a negative angle, which must fold to 0-179.
    const w: IdWall = { level: "L1", frame: "main", start: [-80, 50], end: [-100, 40] };
    const id = baseWallId(w, f)!;
    expect(id).not.toContain("--");
    expect(parseWallId(id)!.bearingDeg).toBeGreaterThanOrEqual(0);
    expect(parseWallId(id)!.bearingDeg).toBeLessThan(180);
  });

  it("round-trips through parseWallId", () => {
    const w: IdWall = { level: "L1", frame: "main", start: [-120, 33], end: [-100, 55] };
    const parts = parseWallId(baseWallId(w, f)!)!;
    const p = wallPlacement(w, f)!;
    expect(parts.level).toBe("L1");
    // parseWallId restores the sign encodeX dropped, so this is the original.
    expect(parts.x).toBeCloseTo(Math.round(p.x), 6);
    expect(parts.y).toBe(Math.round(p.y));
    expect(bearingGap(parts.bearingDeg, p.bearingDeg)).toBeLessThan(1);
  });

  it("rejects anything that is not an id", () => {
    for (const bad of ["", "W-L1", "W-L1-003", "wall", "W-L1-90x40-999", "W-L1-90x40"]) {
      expect(parseWallId(bad), bad).toBeNull();
    }
  });

  it("recognises the legacy index form, and does not confuse the two", () => {
    expect(isLegacyWallId("W-L1-003")).toBe(true);
    expect(isLegacyWallId("W-L2-549x301-070")).toBe(false);
    expect(parseWallId("W-L1-003")).toBeNull();
  });

  it("suffixes collisions from geometry alone, not from list order", () => {
    // Two distinct walls that round to the same foot and bearing.
    const a: IdWall = { level: "L1", frame: "main", start: [-50.0, 10.0], end: [-49.0, 10.0] };
    const b: IdWall = { level: "L1", frame: "main", start: [-50.0, 10.2], end: [-49.0, 10.2] };
    const forward = assignWallIds([a, b], f);
    const reversed = assignWallIds([b, a], f);
    expect(new Set(forward).size).toBe(2);
    // The same wall gets the same suffix whichever order it arrives in.
    expect(forward[0]).toBe(reversed[1]);
    expect(forward[1]).toBe(reversed[0]);
  });
});

describe("bearingGap", () => {
  it("folds 179 and 0 together", () => {
    expect(bearingGap(179.6, 0)).toBeCloseTo(0.4, 6);
    expect(bearingGap(10, 170)).toBeCloseTo(20, 6);
    expect(bearingGap(70, 70)).toBe(0);
  });
});

describe("against the real model", () => {
  it("gives every wall an id, all unique", () => {
    const ids = assignWallIds(walls, frames);
    expect(ids.filter((i) => i === null)).toEqual([]);
    expect(new Set(ids).size).toBe(walls.length);
  });

  it("keeps the whole building at negative plan X, which the format assumes", () => {
    expect(() => assertPlanIsWest(walls, frames)).not.toThrow();
  });

  it("collides rarely enough that a one-foot grid is the right choice", () => {
    // Stated rather than merely bounded: if a change makes this jump, the grid
    // or the format needs revisiting, not the number in this test.
    const base = walls.map((w) => baseWallId(w, frames));
    const collided = base.length - new Set(base).size;
    expect(collided, `${collided} walls share a base id`).toBeLessThanOrEqual(4);
  });

  it("PARSES BACK TO ITS OWN WALL — the assertion migration rests on", () => {
    /*
     * Every id, fed to `resolveWallId` against the model it came from, must
     * come back to the wall that produced it. If this holds, an id from an
     * older model resolves to the right wall in a newer one as long as the wall
     * has not moved more than the tolerance, which is what lets the model be
     * regenerated without emptying saved schemes.
     */
    const ids = assignWallIds(walls, frames);
    const placed = walls.map((w, i) => ({ ...w, id: ids[i]! }));
    const wrong: string[] = [];
    placed.forEach((w) => {
      const got = resolveWallId(w.id, placed, frames);
      if (got !== w.id) wrong.push(`${w.id} -> ${got ?? "null"}`);
    });
    expect(wrong, wrong.slice(0, 8).join("  |  ")).toEqual([]);
  });

  it("resolves a nudged id, and refuses a distant one", () => {
    const ids = assignWallIds(walls, frames);
    const placed = walls.map((w, i) => ({ ...w, id: ids[i]! }));
    const sample = placed[10]!;
    const p = wallPlacement(sample, frames)!;
    // An id one foot off in Y, as a re-detected wall might produce.
    const nudged = `W-${sample.level}-${Math.round(Math.abs(p.x))}x${Math.round(p.y) + 1}-${String(
      Math.round(p.bearingDeg) % 180,
    ).padStart(3, "0")}`;
    expect(resolveWallId(nudged, placed, frames)).toBe(sample.id);

    // Thirty feet away is a different wall, and must not be guessed at.
    const far = `W-${sample.level}-${Math.round(Math.abs(p.x)) + 30}x${Math.round(p.y)}-${String(
      Math.round(p.bearingDeg) % 180,
    ).padStart(3, "0")}`;
    expect(resolveWallId(far, placed, frames)).toBeNull();
  });

  it("refuses a wall running the wrong way at the same place", () => {
    const ids = assignWallIds(walls, frames);
    const placed = walls.map((w, i) => ({ ...w, id: ids[i]! }));
    const sample = placed[20]!;
    const p = wallPlacement(sample, frames)!;
    const across = `W-${sample.level}-${Math.round(Math.abs(p.x))}x${Math.round(p.y)}-${String(
      (Math.round(p.bearingDeg) + 90) % 180,
    ).padStart(3, "0")}`;
    expect(resolveWallId(across, placed, frames)).toBeNull();
  });

  it("stays short enough for the share link", () => {
    // Finishes are stored inverted (finish -> wall ids), so each id appears
    // once. The 6 KB URL ceiling is asserted in scheme.test.ts; this keeps the
    // per-id cost from drifting.
    const ids = assignWallIds(walls, frames).filter((i): i is string => i !== null);
    const longest = ids.reduce((a, b) => (b.length > a.length ? b : a));
    expect(longest.length, longest).toBeLessThanOrEqual(20);
  });
});
