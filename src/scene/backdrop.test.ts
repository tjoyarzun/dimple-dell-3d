/**
 * The parts of the backdrop that can be wrong invisibly.
 *
 * Nothing here renders — there is no canvas in node — so what is tested is the
 * shape functions, and specifically the two things whose failure would not look
 * like a bug in the code: a crease down the seam where the panorama wraps, and
 * the mountains being in the wrong compass direction.
 */
import { describe, it, expect } from "vitest";
import * as THREE from "three";
import { noise, fbm, massifEnvelope } from "./backdrop";

describe("noise wraps", () => {
  it("meets itself at the seam", () => {
    /*
     * The seam is due WEST, since u = 0.5 is east. A discontinuity there would
     * draw a vertical crease from the horizon to the zenith through every ridge
     * — which reads as a rendering artifact, not as a drawing mistake.
     */
    const n = noise(13, 61);
    expect(n(0)).toBeCloseTo(n(1), 10);
    // ...and approaches it continuously from both sides, not just at the point.
    expect(n(0.999)).toBeCloseTo(n(0), 2);
    expect(n(0.001)).toBeCloseTo(n(0), 2);
  });

  it("stays inside 0..1", () => {
    const n = noise(23, 71);
    for (let i = 0; i < 500; i++) {
      const v = n(i / 500);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
  });

  it("is deterministic, so the backdrop is the same every reload", () => {
    const a = noise(17, 97);
    const b = noise(17, 97);
    for (let i = 0; i < 50; i++) expect(a(i / 50)).toBe(b(i / 50));
  });

  it("has no kinks a linear interpolation would leave", () => {
    // Cosine interpolation: the slope goes to zero at each control point. A
    // mountain built from linear segments reads as a sawtooth.
    const n = noise(8, 11);
    const at = 1 / 8; // exactly a control point
    const before = (n(at) - n(at - 0.001)) / 0.001;
    const after = (n(at + 0.001) - n(at)) / 0.001;
    expect(Math.abs(before)).toBeLessThan(0.5);
    expect(Math.abs(after)).toBeLessThan(0.5);
  });
});

describe("fbm", () => {
  it("wraps, like the octaves it is made of", () => {
    const f = fbm([
      { steps: 7, weight: 1, seed: 61 },
      { steps: 41, weight: 0.34, seed: 71 },
    ]);
    expect(f(0)).toBeCloseTo(f(1), 10);
  });

  it("adds detail without leaving the range", () => {
    const f = fbm([
      { steps: 7, weight: 1, seed: 61 },
      { steps: 17, weight: 0.6, seed: 67 },
      { steps: 190, weight: 0.07, seed: 79 },
    ]);
    const vals = Array.from({ length: 800 }, (_, i) => f(i / 800));
    expect(Math.min(...vals)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...vals)).toBeLessThanOrEqual(1);
    // Detail, not a straight line: the high octaves have to actually show.
    const steps = vals.slice(1).map((v, i) => Math.abs(v - vals[i]!));
    expect(Math.max(...steps)).toBeGreaterThan(0.002);
  });
});

describe("massifEnvelope", () => {
  it("puts the range due EAST, where it is", () => {
    /*
     * Three samples an equirectangular background with
     * u = atan2(z, x) / 2π + 0.5, so u = 0.5 is +X — and +X is east in this
     * model's world space, because planToWorldXZ maps plan north to -Z. The
     * Wasatch front is east of Dimple Dell.
     */
    expect(massifEnvelope(0.5)).toBeCloseTo(1, 6);
    // Due west, across the valley, there is nothing. (Not exactly zero:
    // cos(pi/2) leaves 1.2e-9 behind, which is 8 microns of mountain.)
    expect(massifEnvelope(0)).toBeCloseTo(0, 6);
    expect(massifEnvelope(1)).toBeCloseTo(0, 6);
  });

  it("shoulders away north and falls off steeply south", () => {
    // From this lot the range rises abruptly to the east-southeast and its
    // ridges run away north, which is what the photograph shows. A symmetric
    // range would read as scenery rather than as this place.
    const north = massifEnvelope(0.5 + 0.2);
    const south = massifEnvelope(0.5 - 0.2);
    expect(north).toBeGreaterThan(0.4);
    expect(south).toBeCloseTo(0, 6);
  });

  it("has a plateau rather than a peak", () => {
    // Raised to 1.6 this was a bell, and the render was a smooth dome. Near
    // the middle the envelope should barely change.
    expect(massifEnvelope(0.5) - massifEnvelope(0.53)).toBeLessThan(0.05);
  });

  it("is continuous across the seam", () => {
    expect(massifEnvelope(0.001)).toBeCloseTo(massifEnvelope(0.999), 6);
  });
});

