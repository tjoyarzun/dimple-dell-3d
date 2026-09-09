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
import { partsFor, PLAIN_BOX, SHAPED_KINDS } from "./shapes";
import { pieceGeometry } from "./build";
import { CATALOGUE } from "./catalogue";

describe("furniture shapes stay inside their footprint", () => {
  it("keeps every part of every catalogue kind within the unit box", () => {
    const strays: string[] = [];
    for (const item of CATALOGUE) {
      for (const [i, part] of partsFor(item.kind).entries()) {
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
    expect(partsFor("rug-5x8")).toEqual(PLAIN_BOX);
    expect(partsFor("not-a-real-kind")).toEqual(PLAIN_BOX);
  });

  it("keeps the part count modest, since every piece is one mesh", () => {
    // A draw call per piece is the budget; triangles are not free either. The
    // most elaborate thing here is a car at fourteen parts.
    for (const item of CATALOGUE) {
      expect(partsFor(item.kind).length, `${item.kind} has too many parts`).toBeLessThanOrEqual(20);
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
      const parts = partsFor(kind);
      const backmost = parts.reduce((a, b) =>
        a.at[2] - a.size[2] / 2 <= b.at[2] - b.size[2] / 2 ? a : b,
      );
      expect(backmost.at[2], `${kind}'s back is not at -z`).toBeLessThan(0);
    }
  });

  it("puts a screen and a drawer front at +z, where you stand", () => {
    for (const kind of ["tv-65", "dresser", "fridge"]) {
      const parts = partsFor(kind);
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
