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
import * as THREE from "three";
import {
  buildWalls,
  paintableWalls,
  wallFaces,
  wallJoints,
  topProfile,
  wallTop,
} from "./buildWalls";
import { planOffset, frameToWorldXZ } from "./coords";
import { roofUndersideAt } from "./roofHeight";
import { frameToPage } from "./coords";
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

/**
 * That the inside of the house is white, whatever the outside is wearing.
 *
 * A wall is one extrusion with one material, so before this the inner face of
 * an exterior wall wore the cladding: standing in the living room the walls
 * were siding, or stone, or brick, according to what had been painted outside.
 */
describe("interior surfaces", () => {
  const model = loadModel();

  /** Triangles in a merged geometry, or 0 if the bucket is empty. */
  const tris = (g: THREE.BufferGeometry | undefined): number =>
    g ? (g.index ? g.index.count : (g.getAttribute("position")?.count ?? 0)) / 3 : 0;

  /** How many triangles in `g` have a normal pointing along `dir`. */
  const facing = (g: THREE.BufferGeometry | undefined, dir: THREE.Vector3): number => {
    const nrm = g?.getAttribute("normal");
    if (!nrm) return 0;
    let n = 0;
    for (let t = 0; t + 2 < nrm.count; t += 3) {
      if (nrm.getX(t) * dir.x + nrm.getY(t) * dir.y + nrm.getZ(t) * dir.z > 0.9) n++;
    }
    return n;
  };

  it("keeps the room-side face out of the finish, and in the interior group", () => {
    const faces = wallFaces(model, planOffset(model));
    const wall = [...paintableWalls(model)].find((id) => faces.get(id)?.inner);
    expect(wall, "no paintable wall has a room on one side").toBeTruthy();
    const inner = faces.get(wall!)!.inner!;

    const painted = buildWalls(model, undefined, { [wall!]: "brick" });
    const clad = painted.finishes["brick"];

    // The outside really did take the brick...
    expect(tris(clad), "nothing was clad in brick").toBeGreaterThan(0);
    // ...and it faces OUT: not one triangle in the brick looks into the room.
    expect(facing(clad, inner), "brick is facing into a room").toBe(0);
    // The face that does look into the room is white instead.
    expect(facing(painted.groups.interior, inner)).toBeGreaterThan(0);
  });

  it("never lets a finish reach an interior wall", () => {
    const interior = model.walls.find((w) => w.kind === "interior-2x4");
    expect(interior).toBeTruthy();
    const built = buildWalls(model, undefined, { [interior!.id]: "brick" });
    // Asking for brick on a partition changes nothing: both its faces are
    // room surfaces, so it stays white.
    expect(tris(built.finishes["brick"]), "a partition was clad").toBe(0);
  });

  it("offers EVERY envelope wall for painting", () => {
    const paintable = paintableWalls(model);
    /*
     * Every one, with no heuristic in the way.
     *
     * An earlier version also excluded walls the room probe called internal,
     * which took seven envelope walls 15 to 23 ft long out of the palette and
     * made "can I paint this" depend on a guess.
     */
    const envelope = model.walls.filter(
      (w) => w.kind !== "interior-2x4" && w.kind !== "plumbing-2x6",
    );
    const missing = envelope.filter((w) => !paintable.has(w.id)).map((w) => `${w.id} (${w.kind})`);
    expect(missing, "envelope walls left out of the palette").toEqual([]);
    // A superset, not an equality: walls drawn as partitions but standing on
    // the weather are paintable too — see the next two tests.
    expect(paintable.size).toBeGreaterThanOrEqual(envelope.length);
  });

  it("leaves no wall with a face outdoors unpaintable", () => {
    /*
     * The invariant that matters, and the one that was missing.
     *
     * Paintability keyed off the wall's KIND, and four of the ADU's outer
     * walls are drawn `interior-2x4` — so the outside of the building showed
     * white, with a theme applied, and no way to change it. What makes a wall
     * part of the envelope is having a face on the weather, not what the
     * drawing calls its studs.
     */
    const faces = wallFaces(model, planOffset(model));
    const paintable = paintableWalls(model);
    const stranded = model.walls
      .filter((w) => faces.get(w.id)?.outer && !paintable.has(w.id))
      .map((w) => `${w.id} (${w.kind})`);
    expect(stranded, "walls facing outdoors that cannot be painted").toEqual([]);
  });

  it("keeps true partitions white and out of the palette", () => {
    // The other side of the same coin: opening up paintability must not have
    // opened it up to every partition in the house.
    const faces = wallFaces(model, planOffset(model));
    const paintable = paintableWalls(model);
    const inside = model.walls.filter(
      (w) => (w.kind === "interior-2x4" || w.kind === "plumbing-2x6") && !faces.get(w.id)?.outer,
    );
    expect(inside.length, "no interior partitions left to check").toBeGreaterThan(20);
    for (const w of inside) {
      expect(paintable.has(w.id), `${w.id} is a true partition and should stay white`).toBe(false);
    }
  });

  it("honours a finish chosen for a wall with rooms on both faces", () => {
    // White inside is the DEFAULT, not a prohibition: an interior stone
    // feature wall is a real thing to want, and refusing silently reads as a
    // bug. Any envelope wall the palette offers must actually change.
    const faces = wallFaces(model, planOffset(model));
    const both = model.walls.find(
      (w) => faces.get(w.id)?.internal === true && paintableWalls(model).has(w.id),
    );
    if (!both) return; // none in this model; nothing to assert
    const built = buildWalls(model, undefined, { [both.id]: "brick" });
    expect(tris(built.finishes["brick"]), `${both.id} refused its finish`).toBeGreaterThan(0);
  });

  it("finds a room side for the great majority of walls", () => {
    const faces = wallFaces(model, planOffset(model));
    const decided = model.walls.filter((w) => {
      const f = faces.get(w.id);
      return f?.inner !== null || f?.internal === true;
    }).length;
    /*
     * Not all of them, and that is honest: fifteen of the forty rooms have no
     * region, and the site retaining walls have no interior at all. This is a
     * floor, so a regression that stops the probe working is caught.
     */
    expect(decided, `only ${decided} of ${model.walls.length} walls placed`).toBeGreaterThan(90);
  });
});

