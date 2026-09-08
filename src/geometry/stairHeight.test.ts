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
import { nearestTread, rakeProfile, stairAlong, stairProfile } from "./stairHeight";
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
    railings: [
      // The stair's own rail, on the floor the flight is measured from.
      { level: "L1", a: [1.6, 0], b: [1.6, 13.6] },
      // The guard around the hole it comes up through, in the same place but
      // on the floor above. This one must stay level.
      { level: "L2", a: [1.6, 0], b: [1.6, 13.6] },
    ],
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
    expect(stairAlong(m, [1.6, 0], [1.6, 13.6], 1.5, 0.6, "L1")).toBe("S1");
  });

  it("does not let a long run be claimed by brushing a stair's end", () => {
    /*
     * The failure this prevents: a 39 ft deck rail that merely ends beside a
     * stair's head took that stair's height along its ENTIRE length — 39 ft of
     * guardrail at the elevation of somewhere else.
     */
    const m = well();
    expect(stairAlong(m, [1.6, 0], [1.6, 60], 1.5, 0.6, "L1")).toBeNull();
    // With a low bar — how the flagged stairwell walls ask — it is claimed.
    expect(stairAlong(m, [1.6, 0], [1.6, 60], 1.5, 0.15, "L1")).toBe("S1");
  });
});

describe("levels", () => {
  it("does not let a floor's guardrail follow a stair below it", () => {
    /*
     * The regression Tommy caught: "what happened to the railing on the deck?"
     *
     * A stair's own rail and the GUARD around the hole it comes up through sit
     * right beside the same treads. The rail rakes; the guard is a floor edge
     * and stays level. Without the level filter the main deck's guardrail was
     * dragged from +3 down to -4.8, into the stairwell.
     */
    const m = well();
    const rail: [readonly [number, number], readonly [number, number]] = [
      [1.6, 0],
      [1.6, 13.6],
    ];
    // The flight is measured from L1, so an L1 rail beside it rakes...
    expect(stairAlong(m, rail[0], rail[1], 1.5, 0.6, "L1")).toBe("S1");
    // ...and a rail on the floor ABOVE, in the same place, does not.
    expect(stairAlong(m, rail[0], rail[1], 1.5, 0.6, "L2")).toBeNull();
  });

  it("keeps flat and raked railings on the SAME level, together", () => {
    /*
     * The bug Tommy hit: "missing the handrail on both L1 and L2 decking".
     *
     * `mergeGeometries` returns NULL — console error, no throw — when some
     * inputs are indexed and some are not. A flat rail is a BoxGeometry, which
     * is indexed; a raked one is an ExtrudeGeometry, which is not. One merge
     * makes one geometry per level, so the moment a level had both kinds, EVERY
     * railing on it vanished. Both levels had both kinds.
     *
     * The earlier fixture missed it by having exactly one rail per level, so no
     * level was ever mixed. This one puts both on one level, which is the only
     * arrangement that reproduces it.
     */
    const base = JSON.parse(JSON.stringify(well())) as Record<string, unknown>;
    base.railings = [
      // On the stair, so raked: an ExtrudeGeometry.
      { level: "L1", a: [1.6, 0], b: [1.6, 13.6] },
      // Well clear of it, so flat: a BoxGeometry.
      { level: "L1", a: [40, 0], b: [40, 12] },
    ];
    const geo = buildFeatures(parseModel(base)).railings.L1;
    expect(geo, "the whole level's railings went missing").toBeTruthy();
    geo!.computeBoundingBox();
    const box = geo!.boundingBox!;
    // Both are there: the flat one is 40 ft east, the raked one at x = 1.6.
    expect(box.max.x - box.min.x).toBeGreaterThan(30);
    // ...and the raked one still spans the stair's rise.
    expect(box.max.y - box.min.y).toBeGreaterThan(8);
  });

  it("builds the guard above a stair flat, and the stair's own rail raked", () => {
    /*
     * Both rails are in the SAME place; only their level differs. Asserted on
     * the built geometry, because the decision has two paths — which stair a
     * run belongs to, and which treads its profile reads — and an earlier fix
     * filtered only the second. That left the guard flat at elevation zero by
     * coincidence, since zero happens to be the upper floor.
     */
    const built = buildFeatures(well()).railings;
    const spanY = (geo: (typeof built)[string]): number => {
      geo!.computeBoundingBox();
      return geo!.boundingBox!.max.y - geo!.boundingBox!.min.y;
    };
    // The stair climbs 10.2 ft, so its rail spans that plus its own height.
    expect(spanY(built.L1!), "the stair's rail rakes").toBeGreaterThan(8);
    // The guard is a floor edge: its own height and nothing more.
    expect(spanY(built.L2!), "the guard above stays level").toBeCloseTo(3, 1);
  });

  it("keeps every flat railing at its own floor", () => {
    const model = loadModel();
    for (const level of model.levels) {
      const geo = buildFeatures(model).railings[level.id];
      if (!geo) continue;
      geo.computeBoundingBox();
      // Nothing may sit below its own floor unless it is on a stair that
      // descends from it — measured against the lowest stair beside it.
      const lowestStair = Math.min(
        ...model.stairs
          .filter((st) => st.level === level.id)
          .map((st) => level.elevation + st.baseOffsetFt),
        level.elevation,
      );
      expect(geo.boundingBox!.min.y, `${level.id} railings`).toBeGreaterThan(lowestStair - 1.5);
    }
  });
});

