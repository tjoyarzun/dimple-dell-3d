/**
 * That a shaped piece still occupies exactly the footprint it declares.
 *
 * This is the test the whole feature rests on. Putting furniture in an unbuilt
 * house answers "does a king bed fit in there, with room to walk round it",
 * and that answer is worth nothing if the piece is not the size the catalogue
 * says. A single box could not get this wrong; an assembly of eleven parts can,
 * silently, and the model would then quietly lie about clearances.
 */
import { describe, it, expect } from "vitest";
import * as THREE from "three";
import { partsFor, PLAIN_BOX, SHAPED_KINDS, QUARTZITE } from "./shapes";
import { pieceGeometry } from "./build";
import { CATALOGUE } from "./catalogue";

const itemOf = (kind: string) => CATALOGUE.find((i) => i.kind === kind)!;
const sizeOf = (kind: string) => itemOf(kind).size;
const heightOf = (kind: string) => itemOf(kind).heightFt;

/** Which of the four plan quadrants a piece's parts actually occupy. */
function occupiedCorners(kind: string): Record<string, boolean> {
  const parts = partsFor(kind, sizeOf(kind), heightOf(kind));
  const probe = (x: number, z: number): boolean =>
    parts.some(
      (p) => Math.abs(x - p.at[0]) <= p.size[0] / 2 && Math.abs(z - p.at[2]) <= p.size[2] / 2,
    );
  return {
    backLeft: probe(-0.4, -0.4),
    backRight: probe(0.4, -0.4),
    frontLeft: probe(-0.4, 0.4),
    frontRight: probe(0.4, 0.4),
  };
}

