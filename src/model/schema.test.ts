import { describe, it, expect } from "vitest";
import { loadModel, parseModel, ModelError } from "./loadModel";
import { DOORS, WINDOWS, ROOMS, parseFeetInches } from "../../tools/data/a501-schedules";
import { AS_BUILT } from "../../tools/data/as-built";
import { roofUndersideAt } from "../geometry/roofHeight";
import { wallTop } from "../geometry/buildWalls";

describe("house.model.json", () => {
  it("parses against the schema", () => {
    expect(() => loadModel()).not.toThrow();
  });

  /**
   * The real cross-source check: opening types are derived from the DWG blocks,
   * the schedule was transcribed by hand from the PDF, and the two are
   * independent. Every size placed in the drawing should appear in the schedule.
   */
  it("every opening size placed in the DWG appears in the A501 schedule", () => {
    const model = loadModel();
    const inches = (ft: number): number => Math.round(ft * 12);
    const scheduled = new Set<string>();
    for (const d of DOORS) {
      scheduled.add(`D-${inches(parseFeetInches(d.width))}x${inches(parseFeetInches(d.height))}`);
    }
    for (const w of WINDOWS) {
      scheduled.add(`W-${inches(parseFeetInches(w.width))}x${inches(parseFeetInches(w.height))}`);
    }

    // W-18x34 (1'-6" x 2'-10") is placed in the DWG but has no A501 row. Real
    // discrepancy between the two documents, not a parsing failure; recorded
    // here so it cannot regress silently into a blanket allowance.
    const KNOWN_UNSCHEDULED = new Set(["W-18x34"]);

    const unmatched = Object.keys(model.openings).filter(
      (id) => !scheduled.has(id) && !KNOWN_UNSCHEDULED.has(id),
    );
    expect(unmatched, `opening sizes absent from A501: ${unmatched.join(", ")}`).toEqual([]);
  });

  it("records an A501 mark only where the size identifies ONE row", () => {
    /*
     * This used to demand a mark on every opening, and got one — by taking the
     * FIRST matching row, which made a guess look like a fact. 29 of 63
     * placements carried a mark picked that way, and `D-32x84` matches
     * thirteen A501 rows: one exterior full-lite door and twelve interior
     * ones. So the east entrance reported itself as "D101B", which is merely
     * the first of the thirteen.
     *
     * The drawing cannot settle it either — the DWG has no ATTRIB entities, so
     * the door blocks carry no mark. A null says "the schedule cannot name this
     * from its size"; a first match says something false.
     *
     * The rule is now the same one `glazedDoor` uses, and this asserts it in
     * both directions: unambiguous sizes must carry their mark, ambiguous ones
     * must carry none.
     */
    const model = loadModel();
    const inches = (text: string): number => Math.round(parseFeetInches(text) * 12);
    const wrong: string[] = [];

    for (const [id, o] of Object.entries(model.openings)) {
      const rows = (o.kind === "door" ? DOORS : WINDOWS).filter(
        (r) =>
          inches(r.width) === Math.round(o.width * 12) &&
          inches(r.height) === Math.round(o.height * 12),
      );
      if (rows.length === 1 && o.a501Mark !== rows[0]!.mark) {
        wrong.push(`${id}: one row (${rows[0]!.mark}) but mark is ${o.a501Mark}`);
      }
      if (rows.length !== 1 && o.a501Mark !== null) {
        wrong.push(`${id}: ${rows.length} rows match but it claims ${o.a501Mark}`);
      }
    }
    expect(wrong, wrong.join("  |  ")).toEqual([]);

    // And the shape of the answer, so a silent collapse to all-null is caught.
    const marked = Object.values(model.openings).filter((o) => o.a501Mark !== null);
    expect(marked).toHaveLength(24);
  });

  it("places openings on walls, and the count only goes up", () => {
    /*
     * A ratchet, not a floor. A501 carries 42 door rows and 24 window marks
     * summing to 41 window units — 83 openings in the building. The model holds
     * 63, and the shortfall is understood rather than unknown:
     *
     *   - 5 are the frameless shower screens (A501 marks D106B, D114B, D117B,
     *     D208B, D213B). They are fixtures, not openings in a partition, and
     *     `wallsForOrphanDoors` rejects them by measurement: their glass is
     *     drawn as faces half an inch apart, which is not a wall.
     *   - 14 window units and 1 door have no block in the DWG at all, because
     *     they sit above or below the plan's cut plane. They come from the
     *     elevations, the way marks B, L and N already did.
     *   - mark ZA stays out deliberately; see the test below for why.
     *
     * Nine were recovered by measuring the wall each orphan door belonged to.
     * The number rising is progress; the number falling means a regression.
     *
     * Except where the house itself lost them: the Rev C main stair took out
     * D101B and the 18x34 window in the stair's west wall, and storage 215's
     * door (tools/data/as-built.ts). 65 placed before it, 62 after.
     */
    const model = loadModel();
    const placed = model.walls.reduce((n, w) => n + w.openings.length, 0);
    expect(placed).toBeGreaterThanOrEqual(62);
  });

  it("carries every room from the finish schedule the contractor kept", () => {
    // 40 on A501; Rev C took out STOR. 215 (tools/data/as-built.ts).
    const model = loadModel();
    const removed = new Set(AS_BUILT.flatMap((c) => c.removeRooms ?? []));
    const kept = ROOMS.filter((r) => !removed.has(r.num)).map((r) => r.num);
    expect(kept).toHaveLength(39);
    expect(model.rooms.map((r) => r.num)).toEqual(kept);
  });

  it("states the conditioned areas printed on the sheets", () => {
    const model = loadModel();
    const byId = Object.fromEntries(model.levels.map((l) => [l.id, l]));
    expect(byId.L1!.conditionedSF).toBe(1755); // A101
    expect(byId.L2!.conditionedSF).toBe(1245); // A102
  });

  it("keeps the architect's datum: second level at 0, floor-to-floor 11 ft", () => {
    const model = loadModel();
    const byId = Object.fromEntries(model.levels.map((l) => [l.id, l]));
    expect(byId.L2!.elevation).toBe(0); // A301 datum
    expect(byId.L1!.elevation).toBe(-11); // A301
    expect(byId.L2!.elevation - byId.L1!.elevation).toBe(11);
  });

  it("gives every wall a real length", () => {
    for (const w of loadModel().walls) {
      const len = Math.hypot(w.end[0] - w.start[0], w.end[1] - w.start[1]);
      expect(len, `wall ${w.id}`).toBeGreaterThan(0);
    }
  });
});