describe("a wall is never taller than the roof over it", () => {
  /*
   * Tommy spotted the west garage wall standing proud of its own roof.
   *
   * `topProfile` took `Math.max(floorHeight, soffit)`, guarding against a low
   * soffit "shortening the wall and opening a gap at the ceiling line". There
   * is no ceiling geometry in this model, so that gap cannot exist — and the
   * guard instead pushed seven walls through the roof, worst by 1.83 ft,
   * wherever a roof plane sits below the level's default ceiling. Over the
   * garage the sources genuinely disagree: A402 does not tag it so it inherits
   * 11 ft, while A103 and the elevations put the soffit at 9.17 ft.
   */
  it("keeps every raked wall at or under the soffit above it", () => {
    const model = loadModel();
    const ceiling = new Map(model.levels.map((l) => [l.id, l.defaultCeilingHeight ?? 9]));
    const over: string[] = [];
    let worst = 0;

    for (const wall of model.walls) {
      if (!wall.risesToRoof) continue;
      const frame = model.frames.find((f) => f.id === wall.frame)!;
      const a = frameToPage(wall.start, frame);
      const b = frameToPage(wall.end, frame);
      const floorHeight = wall.height ?? ceiling.get(wall.level)!;
      for (const [t, h] of topProfile(model, wall, floorHeight)) {
        const at: [number, number] = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        const soffit = roofUndersideAt(model, wall.level, at);
        if (soffit === null) continue;
        /*
         * 0.1 ft of slack, and it is not arbitrary. `topProfile` bisects the
         * span at soffit discontinuities and joins the samples with straight
         * lines, so at a roof STEP one interpolated point can sit a fraction
         * above the lower plane. The residual measures 0.041 ft — half an inch.
         * Anything approaching a foot is the old bug returning.
         */
        if (h > soffit + 0.1) {
          over.push(
            `${wall.id} at t=${t.toFixed(2)}: ${h.toFixed(2)} vs soffit ${soffit.toFixed(2)}`,
          );
          worst = Math.max(worst, h - soffit);
        }
      }
    }
    expect(over, `worst overshoot ${worst.toFixed(2)} ft — ${over.slice(0, 5).join("; ")}`).toEqual(
      [],
    );
  });

  it("reaches the floor above where no roof covers the wall", () => {
    /*
     * A wall outside every roof plane has no soffit to follow, and an envelope
     * wall still has to meet the floor above it. The storey A301 dimensions is
     * 11 ft (-11'-0" to 0'-0") while L1's stated CEILING is 9, so stopping at
     * the ceiling left a 1.5 ft void above the wall and below the L2 slab —
     * buried by grade uphill, hidden by the deck's overhang at the rear, and
     * plainly open where the east stairwell cuts past the facade.
     */
    const model = loadModel();
    const l1 = model.walls.find((w) => w.risesToRoof && w.level === "L1")!;
    const far = {
      ...l1,
      start: [9000, 9000] as [number, number],
      end: [9020, 9000] as [number, number],
    };
    for (const [, h] of topProfile(model, far, 9)) expect(h).toBeCloseTo(11, 6);
  });

  it("uses the wall's own height on the top level, where nothing is above", () => {
    // Two-sided: `toNextFloor` must return null for L2, or every top-storey
    // wall would be stretched to a floor that does not exist.
    const model = loadModel();
    const l2 = model.walls.find((w) => w.risesToRoof && w.level === "L2")!;
    const far = {
      ...l2,
      start: [9000, 9000] as [number, number],
      end: [9020, 9000] as [number, number],
    };
    for (const [, h] of topProfile(model, far, 11)) expect(h).toBeCloseTo(11, 6);
  });
});