describe("furniture shapes stay inside their footprint", () => {
  it("keeps every part of every catalogue kind within the unit box", () => {
    const strays: string[] = [];
    for (const item of CATALOGUE) {
      for (const [i, part] of partsFor(item.kind, item.size, item.heightFt).entries()) {
        const half = (n: number): number => n / 2;
        const checks: [string, number, number, number][] = [
          ["x", part.at[0], half(part.size[0]), 0.5],
          ["z", part.at[2], half(part.size[2]), 0.5],
        ];
        for (const [axis, at, h, limit] of checks) {
          if (at - h < -limit - 1e-9 || at + h > limit + 1e-9) {
            strays.push(`${item.kind} part ${i} leaves the footprint in ${axis}`);
          }
        }
        const lo = part.at[1] - half(part.size[1]);
        const hi = part.at[1] + half(part.size[1]);
        if (lo < -1e-9) strays.push(`${item.kind} part ${i} sinks below the floor`);
        if (hi > 1 + 1e-9) strays.push(`${item.kind} part ${i} rises above its height`);
      }
    }
    expect(strays, strays.join("  |  ")).toEqual([]);
  });

  it("builds geometry whose bounds match the declared size", () => {
    /*
     * The parts are fractions, so this is the end-to-end check: a real king
     * bed's geometry must measure a king bed. Bounds may be SMALLER than the
     * declared box — a pedestal table's base is — but never larger.
     */
    const wrong: string[] = [];
    for (const item of CATALOGUE) {
      const geo = pieceGeometry(item.kind, item.size, item.heightFt, item.color);
      if (!geo) {
        wrong.push(`${item.kind}: no geometry`);
        continue;
      }
      geo.computeBoundingBox();
      const b = geo.boundingBox!;
      const slack = 1e-6;
      if (b.min.x < -item.size[0] / 2 - slack) wrong.push(`${item.kind} too wide left`);
      if (b.max.x > item.size[0] / 2 + slack) wrong.push(`${item.kind} too wide right`);
      if (b.min.z < -item.size[1] / 2 - slack) wrong.push(`${item.kind} too deep back`);
      if (b.max.z > item.size[1] / 2 + slack) wrong.push(`${item.kind} too deep front`);
      if (b.min.y < -slack) wrong.push(`${item.kind} below the floor`);
      if (b.max.y > item.heightFt + slack) wrong.push(`${item.kind} too tall`);
      geo.dispose();
    }
    expect(wrong, wrong.join("  |  ")).toEqual([]);
  });

  it("gives every part a colour, so nothing renders white", () => {
    // The material is white and MULTIPLIES by the vertex colour, so a part
    // with no colour attribute would come out blank rather than tinted.
    const item = CATALOGUE.find((i) => i.kind === "sofa")!;
    const geo = pieceGeometry(item.kind, item.size, item.heightFt, item.color)!;
    const colour = geo.getAttribute("color");
    expect(colour, "no vertex colours").toBeTruthy();
    expect(colour.count).toBe(geo.getAttribute("position").count);
    let sum = 0;
    for (let i = 0; i < colour.count; i++) sum += colour.getX(i) + colour.getY(i) + colour.getZ(i);
    expect(sum, "vertex colours are all black").toBeGreaterThan(0);
    geo.dispose();
  });

  it("merges to one geometry even when boxes meet cylinders", () => {
    /*
     * `mergeGeometries` returns null — console error, no throw — when some
     * inputs are indexed and some are not, and Box and Cylinder disagree. The
     * railings lost a whole level to exactly this once, so the kinds that mix
     * the two are worth naming.
     */
    for (const kind of ["toilet", "car-model-y", "vanity-72", "washer", "bar-stool"]) {
      const item = CATALOGUE.find((i) => i.kind === kind)!;
      const geo = pieceGeometry(kind, item.size, item.heightFt, item.color);
      expect(geo, `${kind} failed to merge`).not.toBeNull();
      expect(geo!.getAttribute("position").count).toBeGreaterThan(0);
      geo!.dispose();
    }
  });

  it("covers the catalogue, and falls back honestly where it does not", () => {
    const shaped = new Set(SHAPED_KINDS);
    const plain = CATALOGUE.filter((i) => !shaped.has(i.kind)).map((i) => i.kind);
    // Rugs and the generic box SHOULD be plain boxes — a rug is a flat slab.
    // Anything else unshaped is a gap, listed so it is a decision not a
    // surprise.
    expect(plain.sort()).toEqual(["box", "rug-5x8", "rug-8x10", "rug-9x12", "runner"]);
    expect(partsFor("rug-5x8", [5, 8], 0.1)).toEqual(PLAIN_BOX);
    expect(partsFor("not-a-real-kind", [3, 3], 3)).toEqual(PLAIN_BOX);
  });

  it("hangs the hanging plants, leaving the floor below them clear", () => {
    for (const kind of ["plant-hanging-pothos", "plant-hanging-fern"]) {
      const item = CATALOGUE.find((c) => c.kind === kind)!;
      const lowest = Math.min(
        ...partsFor(kind, item.size, item.heightFt).map((p) => p.at[1] - p.size[1] / 2),
      );
      expect(lowest, `${kind} reaches down to ${lowest.toFixed(2)} of its height`).toBeGreaterThan(
        0.3,
      );
    }
  });

  it("puts a tree's crown above its trunk, wider than it", () => {
    for (const kind of ["garden-aspen", "garden-shade-tree"]) {
      const item = CATALOGUE.find((c) => c.kind === kind)!;
      const [trunk, ...crown] = partsFor(kind, item.size, item.heightFt);
      expect(trunk!.round, `${kind}'s first part should be its trunk`).toBe("y");
      for (const c of crown) {
        expect(c.size[0], `${kind} crown narrower than trunk`).toBeGreaterThan(trunk!.size[0] * 4);
        expect(c.at[1] + c.size[1] / 2, `${kind} crown below the trunk top`).toBeGreaterThan(
          trunk!.size[1] * 0.6,
        );
      }
    }
  });

  it("keeps the part count modest, since every piece is one mesh", () => {
    // A draw call per piece is the budget; triangles are not free either. The
    // most elaborate thing here is a car at fourteen parts.
    for (const item of CATALOGUE) {
      expect(
        partsFor(item.kind, item.size, item.heightFt).length,
        `${item.kind} has too many parts`,
      ).toBeLessThanOrEqual(20);
    }
  });
});