describe("model validation fails loudly", () => {
  const minimal = {
    units: "feet",
    project: { name: "t", address: "t" },
    levels: [{ id: "L1", name: "One", elevation: 0, defaultCeilingHeight: 9, conditionedSF: 100 }],
    frames: [{ id: "main", origin: [0, 0], rotationDeg: 0 }],
    openings: { D1: { kind: "door", width: 3, height: 7, sill: 0, type: "x", exterior: false } },
    walls: [
      {
        id: "W1",
        level: "L1",
        frame: "main",
        start: [0, 0],
        end: [10, 0],
        thickness: 0.5,
        kind: "interior-2x4",
        openings: [{ ref: "D1", offset: 1 }],
      },
    ],
    rooms: [],
  };

  it("accepts a well-formed model", () => {
    expect(() => parseModel(minimal)).not.toThrow();
  });

  it("rejects an unknown opening mark", () => {
    const bad = structuredClone(minimal);
    bad.walls[0]!.openings[0]!.ref = "NOPE";
    expect(() => parseModel(bad)).toThrow(ModelError);
    expect(() => parseModel(bad)).toThrow(/unknown opening mark/);
  });

  it("rejects an unknown level reference", () => {
    const bad = structuredClone(minimal);
    bad.walls[0]!.level = "L9";
    expect(() => parseModel(bad)).toThrow(/unknown level/);
  });

  it("rejects an unknown frame reference", () => {
    const bad = structuredClone(minimal);
    bad.walls[0]!.frame = "elsewhere";
    expect(() => parseModel(bad)).toThrow(/unknown frame/);
  });

  // The check most likely to catch a real transcription slip from A501.
  it("rejects an opening that overruns its wall", () => {
    const bad = structuredClone(minimal);
    bad.walls[0]!.openings[0]!.offset = 9; // 9 + 3 ft door > 10 ft wall
    expect(() => parseModel(bad)).toThrow(/overruns wall/);
  });

  it("accepts an opening that exactly fills its wall", () => {
    const ok = structuredClone(minimal);
    ok.walls[0]!.openings[0]!.offset = 7; // 7 + 3 = 10 ft exactly
    expect(() => parseModel(ok)).not.toThrow();
  });
});

describe("room regions", () => {
  it("references only regions that exist", () => {
    const model = loadModel();
    for (const r of model.rooms) {
      if (r.regionIndex === null) continue;
      expect(model.roomRegions[r.regionIndex], `room ${r.num}`).toBeDefined();
    }
  });

  it("finds an area for a useful share of rooms", () => {
    const model = loadModel();
    const filled = model.rooms.filter((r) => r.regionIndex !== null).length;
    expect(filled).toBeGreaterThan(15);
  });

  it("keeps every region a sane size for a room", () => {
    const model = loadModel();
    for (const [i, rects] of model.roomRegions.entries()) {
      const area = rects.reduce((s, [, , w, h]) => s + w * h, 0);
      // Under 12 SF is a leak into a wall cavity; over 900 SF means the fill
      // escaped through a doorway and swallowed the floor.
      expect(area, `region ${i}`).toBeGreaterThan(12);
      expect(area, `region ${i}`).toBeLessThan(900);
    }
  });
});

/**
 * Heights, from the reflected ceiling plans and the opening schedule.
 *
 * These guard a bug that shipped: every L2 wall stood at 9 ft while A402 tags
 * 11'-0", and window mark J (2'-6" x 10'-0" on a 3'-0" sill, head at 13'-0")
 * was drawn poking out through the roof.
 */
