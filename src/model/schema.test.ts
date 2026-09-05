import { describe, it, expect } from "vitest";
import { loadModel, parseModel, ModelError } from "./loadModel";
import { DOORS, WINDOWS, ROOMS, parseFeetInches } from "../../tools/data/a501-schedules";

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

  it("records the A501 row for every opening except the known unscheduled one", () => {
    const model = loadModel();
    const missing = Object.entries(model.openings)
      .filter(([id, o]) => o.a501Mark === null && id !== "W-18x34")
      .map(([id]) => id);
    expect(missing).toEqual([]);
  });

  it("places openings on walls", () => {
    const model = loadModel();
    const placed = model.walls.reduce((n, w) => n + w.openings.length, 0);
    expect(placed).toBeGreaterThan(40);
  });

  it("carries all 40 rooms from the finish schedule", () => {
    const model = loadModel();
    expect(model.rooms).toHaveLength(ROOMS.length);
    expect(new Set(model.rooms.map((r) => r.num)).size).toBe(ROOMS.length);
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