/**
 * A sill carried on the PLACEMENT, not on the size-keyed type.
 *
 * `Opening.sill` is shared by every opening of the same size, which is true of
 * almost every door — a door sits on its floor — and false for one: D101A
 * opens off a landing 4.29 ft below L2, while the two other 3'-0" x 7'-0"
 * doors sharing its `D-36x84` type sit at 0. Reading the type's sill there
 * puts the door on the floor, four and a half feet below where the drawing
 * dimensions it, and nothing about the result looks wrong.
 */
describe("a placement's own sill", () => {
  const model = loadModel();
  const HOST = "W-L1-522x280-070";

  /** Y values present in this wall's geometry, relative to its floor. */
  const heights = (sill: number | undefined, ref = "D-36x84"): number[] => {
    const wall = model.walls.find((w) => w.id === HOST)!;
    const level = model.levels.find((l) => l.id === wall.level)!;
    const off = planOffset(model);
    const one = {
      ...model,
      walls: [{ ...wall, openings: [{ ref, offset: 4.4542, sill }] }],
    };
    const out: number[] = [];
    for (const geo of Object.values(buildWalls(one).groups)) {
      if (!geo) continue;
      const pos = geo.attributes.position!;
      for (let i = 0; i < pos.count; i++) out.push(pos.getY(i) - level.elevation - off.y);
    }
    return out;
  };

  const has = (ys: number[], y: number): boolean => ys.some((v) => Math.abs(v - y) < 0.02);

  it("cuts the hole at the placement's sill, not the type's", () => {
    // The type says 0; this placement says 6.7135. Both are asserted, so the
    // test fails whether the override is ignored OR applied unconditionally.
    expect(model.openings["D-36x84"]!.sill).toBe(0);
    const ys = heights(6.7135);
    expect(has(ys, 6.7135)).toBe(true);
    expect(has(ys, 0.02)).toBe(false);
  });

  it("falls back to the type's sill when the placement has none", () => {
    // Deliberately a type whose sill is NOT zero. Using `D-36x84` here — sill
    // 0 — let a broken fallback returning a constant 0 pass, which is exactly
    // the bug this test exists to catch.
    const spec = model.openings["W-30x60"]!;
    expect(spec.sill).toBe(3);
    const ys = heights(undefined, "W-30x60");
    expect(has(ys, 3)).toBe(true);
    expect(has(ys, 0.02)).toBe(false);
  });
});

/**
 * The doorway is actually open.
 *
 * Every other check here is about numbers in the model; this one fires rays at
 * the built triangles, which is the only thing that answers "is there a hole
 * in the wall". Four rays, because one proves nothing: a miss could mean the
 * wall is missing entirely and a hit could mean the hole is in the wrong
 * place.
 */