describe("ceiling and wall heights", () => {
  it("every opening fits inside the wall it is cut into", () => {
    const model = loadModel();
    const offenders: string[] = [];
    for (const wall of model.walls) {
      const level = model.levels.find((l) => l.id === wall.level);
      let height = wall.height ?? level?.defaultCeilingHeight;
      /*
       * A raked wall reaches the roof soffit, not the ceiling. The tower's vent
       * (mark ZA, sill 18'-9") sits 8 ft above the 11 ft ceiling and is only
       * contained because its wall runs up to a 22.2 ft soffit.
       */
      if (height != null && wall.risesToRoof) {
        const frame = model.frames.find((f) => f.id === wall.frame);
        if (frame) {
          const t = (frame.rotationDeg * Math.PI) / 180;
          const toPage = (q: readonly [number, number]): [number, number] => [
            q[0] * Math.cos(t) - q[1] * Math.sin(t) + frame.origin[0],
            q[0] * Math.sin(t) + q[1] * Math.cos(t) + frame.origin[1],
          ];
          const a = toPage(wall.start);
          const b = toPage(wall.end);
          for (let i = 0; i <= 24; i++) {
            const f = i / 24;
            const soffit = roofUndersideAt(model, wall.level, [
              a[0] + (b[0] - a[0]) * f,
              a[1] + (b[1] - a[1]) * f,
            ]);
            if (soffit !== null) height = Math.max(height, soffit);
          }
        }
      }
      if (height == null) continue;
      for (const o of wall.openings) {
        const spec = model.openings[o.ref];
        if (!spec || spec.sill === null) continue;
        const head = spec.sill + spec.height;
        if (head > height + 1e-9) {
          offenders.push(`${wall.id}/${o.ref}: head ${head.toFixed(2)} > wall ${height}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it("takes L2's ceiling from A402 rather than assuming L1's", () => {
    const model = loadModel();
    const l2 = model.levels.find((l) => l.id === "L2");
    // Six 11'-0" callouts on A402 agree; nothing on the sheet dissents.
    expect(l2?.defaultCeilingHeight).toBe(11);
  });

  it("carries the per-room ceiling heights the RCP states", () => {
    const model = loadModel();
    const tagged = model.rooms.filter((r) => r.ceilingHeight !== null);
    expect(tagged.length).toBeGreaterThan(0);
    // A402's only sub-11 ft tag is the storage bay at 9'-0".
    for (const r of tagged) expect([9, 11]).toContain(r.ceilingHeight);
  });

  it("steps the roof wherever a wall had to grow past the flat ceiling", () => {
    const model = loadModel();
    const tall = model.walls.filter((w) => w.height !== null);
    if (tall.length === 0) return;
    const tops = new Set(model.roof.map((r) => r.topFt));
    expect(tops.size).toBeGreaterThan(1);
    // The raised plane clears the tallest wall that forced it.
    expect(Math.max(...tops)).toBeGreaterThanOrEqual(Math.max(...tall.map((w) => w.height!)));
  });
});

/**
 * Three defects the renderer showed and the model can now assert against.
 */
describe("wall joints and site walls", () => {
  /** Plan coordinates for a wall's endpoints. */
  function planEnds(model: ReturnType<typeof loadModel>, wall: (typeof model.walls)[number]) {
    const f = model.frames.find((x) => x.id === wall.frame)!;
    const t = (f.rotationDeg * Math.PI) / 180;
    const c = Math.cos(t);
    const s = Math.sin(t);
    const to = (p: readonly [number, number]): [number, number] => [
      p[0] * c - p[1] * s + f.origin[0],
      p[0] * s + p[1] * c + f.origin[1],
    ];
    return [to(wall.start), to(wall.end)] as const;
  }

  const distToSeg = (p: number[], a: number[], b: number[]): number => {
    const dx = b[0]! - a[0]!;
    const dy = b[1]! - a[1]!;
    const l2 = dx * dx + dy * dy;
    const t =
      l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0]! - a[0]!) * dx + (p[1]! - a[1]!) * dy) / l2));
    return Math.hypot(p[0]! - (a[0]! + t * dx), p[1]! - (a[1]! + t * dy));
  };

  it("joins the great majority of wall endpoints", () => {
    // Before closeGaps this was 174 touching against 52 gaps. Free ends are not
    // all defects — the 20 site retaining walls genuinely stand alone — so this
    // asserts a ratio rather than zero.
    const model = loadModel();
    let touching = 0;
    let free = 0;
    for (const wall of model.walls) {
      const ends = planEnds(model, wall);
      for (const end of ends) {
        const meets = model.walls.some((o) => {
          if (o.id === wall.id || o.level !== wall.level) return false;
          const [a, b] = planEnds(model, o);
          return distToSeg(end, a, b) < 0.35;
        });
        if (meets) touching++;
        else free++;
      }
    }
    expect(touching / (touching + free)).toBeGreaterThan(0.75);
  });

  it("keeps the site retaining walls at the height A002 states", () => {
    // A002: "36" MIN. HEIGHT CONCRETE RETAINING WALL". Drawn on A101/A102 like
    // any other wall, so without an explicit height they stood a full storey.
    const model = loadModel();
    const short = model.walls.filter((w) => w.height === 3);
    /*
     * None flat any more. The east site stairs' walls are 3 ft above the stair
     * beside them, a raked top (see the stairwell test below), and the last
     * flat runs — the garage apron's four — came out as built
     * (tools/data/as-built.ts). A002's 3 ft survives as the stairwell guard.
     */
    expect(short.map((w) => w.id)).toEqual([]);
    for (const w of model.walls.filter((x) => x.stairwell)) expect(w.kind).toBe("foundation");
  });

  it("takes the ADU stairwell's walls down to the floor the stair reaches", () => {
    /*
     * Tommy: "the ADU stairwell still has retaining wall artifacts floating on
     * L2 when it should be part of the stairwell down to L1."
     *
     * A101 and A102 both draw the same site concrete, so every run became two
     * 3 ft stubs — one at -11..-8 and one at 0..+3, with 8 ft of nothing
     * between. A102 also splits runs differently from A101, which is why
     * matching them end to end caught only some of them.
     *
     * Height comes from the stair, not from a preference. A stair that spans
     * the levels AND runs under the roof is inside the envelope, so the ground
     * beside it has been cut to the lower floor and something must hold it. A
     * stair entirely outside the roof is a path down a slope, where the grade
     * follows it — and Tommy confirmed 3 ft above that grade for the east
     * stair. Kept on L2 as flat 3 ft stubs, those walls stood on nothing above
     * a stair that tops out 4.29 ft below L2, so they now stand on L1 too and
     * rake 3 ft above S2, S5 and the D101A landing between them.
     */
    const model = loadModel();
    const lower = model.levels.reduce((a, b) => (a.elevation <= b.elevation ? a : b));
    const upper = model.levels.reduce((a, b) => (a.elevation >= b.elevation ? a : b));
    const storey = upper.elevation - lower.elevation;

    // The stairwell's walls: based on the lower floor, topping out 3 ft above
    // the upper grade — the storey the stair descends, plus A002's minimum.
    const wellWalls = model.walls.filter(
      (w) => w.level === lower.id && w.height !== null && Math.abs(w.height - (storey + 3)) < 0.01,
    );
    expect(wellWalls.length, "the ADU stairwell is walled").toBeGreaterThanOrEqual(4);

    // Each one runs alongside the stair it retains: a level-spanning one, or
    // the east site stairs and the landing between them.
    const retained = model.stairs.filter(
      (st) => st.spansLevels || st.stairId === "S2" || st.stairId === "S5",
    );
    const treadEnds = [
      ...retained.flatMap((st) =>
        st.treads.flatMap((t): [number, number][] => [
          [t[0], t[1]],
          [t[2], t[3]],
        ]),
      ),
      // The landing's edges, every foot.
      ...model.pads.flatMap((p) =>
        p.outline.flatMap((a, i) => {
          const b = p.outline[(i + 1) % p.outline.length]!;
          const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]));
          return Array.from({ length: n + 1 }, (_, k): [number, number] => [
            a[0] + ((b[0] - a[0]) * k) / n,
            a[1] + ((b[1] - a[1]) * k) / n,
          ]);
        }),
      ),
    ];
    for (const w of wellWalls) {
      const f = model.frames.find((q) => q.id === w.frame)!;
      const r = (f.rotationDeg * Math.PI) / 180;
      const tp = (q: readonly [number, number]): [number, number] => [
        q[0] * Math.cos(r) - q[1] * Math.sin(r) + f.origin[0],
        q[0] * Math.sin(r) + q[1] * Math.cos(r) + f.origin[1],
      ];
      const [a, b] = [tp(w.start), tp(w.end)];
      const l2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2 || 1;
      const near = Math.min(
        ...treadEnds.map((q) => {
          const t = Math.max(
            0,
            Math.min(1, ((q[0] - a[0]) * (b[0] - a[0]) + (q[1] - a[1]) * (b[1] - a[1])) / l2),
          );
          return Math.hypot(q[0] - (a[0] + t * (b[0] - a[0])), q[1] - (a[1] + t * (b[1] - a[1])));
        }),
      );
      expect(near, `${w.id} is not beside a stair it retains`).toBeLessThan(2);
    }

    // And the duplicate stubs are gone: no run is now counted on both levels.
    const stubsOn = (id: string): number =>
      model.walls.filter((w) => w.level === id && w.height !== null && w.height <= 3.01).length;
    expect(stubsOn(lower.id) + stubsOn(upper.id)).toBeLessThan(20);
  });

  it("keeps the retaining walls short while the tower stays tall", () => {
    /*
     * These used to be one assertion, back when the roof was two flat planes
     * derived from wall heights and nothing could legitimately exceed 16 ft.
     * The roof now comes from A103's six planes, so the tower reaching A201's
     * T.O. ROOF is correct — but the retaining walls must still be 3 ft.
     */
    const model = loadModel();
    // Short where they stand at all: raked 3 ft above their stair, never a storey.
    for (const w of model.walls.filter((x) => x.stairwell)) {
      expect(wallTop(model, w).profile, w.id).not.toBeNull();
    }

    const tower = model.roof.find((r) => r.tower);
    expect(tower, "expected a tower plane").toBeTruthy();
    // Its peak is A201's stated T.O. ROOF, 23'-8 7/8".
    const peak = Math.max(
      ...tower!.rects.flatMap(([x, y, w, h]) =>
        (
          [
            [x, y],
            [x + w, y],
            [x, y + h],
            [x + w, y + h],
          ] as [number, number][]
        ).map(
          (c) =>
            tower!.topFt +
            (c[0] - tower!.originAt[0]) * tower!.gradient[0] +
            (c[1] - tower!.originAt[1]) * tower!.gradient[1],
        ),
      ),
    );
    expect(peak).toBeCloseTo(23.738, 1);
    // And nothing rises above it.
    for (const r of model.roof) expect(r.topFt).toBeLessThanOrEqual(peak + 0.01);
  });
});

describe("driveway", () => {
  it("reaches the garage door", () => {
    // The only elevation and position the drawings actually fix: whatever the
    // paving does elsewhere, it meets the overhead door. A002 has no spot
    // elevations at all, so this is the anchor the whole thing hangs on.
    const model = loadModel();
    expect(model.driveway.rects.length).toBeGreaterThan(0);

    const door = model.walls
      .flatMap((w) => w.openings.map((o) => ({ w, o, spec: model.openings[o.ref] })))
      // By TYPE, not by width: the living room's 12 ft bi-fold is also over
      // 10 ft wide, and matching on width picked it instead — which moved the
      // driveway anchor to the north side of the house.
      .find((x) => x.spec && x.spec.kind === "door" && /garage|overhead/i.test(x.spec.type));
    expect(door, "expected an overhead garage door").toBeTruthy();

    const f = model.frames.find((x) => x.id === door!.w.frame)!;
    const t = (f.rotationDeg * Math.PI) / 180;
    const toPlan = (p: readonly [number, number]): [number, number] => [
      p[0] * Math.cos(t) - p[1] * Math.sin(t) + f.origin[0],
      p[0] * Math.sin(t) + p[1] * Math.cos(t) + f.origin[1],
    ];
    const a = toPlan(door!.w.start);
    const b = toPlan(door!.w.end);
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const frac = (door!.o.offset + door!.spec!.width / 2) / len;
    const centre: [number, number] = [a[0] + (b[0] - a[0]) * frac, a[1] + (b[1] - a[1]) * frac];

    let nearest = Infinity;
    for (const [x, y, w, h] of model.driveway.rects) {
      const dx = Math.max(x - centre[0], 0, centre[0] - (x + w));
      const dy = Math.max(y - centre[1], 0, centre[1] - (y + h));
      nearest = Math.min(nearest, Math.hypot(dx, dy));
    }
    // Under 1 ft: the paving runs to the wall FACE, and the measurement is
    // taken from the door's centreline, so roughly half a wall thickness
    // remains. It was 2.79 ft while the flood was bounded by the roof outline,
    // which overhangs the wall by about 2 ft.
    expect(nearest, "paving does not reach the garage door").toBeLessThan(1.5);
  });

  it("sits on the level the garage is on", () => {
    const model = loadModel();
    const garage = model.rooms.find((r) => /GARAGE/i.test(r.name));
    expect(garage).toBeTruthy();
    expect(model.driveway.level).toBe(garage!.level);
  });

  it("is a plausible size for a driveway, not a leaked flood", () => {
    // The flood escaping its boundary would swallow the whole front yard.
    const model = loadModel();
    const area = model.driveway.rects.reduce((s, r) => s + r[2] * r[3], 0);
    expect(area).toBeGreaterThan(300);
    expect(area).toBeLessThan(2500);
  });

  it("runs out to the street, not just the apron in front of the door", () => {
    /*
     * The failure this catches is losing an anchor, not leaking.
     *
     * The paving is flooded from two anchors — the sheet's DRIVEWAY label and a
     * point stepped off the garage door — and the drawing scores it into an
     * apron and the drive itself. When the door anchor landed on a score joint
     * the result was 405 SF of apron: a plausible-looking area that passed
     * every size check while the drive to the street had vanished.
     */
    const model = loadModel();
    const rects = model.driveway.rects;
    const xs = rects.flatMap((r) => [r[0], r[0] + r[2]]);
    const ys = rects.flatMap((r) => [r[1], r[1] + r[3]]);
    const span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
    // The apron alone spans about 25 ft; with the drive it is over 60.
    expect(span, "paving reaches only as far as the apron").toBeGreaterThan(45);
  });
});

describe("driveway stays outdoors", () => {
  it("puts no paving on conditioned floor", () => {
    // The 0.25 ft raster leaves crumbs straddling a wall where the fill meets
    // it, and a slab of concrete inside a room is wrong at any size.
    const model = loadModel();
    const slab = model.levels.flatMap((l) => l.slab);
    for (const [x, y, w, h] of model.driveway.rects) {
      const cx = x + w / 2;
      const cy = y + h / 2;
      const inside = slab.some(
        (q) => cx >= q[0] && cx <= q[0] + q[2] && cy >= q[1] && cy <= q[1] + q[3],
      );
      expect(inside, `paving at ${cx.toFixed(1)},${cy.toFixed(1)} is indoors`).toBe(false);
    }
  });
});

describe("driveway is a solid slab", () => {
  it("has no enclosed voids", () => {
    /*
     * The flood stops at every stamped line, so linework INSIDE the paved area
     * — score joints, leader lines, detail linework, all thickened by the
     * morphological close — punched ragged notches and slots across the parking
     * pad. Concrete does not have holes in it.
     *
     * Checked by rasterising the paving and flooding from outside its bounding
     * box: anything unreached is enclosed.
     */
    const model = loadModel();
    const rects = model.driveway.rects;
    expect(rects.length).toBeGreaterThan(0);

    const CELL = 0.25;
    const xs = rects.flatMap((r) => [r[0], r[0] + r[2]]);
    const ys = rects.flatMap((r) => [r[1], r[1] + r[3]]);
    const x0 = Math.min(...xs) - 1;
    const y0 = Math.min(...ys) - 1;
    const w = Math.ceil((Math.max(...xs) + 1 - x0) / CELL);
    const h = Math.ceil((Math.max(...ys) + 1 - y0) / CELL);

    const solid = new Uint8Array(w * h);
    for (const [rx, ry, rw, rh] of rects) {
      for (let y = Math.round((ry - y0) / CELL); y < Math.round((ry + rh - y0) / CELL); y++) {
        for (let x = Math.round((rx - x0) / CELL); x < Math.round((rx + rw - x0) / CELL); x++) {
          if (x >= 0 && y >= 0 && x < w && y < h) solid[y * w + x] = 1;
        }
      }
    }

    const outside = new Uint8Array(w * h);
    const stack: number[] = [];
    const push = (i: number): void => {
      if (solid[i] === 0 && outside[i] === 0) {
        outside[i] = 1;
        stack.push(i);
      }
    };
    for (let x = 0; x < w; x++) {
      push(x);
      push((h - 1) * w + x);
    }
    for (let y = 0; y < h; y++) {
      push(y * w);
      push(y * w + w - 1);
    }
    while (stack.length > 0) {
      const i = stack.pop()!;
      const x = i % w;
      const y = (i / w) | 0;
      if (x > 0) push(i - 1);
      if (x < w - 1) push(i + 1);
      if (y > 0) push(i - w);
      if (y < h - 1) push(i + w);
    }

    let voidCells = 0;
    for (let i = 0; i < solid.length; i++) if (solid[i] === 0 && outside[i] === 0) voidCells++;
    expect(voidCells * CELL * CELL, "square feet of hole in the paving").toBeLessThan(1);
  });
});

/**
 * Invariants for the horizontal surfaces, from `pnpm model:audit`.
 *
 * Each one is a defect that was visible in the render: holes in the floor where
 * the garage was, and shimmering seams where two surfaces at the same elevation
 * overlapped by a few square feet.
 */
describe("surfaces are solid and do not overlap", () => {
  const model = loadModel();
  type Rect = readonly [number, number, number, number];

  /** Square feet of void fully enclosed by a rectangle set. */
  function enclosedVoidSF(rects: readonly Rect[]): number {
    if (rects.length === 0) return 0;
    const C = 0.5;
    const xs = rects.flatMap((r) => [r[0], r[0] + r[2]]);
    const ys = rects.flatMap((r) => [r[1], r[1] + r[3]]);
    const x0 = Math.min(...xs) - 1;
    const y0 = Math.min(...ys) - 1;
    const w = Math.ceil((Math.max(...xs) + 1 - x0) / C);
    const h = Math.ceil((Math.max(...ys) + 1 - y0) / C);
    const solid = new Uint8Array(w * h);
    for (const [rx, ry, rw, rh] of rects) {
      for (let y = Math.round((ry - y0) / C); y < Math.round((ry + rh - y0) / C); y++) {
        for (let x = Math.round((rx - x0) / C); x < Math.round((rx + rw - x0) / C); x++) {
          if (x >= 0 && y >= 0 && x < w && y < h) solid[y * w + x] = 1;
        }
      }
    }
    const out = new Uint8Array(w * h);
    const st: number[] = [];
    const push = (i: number): void => {
      if (solid[i] === 0 && out[i] === 0) {
        out[i] = 1;
        st.push(i);
      }
    };
    for (let x = 0; x < w; x++) {
      push(x);
      push((h - 1) * w + x);
    }
    for (let y = 0; y < h; y++) {
      push(y * w);
      push(y * w + w - 1);
    }
    while (st.length > 0) {
      const i = st.pop()!;
      const x = i % w;
      const y = (i / w) | 0;
      if (x > 0) push(i - 1);
      if (x < w - 1) push(i + 1);
      if (y > 0) push(i - w);
      if (y < h - 1) push(i + w);
    }
    let n = 0;
    for (let i = 0; i < solid.length; i++) if (solid[i] === 0 && out[i] === 0) n++;
    return n * C * C;
  }

  /** Square feet where two rectangle sets overlap. */
  function overlapSF(a: readonly Rect[], b: readonly Rect[]): number {
    let sf = 0;
    for (const r of a) {
      for (const q of b) {
        const w = Math.min(r[0] + r[2], q[0] + q[2]) - Math.max(r[0], q[0]);
        const h = Math.min(r[1] + r[3], q[1] + q[3]) - Math.max(r[1], q[1]);
        if (w > 0 && h > 0) sf += w * h;
      }
    }
    return sf;
  }

  const surfaces: [string, readonly Rect[]][] = [
    ...model.levels.flatMap((l): [string, readonly Rect[]][] => [
      [`${l.id} slab`, l.slab],
      [`${l.id} deck`, l.deck],
    ]),
    ...model.roof.map((r, i): [string, readonly Rect[]] => [`roof ${i}`, r.rects]),
    ["driveway", model.driveway.rects],
  ];

  it.each(surfaces)("%s has no enclosed voids", (_name, rects) => {
    // A hole in a floor, roof or driveway is a hole you can see through.
    expect(enclosedVoidSF(rects)).toBeLessThan(2);
  });

  it("never puts two surfaces at the same elevation on top of each other", () => {
    // Coplanar faces z-fight, and the shimmer reads as the model being rough.
    for (const level of model.levels) {
      expect(overlapSF(level.slab, level.deck), `${level.id} slab/deck`).toBeLessThan(1);
      if (model.driveway.level !== level.id) continue;
      expect(overlapSF(model.driveway.rects, level.slab), "driveway/slab").toBeLessThan(1);
      expect(overlapSF(model.driveway.rects, level.deck), "driveway/deck").toBeLessThan(1);
    }
  });

  it("traces most of each level's floor", () => {
    // Room floors join the slab, so a level whose rooms mostly failed to trace
    // shows as a slab far short of the area the sheet states.
    for (const level of model.levels) {
      const sf = level.slab.reduce((n, r) => n + r[2] * r[3], 0);
      expect(sf, `${level.id} slab`).toBeGreaterThan(level.conditionedSF * 0.9);
    }
  });
});

describe("roof planes", () => {
  const model = loadModel();

  it("has one plane per slope arrow on A103", () => {
    // Flooding the roof outline bounded by its own ridge and valley lines gives
    // six regions, and A103 carries six slope arrows. The 1:1 match is what
    // says the segmentation is the architect's own rather than an artifact.
    expect(model.roof).toHaveLength(6);
  });

  it("slopes every plane at the 1:12 the arrows state", () => {
    for (const r of model.roof) {
      const mag = Math.hypot(r.gradient[0], r.gradient[1]);
      expect(mag, `${r.id} slope`).toBeCloseTo(1 / 12, 4);
    }
  });

  it("marks exactly one tower", () => {
    expect(model.roof.filter((r) => r.tower)).toHaveLength(1);
  });

  it("puts the tower over the stairwell", () => {
    const tower = model.roof.find((r) => r.tower)!;
    const stairRooms = model.rooms.filter((r) => /STAIR/i.test(r.name) && r.labelAt);
    expect(stairRooms.length).toBeGreaterThan(0);
    // At least one STAIR label falls inside the tower's footprint.
    const covered = stairRooms.some((room) =>
      tower.rects.some(
        ([x, y, w, h]) =>
          room.labelAt![0] >= x - 2 &&
          room.labelAt![0] <= x + w + 2 &&
          room.labelAt![1] >= y - 2 &&
          room.labelAt![1] <= y + h + 2,
      ),
    );
    expect(covered, "no STAIR label lies under the tower").toBe(true);
  });
});
describe("the tower's clerestory", () => {
  const model = loadModel();

  it("places mark B, which the floor plans never draw", () => {
    /*
     * A101/A102 cut at about 4 ft, so a window with a 15'-10 3/4" sill has no
     * block on either sheet — the plans' whole window vocabulary is 21 families
     * and neither high window is among them. B is placed by hand.
     */
    const b = Object.entries(model.openings).find(([, o]) => o.a501Mark === "B");
    expect(b, "mark B missing from the model").toBeTruthy();
    const [ref, spec] = b!;
    expect(spec.width).toBeCloseTo(10.75, 3);
    // The sill is the sheet's, inherited through the size lookup, not retyped.
    expect(spec.sill).toBeCloseTo(15.8958, 3);

    const host = model.walls.find((w) => w.openings.some((o) => o.ref === ref));
    expect(host, "B is not cut into any wall").toBeTruthy();
    expect(host!.risesToRoof, "B's wall must reach the roof").toBe(true);
  });

  it("puts it on the tower with real jambs and roof clearance", () => {
    /*
     * Both checks exist because of one mistake: the vent was first put in a
     * 7.2 ft wall, leaving 1.2" of jamb a side — not a window in a wall but a
     * wall made of window.
     */
    const tower = model.roof.find((r) => r.tower)!;
    const [ref, spec] = Object.entries(model.openings).find(([, o]) => o.a501Mark === "B")!;
    const host = model.walls.find((w) => w.openings.some((o) => o.ref === ref))!;

    const len = Math.hypot(host.end[0] - host.start[0], host.end[1] - host.start[1]);
    expect((len - spec.width) / 2, "jamb").toBeGreaterThan(0.5);

    const frame = model.frames.find((f) => f.id === host.frame)!;
    const t = (frame.rotationDeg * Math.PI) / 180;
    const toPage = (q: readonly [number, number]): [number, number] => [
      q[0] * Math.cos(t) - q[1] * Math.sin(t) + frame.origin[0],
      q[0] * Math.sin(t) + q[1] * Math.cos(t) + frame.origin[1],
    ];
    const a = toPage(host.start);
    const bb = toPage(host.end);
    const mid: [number, number] = [(a[0] + bb[0]) / 2, (a[1] + bb[1]) / 2];

    const underTower = tower.rects.some(
      (r) =>
        mid[0] >= r[0] - 1 &&
        mid[0] <= r[0] + r[2] + 1 &&
        mid[1] >= r[1] - 1 &&
        mid[1] <= r[1] + r[3] + 1,
    );
    expect(underTower, "B's wall is not under the tower").toBe(true);
    expect(spec.sill! + spec.height).toBeLessThan(roofUndersideAt(model, host.level, mid)!);
  });

  it("only the tower could hold B's 20.9 ft head", () => {
    /*
     * This is what fixes B to the tower without needing the elevation at all.
     * Stated as a SOFFIT comparison rather than a gap between plane heights:
     * the earlier version asserted every other plane was at least 5 ft below
     * the tower, which broke the moment the vaulted planes were re-heighted to
     * 18 ft — while the real constraint was untouched, since a vault's soffit
     * still tops out below 19.4 ft.
     */
    const [, b] = Object.entries(model.openings).find(([, o]) => o.a501Mark === "B")!;
    const head = b.sill! + b.height;

    const maxSoffit = (plane: (typeof model.roof)[number]): number =>
      Math.max(
        ...plane.rects.flatMap(([x, y, w, h]) =>
          (
            [
              [x, y],
              [x + w, y],
              [x, y + h],
              [x + w, y + h],
            ] as [number, number][]
          ).map(
            (c) =>
              plane.topFt +
              (c[0] - plane.originAt[0]) * plane.gradient[0] +
              (c[1] - plane.originAt[1]) * plane.gradient[1] -
              plane.thicknessFt,
          ),
        ),
      );

    for (const plane of model.roof) {
      if (plane.tower) expect(maxSoffit(plane), plane.id).toBeGreaterThan(head);
      else expect(maxSoffit(plane), plane.id).toBeLessThan(head);
    }
  });

  it("stands the glass wall in front of the kitchen wall, as it does on L1", () => {
    /*
     * Tommy: "the back sliding glass door wall should be a few inches in front
     * of the back kitchen wall on L2, similar as on L1."
     *
     * The cause was that the glass wall was never DETECTED. Pairing finds a
     * wall from its two drawn faces, and a fully glazed run has one: A-WALL
     * carries the outer line and nothing behind it, because there is nothing
     * behind it. The bi-fold then attached to the nearest wall that pairing did
     * find — the kitchen wall 0.94 ft back — so the glass read as flush with
     * the kitchen.
     *
     * The bump-out is two storeys, so the test is that L2 now stacks on L1.
     */
    const model = loadModel();
    const planEnds = (w: (typeof model.walls)[number]): [[number, number], [number, number]] => {
      const f = model.frames.find((x) => x.id === w.frame)!;
      const r = (f.rotationDeg * Math.PI) / 180;
      const tp = (q: readonly [number, number]): [number, number] => [
        q[0] * Math.cos(r) - q[1] * Math.sin(r) + f.origin[0],
        q[0] * Math.sin(r) + q[1] * Math.cos(r) + f.origin[1],
      ];
      return [tp(w.start), tp(w.end)];
    };

    const bifold = Object.entries(model.openings).find(([, o]) => o.a501Mark === "D202")![0];
    const glass = model.walls.find((w) => w.openings.some((o) => o.ref === bifold))!;
    const [a, b] = planEnds(glass);
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const u: [number, number] = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
    const perpOf = (w: (typeof model.walls)[number]): number => {
      const [c] = planEnds(w);
      return (c[0] - a[0]) * -u[1] + (c[1] - a[1]) * u[0];
    };
    const parallelTo = (w: (typeof model.walls)[number]): boolean => {
      const [c, d] = planEnds(w);
      const l = Math.hypot(d[0] - c[0], d[1] - c[1]) || 1;
      return Math.abs(((d[0] - c[0]) * u[0] + (d[1] - c[1]) * u[1]) / l) > 0.997;
    };
    const alongOf = (w: (typeof model.walls)[number]): [number, number] => {
      const [c, d] = planEnds(w);
      const lo = (c[0] - a[0]) * u[0] + (c[1] - a[1]) * u[1];
      const hi = (d[0] - a[0]) * u[0] + (d[1] - a[1]) * u[1];
      return [Math.min(lo, hi), Math.max(lo, hi)];
    };

    // The L1 wall directly below the glass wall: same plane, same extent.
    const below = model.walls.filter((w) => {
      if (w.level !== "L1" || !parallelTo(w)) return false;
      const [lo, hi] = alongOf(w);
      return Math.abs(perpOf(w)) < 0.3 && hi > 1 && lo < len - 1;
    });
    expect(below.length, "the bump-out is two storeys, so L1 carries it too").toBe(1);

    // And on BOTH levels the wall behind is set back by about a foot.
    for (const level of ["L1", "L2"] as const) {
      const behind = model.walls.filter((w) => {
        if (w.level !== level || !parallelTo(w)) return false;
        const perp = perpOf(w);
        return perp < -0.5 && perp > -2;
      });
      expect(behind.length, `${level} has a wall set back behind the glass`).toBeGreaterThan(0);
    }
  });

  it("puts three transoms above the living room's bi-fold", () => {
    /*
     * Tommy: "there should be windows above the rear large sliding door."
     *
     * A202 tags marks L, N and L at view x 19.8, 24.2 and 28.8, all at y 11.0,
     * against the D202 door tag at 23.8 — inside the door's 17.8..29.8 span and
     * above its 8'-4" head. The sheet also carries `Fixed - 36_ x 54_` twice
     * and `Fixed - 64_ x 54_` once, which are marks L and N, and NEITHER block
     * appears on A101 or A102: the plans cut at about 4 ft, so an 8'-7" sill is
     * not on them. Same reason mark B is placed by hand.
     */
    const door = Object.entries(model.openings).find(([, o]) => o.a501Mark === "D202")!;
    const wall = model.walls.find((w) => w.openings.some((o) => o.ref === door[0]))!;
    const doorRef = wall.openings.find((o) => o.ref === door[0])!;
    const head = door[1].height; // sill is 0 on a door

    const transoms = wall.openings
      .map((o) => ({ o, spec: model.openings[o.ref]! }))
      .filter((x) => x.spec.kind === "window" && (x.spec.sill ?? 0) >= head);
    expect(transoms.length, "three transoms over the bi-fold").toBe(3);

    // All three heads level, and all three inside the door's own span.
    const heads = transoms.map((x) => (x.spec.sill ?? 0) + x.spec.height);
    expect(Math.max(...heads) - Math.min(...heads)).toBeLessThan(0.01);
    for (const t of transoms) {
      expect(t.o.offset).toBeGreaterThanOrEqual(doorRef.offset);
      expect(t.o.offset + t.spec.width).toBeLessThanOrEqual(doorRef.offset + door[1].width + 0.01);
      expect(t.spec.glazed || t.spec.kind === "window").toBe(true);
    }
    // 3 + 5'-4" + 3 in a 12 ft opening leaves 8" of jamb and mullion.
    const glass = transoms.reduce((n, t) => n + t.spec.width, 0);
    expect(door[1].width - glass).toBeCloseTo(0.667, 1);
  });

  it("leaves mark ZA unplaced while its width and its wall disagree", () => {
    /*
     * ZA is the louvered stairwell vent, 7'-0" x 2'-0" per A501. Tommy says the
     * EAST face, and A201 agrees — its tag falls inside the near ESE face's
     * range, and near is right because that elevation is viewed from the ESE.
     *
     * But the tower's two ESE walls are 4.46 ft and 5.17 ft, split by a real
     * 2.4 ft jog: the raw A-WALL face lines there measure 5.00, 4.88, 4.83,
     * 4.82 and 4.79 ft, so the wall genuinely is about 5 ft. Two sources agree
     * on the face and a third contradicts the width, so one number is wrong.
     *
     * Asserted ABSENT on purpose. Narrowing it to fit would make the model
     * agree with itself while disagreeing with the schedule.
     */
    const za = Object.values(model.openings).find((o) => o.a501Mark === "ZA");
    expect(za, "ZA was placed — resolve the width/wall conflict first").toBeUndefined();
  });
});

describe("roof heights step by what is beneath them", () => {
  const model = loadModel();
  const topAt = (p: (typeof model.roof)[number], at: readonly [number, number]): number =>
    p.topFt + (at[0] - p.originAt[0]) * p.gradient[0] + (at[1] - p.originAt[1]) * p.gradient[1];
  const range = (p: (typeof model.roof)[number]): [number, number] => {
    const zs = p.rects.flatMap(([x, y, w, h]) =>
      (
        [
          [x, y],
          [x + w, y],
          [x, y + h],
          [x + w, y + h],
        ] as [number, number][]
      ).map((c) => topAt(p, c)),
    );
    return [Math.min(...zs), Math.max(...zs)];
  };
  const planeOver = (label: RegExp) => {
    const room = model.rooms.find((r) => label.test(r.name) && r.labelAt)!;
    return model.roof.find((p) =>
      p.rects.some(
        (q) =>
          room.labelAt![0] >= q[0] - 1 &&
          room.labelAt![0] <= q[0] + q[2] + 1 &&
          room.labelAt![1] >= q[1] - 1 &&
          room.labelAt![1] <= q[1] + q[3] + 1,
      ),
    )!;
  };

  it("puts the main house above the garage roof", () => {
    /*
     * Every plane shared one datum before this, so the garage was exactly as
     * tall as the house. Tommy spotted it. A 9'-0" garage ceiling plus the
     * 11 7/8" rafter is 9.99 ft, and A201's drawn minimum over the garage's own
     * viewX window — the one place a single plane appears alone — is 9.98.
     */
    const garage = planeOver(/GARAGE/i);
    expect(range(garage)[0]).toBeCloseTo(9.99, 2);

    for (const plane of model.roof) {
      if (plane === garage) continue;
      // Allow a third of a foot: the flat-ceilinged planes sit over 11 ft
      // ceilings and legitimately come close to the garage's ridge.
      expect(range(plane)[0], plane.id).toBeGreaterThan(range(garage)[1] - 0.35);
    }
  });

  it("vaults the living room to the height A201 draws", () => {
    // 18.0 ft eave puts the peak at 20.34 against the sheet's drawn 20.33.
    const [lo, hi] = range(planeOver(/LIVING ROOM/i));
    expect(lo).toBeCloseTo(18, 1);
    expect(hi).toBeCloseTo(20.33, 1);
  });

  it("keeps the tower the tallest thing on the house", () => {
    const tower = model.roof.find((r) => r.tower)!;
    const peak = range(tower)[1];
    // A201's stated T.O. ROOF.
    expect(peak).toBeCloseTo(23.738, 1);
    for (const plane of model.roof) {
      if (plane.tower) continue;
      expect(range(plane)[1], plane.id).toBeLessThan(peak);
    }
  });

  it("brings the bedroom wing's roof down to the height A202 draws", () => {
    /*
     * Tommy: "the roof above the kitchen and bedroom two looks too high — it
     * should be similar to the master bedroom." A202's rear elevation settles
     * it, and the measurement is in the build log.
     *
     * Registering that view — bearing from the wall it faces, origin from the
     * D202 door tag — and reading the drawn roof outline column by column, the
     * silhouette over view x 35..48 is flat at 16.58 ft while the plane there
     * stood at 20.13. A silhouette maximum is an upper bound on everything at
     * that x whatever its depth, so 20.13 was impossible, not merely unlikely.
     * The plane's eave came down 3.55 ft.
     *
     * The registration's control is the tower: its height comes from A201's
     * stated T.O. ROOF and not from this method, and it agrees with the same
     * silhouette to 0.02 ft.
     */
    const wing = planeOver(/BEDROOM #2/i);
    const primary = planeOver(/PRIMARY BEDROOM/i);
    expect(range(wing)[1]).toBeLessThan(17.5);
    // "Similar to the master bedroom" — within about a storey's framing, not
    // the 6.7 ft it was.
    expect(range(wing)[1] - range(primary)[1]).toBeLessThan(3.5);
  });

  it("keeps the vaulted great room where the elevation puts it", () => {
    // The same measurement that lowered the bedroom wing left this plane alone:
    // it agrees with A202's silhouette to 0.05 ft over 19 ft of view. The
    // kitchen straddles the two planes, so its ceiling steps.
    const vault = planeOver(/LIVING ROOM/i);
    expect(range(vault)[1]).toBeCloseTo(20.46, 0);
  });

  it("gives the roof the stepped range the elevations show", () => {
    // A201/A202 draw roof between 8.00 and 23.74 ft. The model should span most
    // of that rather than sitting in a 4 ft band as it did.
    const all = model.roof.flatMap((p) => range(p));
    expect(Math.min(...all)).toBeLessThan(11);
    expect(Math.max(...all)).toBeGreaterThan(23);
  });
});

/**
 * Every opening has to fit in the wall it is cut into.
 *
 * `wallShape` clamps a hole to the wall's height, and `buildGlazing` does NOT
 * clamp the glass — so an opening taller than its wall renders as a window with
 * its top cut off and a pane standing proud above the wall. Eight openings were
 * in that state, and it is what "there is a gap in the model" meant.
 *
 * Two causes, both fixed in `tools/10-dxf-model.ts`:
 *
 * 1. `wallHeightFor` runs while the wall objects are built, and the clerestory
 *    pass adds openings after that, so a wall needing to be raised never was.
 *    The heights are now re-checked once `openings` is final.
 * 2. A501 prints `<varies>` for marks A and W and defers to the elevations, so
 *    the transcription keeps `sill: null` — which punches no hole and adds no
 *    glass, making the window invisible. `tools/data/elevation-sills.ts` is
 *    where the elevation's number goes, per wall, with the sheet cited.
 */
describe("openings fit their walls", () => {
  const model = loadModel();
  const built = (w: (typeof model.walls)[number]): number =>
    w.height ?? model.levels.find((l) => l.id === w.level)!.defaultCeilingHeight!;

  it("never puts an opening's head above the wall holding it", () => {
    const over: string[] = [];
    for (const wall of model.walls) {
      for (const o of wall.openings) {
        const spec = model.openings[o.ref];
        if (!spec || spec.sill === null) continue;
        const head = spec.sill + spec.height;
        if (head > built(wall) + 0.01) {
          over.push(
            `${o.ref} on ${wall.id}: head ${head.toFixed(2)} > wall ${built(wall).toFixed(2)}`,
          );
        }
      }
    }
    expect(over).toEqual([]);
  });

  it("keeps the count of unpunchable openings ratcheting down", () => {
    /*
     * A null sill is honest — A501 really does say `<varies>` — but it renders
     * as nothing at all, so it is a defect to work off rather than a state to
     * settle in. Two remain, both `W-18x34`, whose 18" x 34" size matches no
     * A501 row at all (the nearest is mark ZB at 2'-10" x 1'-6", which is the
     * same numbers transposed). That is a different question from a sill.
     *
     * Lower this number when one is resolved. Do not raise it.
     */
    const placed = model.walls.flatMap((w) => w.openings.map((o) => o.ref));
    const invisible = placed.filter((ref) => model.openings[ref]?.sill === null);
    expect(invisible.length).toBeLessThanOrEqual(2);
    expect(new Set(invisible)).toEqual(new Set(["W-18x34"]));
  });

  it("raised the two walls the clerestory openings needed", () => {
    // Named, because these came out of the drawings by hand and a rebuild that
    // silently dropped them would leave the same gap with no test to catch it.
    const bifold = model.walls.find((w) => w.id === "W-L2-542x314-160")!;
    expect(bifold.height).toBeCloseTo(14.08, 1);
    const tower = model.walls.find((w) => w.id === "W-L2-529x278-160")!;
    expect(tower.height).toBeCloseTo(21.9, 1);
  });
});

/**
 * D101A, the east entrance — the one opening the drawing tags but never draws.
 *
 * `readPlacements` keys on the block, so a door drawn as a gap with a tag
 * beside it cannot be found. The measurement that identifies this case: of the
 * 42 `A-DOOR-IDEN` tags on A101/A102, 41 sit 0.49-1.50 ft from a door block
 * and D101A's sits 12.09 ft from the nearest. See `tools/data/undrawn-doors.ts`.
 */
describe("D101A", () => {
  const model = loadModel();
  const HOST = "W-L1-522x280-070";

  it("is cut into the wall A102 draws the gap in", () => {
    const wall = model.walls.find((w) => w.id === HOST);
    expect(wall, `${HOST} is gone — re-derive the placement, do not re-point it`).toBeDefined();
    const op = wall!.openings.find((o) => o.ref === "D-36x84");
    expect(op).toBeDefined();
    // A102: seven A-WALL face lines end at t=4.4542 and seven resume at
    // t=7.4542, zero spread — a 3.0000 ft gap, D101A's scheduled width.
    expect(op!.offset).toBeCloseTo(4.4542, 3);
    expect(model.openings["D-36x84"]!.width).toBe(3);
  });

  it("sits at the sill A201 dimensions, not on the floor", () => {
    const op = model.walls.find((w) => w.id === HOST)!.openings.find((o) => o.ref === "D-36x84")!;
    // A201 dimensions the landing 4.2865 ft below the SECOND LEVEL datum, so
    // 11 - 4.2865 above L1's floor. The shared type says 0; if this ever reads
    // 0 the placement has lost its override and the door is on the floor.
    expect(op.sill).toBeCloseTo(6.7135, 4);
    expect(model.openings["D-36x84"]!.sill).toBe(0);
  });

  it("is taller than the wall holding it, and that is expected", () => {
    // It crosses a floor line: 6.7135 + 7 = 13.71, against an 11 ft wall. The
    // hole and the glass are both clamped, so this is a statement about the
    // door, not a defect. If it ever fits, something moved.
    const op = model.walls.find((w) => w.id === HOST)!.openings.find((o) => o.ref === "D-36x84")!;
    const storey = 0 - model.levels.find((l) => l.id === "L1")!.elevation;
    expect(op.sill! + model.openings["D-36x84"]!.height).toBeGreaterThan(storey);
  });
});

/**
 * No wall grows past the floor above it.
 *
 * A wall is raised to contain its tallest opening — right on the top storey,
 * where mark J's 13 ft head is the only evidence the space is vaulted. On a
 * level with a storey above, the same arithmetic would push a wall up through
 * the floor above and duplicate the wall standing there: D101A's head is
 * 13.71 ft above L1's floor, which would have made its host 14.71 ft tall.
 */
describe("storey containment", () => {
  const model = loadModel();

  it("keeps every wall within its own storey where one sits above", () => {
    const sorted = [...model.levels].sort((a, b) => a.elevation - b.elevation);
    const over: string[] = [];
    for (const wall of model.walls) {
      const i = sorted.findIndex((l) => l.id === wall.level);
      const above = sorted[i + 1];
      if (!above) continue; // top storey: nothing to contain it
      /*
       * A stairwell wall is the exception, and a deliberate one: it retains
       * the whole storey the stair descends and its upper counterpart was
       * dropped, so there is no wall above for an opening to continue into.
       * Four walls around the ADU stair are in that state, and six along the
       * east site stairs and the D101A landing.
       */
      if (wall.stairwell) continue;
      const h = wall.height ?? sorted[i]!.defaultCeilingHeight;
      if (h === null) continue; // no stated height either way: nothing to check
      const storey = above.elevation - sorted[i]!.elevation;
      if (h > storey + 1e-6) over.push(`${wall.id} is ${h} ft in an ${storey} ft storey`);
    }
    expect(over).toEqual([]);
  });

  it("grants that exemption only to stairwell walls, and only the ten that retain a stair", () => {
    // The carve-out above is load-bearing, so it is pinned. If it ever covers
    // more walls, the cap has been lost somewhere else and this says so.
    const sorted = [...model.levels].sort((a, b) => a.elevation - b.elevation);
    const exempt = model.walls.filter((w) => {
      const i = sorted.findIndex((l) => l.id === w.level);
      const above = sorted[i + 1];
      if (!above) return false;
      const h = w.height ?? sorted[i]!.defaultCeilingHeight;
      if (h === null) return false;
      return h > above.elevation - sorted[i]!.elevation + 1e-6;
    });
    expect(exempt.map((w) => w.id).sort()).toEqual([
      "W-L1-514x277-160",
      "W-L1-516x292-070",
      "W-L1-517x282-070",
      "W-L1-517x286-160",
      "W-L1-518x274-160",
      "W-L1-519x294-070",
      "W-L1-570x259-170",
      "W-L1-579x261-170",
      "W-L1-580x278-080",
      "W-L1-582x266-080",
    ]);
    for (const w of exempt) expect(w.stairwell).toBe(true);
  });

  it("still lets a top-storey wall exceed its ceiling for a tall opening", () => {
    // Two-sided: capping everywhere would silently flatten the vault.
    const ceiling = model.levels.find((l) => l.id === "L2")!.defaultCeilingHeight;
    expect(ceiling).not.toBeNull();
    const tall = model.walls.filter((w) => w.level === "L2" && (w.height ?? 0) > ceiling!);
    expect(tall.length).toBeGreaterThan(0);
  });
});