describe("the back of a piece faces plan north", () => {
  it("puts a bed's headboard and a sofa's back at -z", () => {
    /*
     * A stated convention, because it decides what "rotation 0" means. Both
     * are found by looking for the part that hugs the -z face.
     */
    for (const kind of ["bed-king", "sofa", "toilet"]) {
      const parts = partsFor(kind, sizeOf(kind), heightOf(kind));
      const backmost = parts.reduce((a, b) =>
        a.at[2] - a.size[2] / 2 <= b.at[2] - b.size[2] / 2 ? a : b,
      );
      expect(backmost.at[2], `${kind}'s back is not at -z`).toBeLessThan(0);
    }
  });

  it("puts a screen and a drawer front at +z, where you stand", () => {
    for (const kind of ["tv-65", "dresser", "fridge"]) {
      const parts = partsFor(kind, sizeOf(kind), heightOf(kind));
      const frontmost = parts.reduce((a, b) =>
        a.at[2] + a.size[2] / 2 >= b.at[2] + b.size[2] / 2 ? a : b,
      );
      expect(frontmost.at[2], `${kind} has nothing facing front`).toBeGreaterThan(0);
    }
  });
});

describe("shapes are cheap", () => {
  it("builds the whole catalogue's geometry quickly", () => {
    // Placed pieces rebuild on resize, so this runs interactively.
    const started = Date.now();
    for (const item of CATALOGUE) {
      pieceGeometry(item.kind, item.size, item.heightFt, item.color)?.dispose();
    }
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it("keeps a piece's triangle count small", () => {
    const geo = pieceGeometry("car-pickup", [6.8, 19.3], 6.4, "#8a9096")!;
    const pos = geo.getAttribute("position");
    const tris = (geo.index ? geo.index.count : pos.count) / 3;
    expect(tris).toBeLessThan(600);
    geo.dispose();
  });
});

describe("THREE is imported for a reason", () => {
  it("produces real BufferGeometry", () => {
    const geo = pieceGeometry("sofa", [7, 3.2], 2.8, "#b9bfc7")!;
    expect(geo).toBeInstanceOf(THREE.BufferGeometry);
    geo.dispose();
  });
});

describe("the L sectional is an L", () => {
  /*
   * Its catalogue size is a BOUNDING BOX, not a solid — the comment in
   * catalogue.ts says so. Drawn as a filled rectangle it claimed a corner it
   * does not occupy, which is the corner a coffee table or a walking route
   * goes in, so a sectional made the room read a third more furnished than it
   * is. These tests pin the open quadrant, because "looks like an L" is not
   * something the footprint invariant can check: an L and a rectangle have the
   * same bounding box.
   */
  it("leaves one quadrant open, on the correct side for each variant", () => {
    const left = occupiedCorners("sectional");
    expect(left.frontRight, "sectional should be open at the front right").toBe(false);
    expect(left.backLeft && left.backRight && left.frontLeft).toBe(true);

    const right = occupiedCorners("sectional-r");
    expect(right.frontLeft, "sectional-r should be open at the front left").toBe(false);
    expect(right.backLeft && right.backRight && right.frontRight).toBe(true);
  });

  it("still claims its full bounding box, so the footprint stays honest", () => {
    // The open quadrant must not shrink the declared extent — a 8'-10" piece
    // is still 8'-10" wide and its back still reaches the wall.
    for (const kind of ["sectional", "sectional-r"]) {
      const item = itemOf(kind);
      const geo = pieceGeometry(kind, item.size, item.heightFt, item.color)!;
      geo.computeBoundingBox();
      const b = geo.boundingBox!;
      expect(b.min.x).toBeCloseTo(-item.size[0] / 2, 5);
      expect(b.max.x).toBeCloseTo(item.size[0] / 2, 5);
      expect(b.min.z).toBeCloseTo(-item.size[1] / 2, 5);
      expect(b.max.z).toBeCloseTo(item.size[1] / 2, 2);
      geo.dispose();
    }
  });

  it("covers about two thirds of the rectangle, not all of it", () => {
    for (const kind of ["sectional", "sectional-r"]) {
      const parts = partsFor(kind, sizeOf(kind), heightOf(kind));
      const N = 60;
      let hit = 0;
      for (let i = 0; i < N; i++) {
        for (let j = 0; j < N; j++) {
          const x = -0.5 + (i + 0.5) / N;
          const z = -0.5 + (j + 0.5) / N;
          if (
            parts.some(
              (p) =>
                Math.abs(x - p.at[0]) <= p.size[0] / 2 && Math.abs(z - p.at[2]) <= p.size[2] / 2,
            )
          ) {
            hit++;
          }
        }
      }
      const fraction = hit / (N * N);
      expect(fraction, `${kind} covers ${(fraction * 100).toFixed(0)}%`).toBeGreaterThan(0.5);
      expect(fraction, `${kind} covers ${(fraction * 100).toFixed(0)}%`).toBeLessThan(0.85);
    }
  });

  it("keeps both arms a real seat deep, whatever the footprint", () => {
    /*
     * The reason this recipe takes the real size at all. A pure-fraction L on
     * a 8.8 x 7.1 box would make the return 8.8 * f wide and the back arm
     * 7.1 * f deep — one of them wrong by 24%. Both should land near 3.2 ft.
     */
    // Measured on the plinths, which are inset a little from the arm's nominal
    // outline, so the check is "within a few inches of a seat depth" rather
    // than an exact figure.
    const near = (ft: number, label: string): void => {
      expect(Math.abs(ft - 3.2), `${label} is ${ft.toFixed(2)} ft deep`).toBeLessThan(0.3);
    };
    const item = itemOf("sectional");
    const parts = partsFor("sectional", item.size, item.heightFt);
    near(parts[0]!.size[2] * item.size[1], "the back arm");
    near(parts[1]!.size[0] * item.size[0], "the chaise");

    // And a resized one keeps that depth rather than scaling it.
    const wide = partsFor("sectional", [14, 7.1], 2.5);
    near(wide[1]!.size[0] * 14, "a widened chaise");
    // Portrait too, where the recipe is transposed.
    const r = itemOf("sectional-r");
    const mirrored = partsFor("sectional-r", r.size, r.heightFt);
    near(mirrored[0]!.size[0] * r.size[0], "the mirrored back arm");
  });
});

describe("kitchen cabinetry is wood carrying a stone worktop", () => {
  /*
   * One mesh per piece is the draw-call budget, so two materials on one piece
   * can only be carried by the vertex colors. These three tests are the chain
   * that makes that true end to end: the recipe names a stone, the stone is
   * NOT a shade of the cabinet, and the stone survives the merge into the
   * geometry the renderer actually draws.
   */

  /** Every vertex color in a piece, deduplicated, as a "r,g,b" key. */
  function tonesIn(kind: string): Set<string> {
    const item = itemOf(kind);
    const geo = pieceGeometry(kind, item.size, item.heightFt, item.color)!;
    const c = geo.getAttribute("color");
    const out = new Set<string>();
    for (let i = 0; i < c.count; i++) {
      out.add([c.getX(i), c.getY(i), c.getZ(i)].map((n) => n.toFixed(4)).join(","));
    }
    geo.dispose();
    return out;
  }

  const key = (c: THREE.Color): string => [c.r, c.g, c.b].map((n) => n.toFixed(4)).join(",");

  it("puts the quartzite on the worktop and nowhere else", () => {
    for (const kind of ["cabinet-base", "island", "peninsula"]) {
      const stone = partsFor(kind, sizeOf(kind), heightOf(kind)).filter(
        (p) => p.color === QUARTZITE,
      );
      expect(stone, `${kind} has no stone worktop`).toHaveLength(1);
      const slab = stone[0]!;
      // The slab is the top of the piece, not a shelf buried inside it.
      const top = slab.at[1] + slab.size[1] / 2;
      expect(top, `${kind}'s worktop is not its top surface`).toBeGreaterThan(0.99);
    }
    // A wall or tall cabinet has no worktop, so nothing should be stone.
    for (const kind of ["cabinet-wall", "cabinet-tall"]) {
      const stone = partsFor(kind, sizeOf(kind), heightOf(kind)).filter((p) => p.color);
      expect(stone, `${kind} should be all cabinet`).toHaveLength(0);
    }
  });

  it("carries the stone through to the geometry, unshaded by the cabinet color", () => {
    /*
     * The one that would catch `build.ts` ignoring `Part.color`. Without it the
     * slab comes out as a pale OAK — which still looks like a light worktop at
     * a glance, so only an exact color comparison finds it.
     */
    const tones = tonesIn("cabinet-base");
    expect(tones.has(key(new THREE.Color(QUARTZITE))), "no quartzite in the mesh").toBe(true);

    // And the cabinet is still wood: more than one tone, none of them the
    // stone masquerading as the whole piece.
    expect(tones.size, "cabinet-base is monochrome").toBeGreaterThan(2);
    const oak = new THREE.Color(itemOf("cabinet-base").color);
    expect(tones.has(key(oak)) || tones.size > 3, "no cabinet tone at all").toBe(true);
  });

  it("hangs wall cabinets clear of the counter under them", () => {
    /*
     * The whole point of a wall cabinet is the clear wall beneath it. A run
     * whose geometry started at the floor would look plausible in the 3D view
     * from across the room and be wrong about the only thing it is for.
     */
    const item = itemOf("cabinet-wall");
    const geo = pieceGeometry(item.kind, item.size, item.heightFt, item.color)!;
    geo.computeBoundingBox();
    const b = geo.boundingBox!;
    // Above a 36 in counter plus a backsplash, and below standing reach.
    expect(b.min.y, "wall cabinets sit too low").toBeGreaterThan(36 / 12);
    expect(b.min.y, "wall cabinets sit out of reach").toBeLessThan(60 / 12);
    expect(b.max.y).toBeCloseTo(item.heightFt, 5);
    geo.dispose();
  });
});

describe("cabinetry is sized in real inches, not in fractions", () => {
  /*
   * Everything else here is proportional on purpose — a resized sofa stays a
   * sofa. Cabinetry is the exception, and these are the dimensions that make
   * it one: they are set by the human body and the counter, not by the piece.
   */
  const WALL = sizeOf("cabinet-wall");

  it("grows a wall run upward, keeping its underside at 54 in", () => {
    /*
     * The point of an 11 ft kitchen: the run reaches the ceiling and the
     * clearance over the counter does not move. A proportional recipe would
     * lift the underside to 7 ft at an 11 ft height and put the worktop in a
     * cupboard, which is exactly what this catches.
     */
    for (const heightFt of [7, 9, 11]) {
      const geo = pieceGeometry("cabinet-wall", WALL, heightFt, "#d9c8a6")!;
      geo.computeBoundingBox();
      const b = geo.boundingBox!;
      expect(b.min.y, `underside moved at ${heightFt} ft`).toBeCloseTo(54 / 12, 6);
      expect(b.max.y, `top is not the declared height at ${heightFt} ft`).toBeCloseTo(heightFt, 6);
      geo.dispose();
    }
  });

  it("keeps a toe kick 4 in tall whatever the run's height", () => {
    const cases: [string, number][] = [
      ["cabinet-base", 3],
      ["cabinet-base", 3.5],
      ["cabinet-tall", 7.5],
      ["cabinet-tall", 11],
    ];
    for (const [kind, heightFt] of cases) {
      const kick = partsFor(kind, [8, 2], heightFt)[0]!;
      expect(kick.size[1] * heightFt * 12, `${kind} at ${heightFt} ft`).toBeCloseTo(4, 6);
    }
  });

  it("banks a run over the head line instead of hanging one enormous door", () => {
    // A 30 in cabinet is one bank; a 78 in run to an 11 ft ceiling is two.
    for (const kind of ["cabinet-wall", "cabinet-tall"]) {
      const short = partsFor(kind, sizeOf(kind), heightOf(kind)).length;
      const tall = partsFor(kind, sizeOf(kind), 11).length;
      expect(tall, `${kind} did not gain a bank at 11 ft`).toBeGreaterThan(short);
    }
  });

  it("still fits the unit box at an 11 ft ceiling", () => {
    // The footprint invariant has to survive the heights this feature is for.
    const strays: string[] = [];
    for (const kind of ["cabinet-base", "cabinet-wall", "cabinet-tall"]) {
      for (const [i, p] of partsFor(kind, sizeOf(kind), 11).entries()) {
        if (p.at[1] - p.size[1] / 2 < -1e-9) strays.push(`${kind} part ${i} below the floor`);
        if (p.at[1] + p.size[1] / 2 > 1 + 1e-9) strays.push(`${kind} part ${i} above its height`);
      }
    }
    expect(strays, strays.join("  |  ")).toEqual([]);
  });
});