describe("stairProfile", () => {
  it("descends with the stair", () => {
    const p = stairProfile(well(), [1.6, 13.6], [1.6, 0], "S1", "L1")!;
    expect(p).not.toBeNull();
    expect(p[0]!).toBeGreaterThan(p[p.length - 1]!);
    // 17 treads at 0.6 ft: about 10 ft of fall across the run.
    expect(p[0]! - p[p.length - 1]!).toBeGreaterThan(8);
  });

  it("returns nothing at all rather than a profile of zeros", () => {
    /*
     * Zeros are not a neutral answer — they are an ELEVATION. A rail placed at
     * absolute zero lands on the upper floor wherever it happens to be, and it
     * read as correct only because this house's upper floor IS the zero datum.
     */
    expect(stairProfile(well(), [1.6, 0], [1.6, 13.6], "S1", "L2")).toBeNull();
    expect(stairProfile(well(), [90, 90], [90, 100], "S1", "L1")).toBeNull();
  });

  it("holds level where the run carries on past the stair", () => {
    // What the ground does either side of a cut. Dropping to zero instead
    // would put the wall's top below its own floor.
    const p = stairProfile(well(), [1.6, 0], [1.6, 40], "S1", "L1")!;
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
      const id = stairAlong(model, toPage(w.start), toPage(w.end), 4, 0.15, w.level);
      expect(id, `${w.id} found no stair to follow`).not.toBeNull();
      const tops = stairProfile(model, toPage(w.start), toPage(w.end), id!, w.level)!;
      expect(tops, `${w.id} profile`).not.toBeNull();
      const level = model.levels.find((l) => l.id === w.level)!;
      // Every sample below the flat height it would otherwise stand at.
      for (const t of tops) {
        expect(t + 3 - level.elevation, `${w.id}`).toBeLessThanOrEqual(w.height! + 0.01);
      }
    }
  });
});

describe("rakeProfile", () => {
  it("straightens a tread-by-tread staircase into an even rake", () => {
    // Two samples per tread, as nearest-tread lookup produces.
    const stepped = [0, 0, 1, 1, 2, 2, 3, 3];
    const raked = rakeProfile(stepped);
    expect(raked[0]).toBe(0);
    expect(raked[raked.length - 1]).toBe(3);

    /*
     * No step is ever repeated: the sawtooth is gone.
     *
     * The climb is evenly spaced, and only the outermost sample at each end
     * repeats — a duplicated end value is indistinguishable from a run that
     * carries on past the stair, so it is kept as a tail either way. One
     * sample of level rail at each end is not visible; a sawtooth was.
     */
    const climb = raked.slice(1, -1);
    const gaps = climb.slice(1).map((v, i) => v - climb[i]!);
    for (const g of gaps) expect(g).toBeCloseTo(gaps[0]!, 10);
    expect(gaps[0]).toBeGreaterThan(0);
  });

  it("keeps the flat tails where the run carries on past the stair", () => {
    const held = [5, 5, 5, 6, 7, 8, 8, 8];
    const raked = rakeProfile(held);
    // The tails are the ground either side of the cut and must stay level.
    expect(raked.slice(0, 3)).toEqual([5, 5, 5]);
    expect(raked.slice(5)).toEqual([8, 8, 8]);
    // The climb between them is monotone.
    for (let i = 3; i <= 5; i++) expect(raked[i]!).toBeGreaterThan(raked[i - 1]!);
  });

  it("leaves a level run alone, and is safe on a run too short to rake", () => {
    expect(rakeProfile([4, 4, 4, 4])).toEqual([4, 4, 4, 4]);
    expect(rakeProfile([1, 9])).toEqual([1, 9]);
    expect(rakeProfile([])).toEqual([]);
  });
});