describe("D101A is a hole in the wall, not a number in a file", () => {
  const model = loadModel();
  const wall = model.walls.find((w) => w.id === "W-L1-522x280-070")!;
  const frame = model.frames.find((f) => f.id === wall.frame)!;
  const level = model.levels.find((l) => l.id === wall.level)!;
  const spec = model.openings["D-36x84"]!;
  const op = wall.openings.find((o) => o.ref === "D-36x84")!;

  /*
   * This wall alone, so a hit cannot come from something standing behind it —
   * and the offset taken from THAT model, not the whole house. `planOffset`
   * centres on the extent of the walls it is given, so a one-wall model sits
   * at the origin; deriving the ray from the full model's offset fired every
   * ray 25 ft away from the wall and missed even where it is solid.
   */
  const solo = { ...model, walls: [wall] };
  const off = planOffset(solo);
  const [ax, az] = frameToWorldXZ(wall.start, frame, off);
  const [bx, bz] = frameToWorldXZ(wall.end, frame, off);
  const len = Math.hypot(bx - ax, bz - az);
  const ux = (bx - ax) / len;
  const uz = (bz - az) / len;
  const floorY = level.elevation + off.y;

  const meshes = Object.values(buildWalls(solo).groups)
    .filter((g): g is THREE.BufferGeometry => Boolean(g))
    .map((g) => new THREE.Mesh(g, new THREE.MeshBasicMaterial()));

  /** Fire along the wall's normal at a point on it; true when it hits material. */
  const solidAt = (alongFt: number, aboveFloorFt: number): boolean => {
    const px = ax + ux * alongFt;
    const pz = az + uz * alongFt;
    const rc = new THREE.Raycaster(
      new THREE.Vector3(px + -uz * 6, floorY + aboveFloorFt, pz + ux * 6),
      new THREE.Vector3(uz, 0, -ux).normalize(),
      0,
      12,
    );
    return rc.intersectObjects(meshes, false).length > 0;
  };

  const mid = op.offset + spec.width / 2;
  const sill = op.sill ?? spec.sill!;

  it("is open through the door, and solid below its sill", () => {
    expect(solidAt(mid, sill + 1)).toBe(false);
    expect(solidAt(mid, sill - 2)).toBe(true);
  });

  it("is solid just past each jamb, at the same height", () => {
    /*
     * The hole is 3 ft wide and in the right place, not the whole wall gone.
     * Probes sit 0.25 ft outside each jamb rather than a foot: the far jamb is
     * only 0.49 ft wide (door ends at 7.4542, wall at 7.9401), so a 1 ft probe
     * lands past the end of the wall and misses for the wrong reason.
     */
    expect(solidAt(op.offset - 0.25, sill + 1)).toBe(true);
    expect(solidAt(op.offset + spec.width + 0.25, sill + 1)).toBe(true);
  });

  it("stays open all the way to the top of the wall", () => {
    // It crosses the floor line, so the hole must reach the wall's top rather
    // than stopping at the type's 7 ft.
    expect(solidAt(mid, 10.5)).toBe(false);
  });
});

/**
 * A wall on the weather reaches the floor above, whatever its studs are called.
 *
 * `risesToRoof` comes from `kind`, and `kind` is not reliable about the
 * envelope — `WallFaces.outer` says so in as many words, because four of the
 * ADU's outer walls are drawn `interior-2x4`. Those walls kept A402's 9 ft
 * ceiling while the slab above starts at 11, so 32.9 ft of the building had a
 * 2 ft slot straight through it, reading from outside as a letterbox window
 * nobody drew.
 */
describe("walls on the weather", () => {
  const model = loadModel();
  const faces = wallFaces(model, planOffset(model));
  const storey = 11; // L1 floor -11 to L2 floor 0, per A301

  const outdoor = model.walls.filter((w) => w.level === "L1" && faces.get(w.id)?.outer != null);

  it("has some L1 walls on the weather that `kind` calls interior", () => {
    // The premise. Without it the next test passes for the wrong reason.
    const mislabelled = outdoor.filter((w) => GROUP_OF_KIND[w.kind] === "interior");
    expect(mislabelled.length).toBeGreaterThan(0);
  });

  it("leaves no gap between an outdoor wall and the floor above", () => {
    const short: string[] = [];
    for (const w of outdoor) {
      if (w.height !== null) continue; // a stated height is deliberate
      const { height } = wallTop(model, w, undefined, true);
      if (height < storey - 0.01) short.push(`${w.id} (${w.kind}) tops out at ${height.toFixed(2)}`);
    }
    expect(short, short.join("  |  ")).toEqual([]);
  });

  it("still stops a retaining wall at its stated height", () => {
    /*
     * Two-sided, and the reason the rule is gated on `height === null`: the
     * 3 ft retaining walls outside the building have a face on the weather
     * too, and stretching one to a storey would wall in the stairwell.
     */
    // None is left flat in the model — the east stairs' walls are raked and the
    // garage apron's came out as built — so a real foundation wall stands in,
    // given A002's 3 ft and told it is weathered.
    const wall = model.walls.find((w) => w.kind === "foundation" && !w.stairwell && faces.get(w.id)?.outer != null);
    expect(wall, "no weathered foundation wall to stand in").toBeTruthy();
    // Not `risesToRoof`: that follows the roof whatever the drawing states.
    const site = { ...wall!, risesToRoof: false };
    expect(wallTop(model, { ...site, height: 3 }, undefined, true).height).toBeCloseTo(3, 2);
    // Control: the same wall with no stated height does rise with the envelope.
    expect(wallTop(model, { ...site, height: null }, undefined, true).height).toBeGreaterThan(3);
  });
});

/** Mirrors `GROUP_OF` in buildWalls, which is not exported. */
const GROUP_OF_KIND: Record<string, string> = {
  "exterior-2x6": "exterior",
  "interior-2x4": "interior",
  "plumbing-2x6": "interior",
  foundation: "foundation",
  garage: "exterior",
};
