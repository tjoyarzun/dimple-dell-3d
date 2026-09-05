import { describe, it, expect } from "vitest";
import { loadModel, parseModel, ModelError } from "./loadModel";
import { DOORS, WINDOWS, ROOMS } from "../../tools/data/a501-schedules";

describe("house.model.json", () => {
  it("parses against the schema", () => {
    expect(() => loadModel()).not.toThrow();
  });

  it("carries every door and window type from A501", () => {
    const model = loadModel();
    for (const d of DOORS) expect(model.openings[d.mark], `door ${d.mark}`).toBeDefined();
    for (const w of WINDOWS) expect(model.openings[w.mark], `window ${w.mark}`).toBeDefined();
    expect(Object.keys(model.openings)).toHaveLength(DOORS.length + WINDOWS.length);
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