/**
 * That the drawing RUNS.
 *
 * There is no canvas in node, so this stubs one — and the stub is worth having
 * for a reason beyond coverage. If `paint` throws in a browser, the effect that
 * sets the background dies silently and the app simply has no backdrop, which
 * looks exactly like a stale page. Ruling that out here means the next time
 * nothing appears, the answer is known to be elsewhere.
 *
 * The stub validates every colour string it is handed, because a malformed one
 * is the likeliest way this would fail: canvas ignores a bad `fillStyle` and
 * carries on painting in the previous colour, but `addColorStop` THROWS.
 */
type Op = { fn: string; args: unknown[] };

function stubCanvas(): { ops: Op[]; restore: () => void } {
  const ops: Op[] = [];
  const colour = /^(#[0-9a-f]{3,8}|rgba?\([\d.,\s]+\))$/i;
  const check = (v: unknown, where: string): void => {
    if (typeof v === "string" && !colour.test(v)) {
      throw new Error(`${where}: not a colour: ${JSON.stringify(v)}`);
    }
  };

  const gradient = {
    addColorStop: (offset: number, c: string) => {
      if (offset < 0 || offset > 1) throw new Error(`addColorStop offset ${offset}`);
      check(c, "addColorStop");
      ops.push({ fn: "addColorStop", args: [offset, c] });
    },
  };

  const ctx = {
    // Recorded so the test can assert the drawing actually happened.
    createLinearGradient: (...a: unknown[]) => (ops.push({ fn: "linear", args: a }), gradient),
    createRadialGradient: (...a: number[]) => {
      if (!(a[5]! > 0)) throw new Error(`radial gradient radius ${a[5]}`);
      ops.push({ fn: "radial", args: a });
      return gradient;
    },
    fillRect: (...a: unknown[]) => ops.push({ fn: "fillRect", args: a }),
    beginPath: () => ops.push({ fn: "beginPath", args: [] }),
    moveTo: (...a: unknown[]) => ops.push({ fn: "moveTo", args: a }),
    lineTo: (...a: unknown[]) => ops.push({ fn: "lineTo", args: a }),
    closePath: () => ops.push({ fn: "closePath", args: [] }),
    arc: (...a: unknown[]) => ops.push({ fn: "arc", args: a }),
    fill: () => ops.push({ fn: "fill", args: [] }),
    stroke: () => ops.push({ fn: "stroke", args: [] }),
    // Clipping, used to keep the massif's sunlit wash on the massif. Recorded
    // in pairs so the balance assertion below can catch a missing restore.
    save: () => ops.push({ fn: "save", args: [] }),
    restore: () => ops.push({ fn: "restore", args: [] }),
    clip: () => ops.push({ fn: "clip", args: [] }),
    set fillStyle(v: unknown) {
      check(v, "fillStyle");
    },
    set strokeStyle(v: unknown) {
      check(v, "strokeStyle");
    },
    set lineWidth(v: number) {
      if (!(v > 0)) throw new Error(`lineWidth ${v}`);
    },
    set globalAlpha(v: number) {
      if (v < 0 || v > 1) throw new Error(`globalAlpha ${v}`);
    },
  };

  const doc = {
    createElement: () => ({ width: 0, height: 0, getContext: () => ctx }),
  };
  const g = globalThis as { document?: unknown };
  const had = "document" in g;
  const previous = g.document;
  g.document = doc;
  return {
    ops,
    restore: () => {
      if (had) g.document = previous;
      else delete g.document;
    },
  };
}

describe("makeBackdrop", () => {
  it("paints without throwing, and hands back an equirectangular texture", async () => {
    const { ops, restore } = stubCanvas();
    try {
      const { makeBackdrop } = await import("./backdrop");
      const tex = makeBackdrop();
      expect(tex, "no texture came back").not.toBeNull();
      // Used as a plain `map` on the sky dome, so the default UV mapping is
      // right; `mapping` is only read for environment maps.
      expect(tex!.mapping).toBe(THREE.UVMapping);
      expect(tex!.colorSpace).toBe(THREE.SRGBColorSpace);
      // Wrapped in u, because the seam due west is where u passes 1 back to 0.
      expect(tex!.wrapS).toBe(THREE.RepeatWrapping);
    } finally {
      restore();
    }

    // It really drew: sky and ground washes, ridges, and the vegetation bands.
    expect(ops.filter((o) => o.fn === "linear").length).toBeGreaterThan(2);
    expect(ops.filter((o) => o.fn === "radial").length).toBeGreaterThan(30);
    expect(ops.filter((o) => o.fn === "stroke").length).toBeGreaterThan(4);
    // Each band walks the whole panorama, so there are a great many lineTos.
    expect(ops.filter((o) => o.fn === "lineTo").length).toBeGreaterThan(2000);

    /*
     * Every clip is opened and closed.
     *
     * An unbalanced save/restore is the one way `clipBelow` can go badly
     * wrong: the clip region would outlive the massif and silently swallow
     * every band painted after it — the scrub, the oak, the gully, the ground
     * — leaving a panorama that is mostly bare sky. Depth never goes negative
     * and returns to zero.
     */
    let depth = 0;
    let clipped = 0;
    for (const op of ops) {
      if (op.fn === "save") depth++;
      if (op.fn === "restore") depth--;
      if (op.fn === "clip") {
        clipped++;
        expect(depth, "clip applied outside a save/restore pair").toBeGreaterThan(0);
      }
      expect(depth, "restore without a matching save").toBeGreaterThanOrEqual(0);
    }
    expect(depth, "a save was never restored").toBe(0);
    expect(clipped, "the massif's sunlit wash is no longer clipped to it").toBeGreaterThan(0);
  });

  it("returns null rather than throwing where there is no canvas", async () => {
    const { makeBackdrop } = await import("./backdrop");
    expect(makeBackdrop()).toBeNull();
  });
});

/**
 * That the panorama lands on the dome facing the right way.
 *
 * This is the test the two `scene.background` attempts could not have: a render
 * target's correctness lives in the GPU, but a sphere's UVs are just numbers.
 * "Are the mountains east?" is now answerable here rather than only on screen.
 */
describe("the sky dome's UVs match the panorama's convention", () => {
  const sphere = new THREE.SphereGeometry(1, 64, 32);
  const pos = sphere.attributes.position!;
  const uv = sphere.attributes.uv!;

  /** u at the equator vertex pointing most nearly along `dir`. */
  const uToward = (dir: [number, number, number]): number => {
    let best = -1;
    let bestDot = -Infinity;
    for (let i = 0; i < pos.count; i++) {
      if (Math.abs(pos.getY(i)) > 0.02) continue; // equator only
      const dot = pos.getX(i) * dir[0] + pos.getZ(i) * dir[2];
      if (dot > bestDot) {
        bestDot = dot;
        best = i;
      }
    }
    return uv.getX(best);
  };

  it("puts u = 0.5 due east, where the massif is painted", () => {
    /*
     * East is +X in this model's world space, because planToWorldXZ maps plan
     * north to -Z. `massifEnvelope` peaks at u = 0.5. If these two conventions
     * ever disagree the Wasatch quietly moves to another compass point, which
     * is not the sort of thing anyone notices from a render.
     */
    expect(uToward([1, 0, 0])).toBeCloseTo(0.5, 3);
    expect(massifEnvelope(uToward([1, 0, 0]))).toBeCloseTo(1, 6);
  });

  it("puts north at u = 0.75 and the seam due west", () => {
    expect(uToward([0, 0, -1])).toBeCloseTo(0.75, 3);
    expect(uToward([0, 0, 1])).toBeCloseTo(0.25, 3);
    // West is where the wash's warm glow is painted, at both edges of the image.
    expect(uToward([-1, 0, 0])).toBeCloseTo(0, 3);
  });

  it("puts v = 1 at the top, where the sky is drawn", () => {
    let top = -1;
    let highest = -Infinity;
    for (let i = 0; i < pos.count; i++) {
      if (pos.getY(i) > highest) {
        highest = pos.getY(i);
        top = i;
      }
    }
    // With the default flipY, image row 0 — the sky — uploads to v = 1.
    expect(uv.getY(top)).toBeCloseTo(1, 3);
  });
});
