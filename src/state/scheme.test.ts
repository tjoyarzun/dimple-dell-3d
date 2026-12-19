/**
 * The scheme is the only user-authored state in the app, and it arrives from
 * two untrusted places: a URL anyone can edit, and localStorage that may hold
 * an older shape. Decoding has to be total — never throw, never emit a piece
 * the renderer cannot draw.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import {
  encode,
  decode,
  EMPTY_SCHEME,
  toFile,
  fromFile,
  listSaved,
  saveNamed,
  loadSaved,
  deleteSaved,
  clearUrlScheme,
  fromWire,
  defaultScheme,
  withDefaultFurniture,
  type Scheme,
} from "./scheme";
import { loadModel } from "../model/loadModel";
import { assignWallIds, parseWallId } from "../model/wallId";
import { LEGACY_WALL_IDS } from "../model/wallIdMigration";
import type { HouseModel } from "../model/schema";
import DEFAULT_SCHEME_WIRE from "./defaultScheme.json";
import { FINISH_BY_ID, ROOF_FINISH_IDS } from "../scene/textures";
import { paintableWalls } from "../geometry/buildWalls";

const model = loadModel();
const wallId = model.walls[0]!.id;
const level = model.levels[0]!.id;

const sample: Scheme = {
  finishOf: { [wallId]: "stone-veneer" },
  furniture: [
    {
      id: "a1",
      kind: "bed-king",
      level,
      at: [-540.25, 300.5],
      size: [6.33, 6.67],
      heightFt: 2,
      rotationDeg: 90,
      label: "Our bed",
    },
  ],
};

describe("scheme encode/decode", () => {
  it("round-trips a scheme through the URL form", () => {
    const payload = encode(sample);
    expect(payload).not.toBeNull();
    expect(decode(payload!, model)).toEqual(sample);
  });

  it("survives an empty scheme", () => {
    const payload = encode(EMPTY_SCHEME);
    expect(decode(payload!, model)).toEqual(EMPTY_SCHEME);
  });

  it("normalises rotation into 0-359", () => {
    const spun = { ...sample, furniture: [{ ...sample.furniture[0]!, rotationDeg: -90 }] };
    expect(decode(encode(spun)!, model).furniture[0]!.rotationDeg).toBe(270);
  });

  it("never throws on junk", () => {
    const junk = [
      "",
      "!!!!",
      "notbase64",
      btoa("{"),
      btoa("[]"),
      btoa("3"),
      btoa('"a string"'),
      btoa('{"p":3}'), // p not an array -> for-of would throw
      btoa('{"f":7}'), // f not an object -> Object.entries would throw
      btoa('{"f":["a"]}'),
      btoa('{"p":[null,5,[]]}'),
      btoa('{"p":[["a","b","L1",1,2,3,4,5,"notanumber"]]}'),
    ];
    for (const j of junk) {
      expect(() => decode(j, model), j).not.toThrow();
      expect(decode(j, model).furniture).toBeInstanceOf(Array);
    }
  });

  it("drops references to geometry that no longer exists", () => {
    // A stale link must degrade quietly rather than paint a wall that is gone.
    const stale: Scheme = {
      finishOf: { "W-GONE-999": "brick", [wallId]: "brick" },
      furniture: [{ ...sample.furniture[0]!, level: "L-GONE" }],
    };
    const back = decode(encode(stale)!, model);
    expect(back.finishOf).toEqual({ [wallId]: "brick" });
    expect(back.furniture).toEqual([]);
  });

  it("rejects a piece with no footprint", () => {
    // It would render as nothing and could never be grabbed to fix.
    const bad: Scheme = {
      finishOf: {},
      furniture: [{ ...sample.furniture[0]!, size: [0, 5] }],
    };
    expect(decode(encode(bad)!, model).furniture).toEqual([]);
  });

  it("keeps only the first piece with a duplicated id", () => {
    const dup: Scheme = {
      finishOf: {},
      furniture: [sample.furniture[0]!, { ...sample.furniture[0]!, at: [0, 0] }],
    };
    expect(decode(encode(dup)!, model).furniture).toHaveLength(1);
  });

  it("still opens a link made before finishes were inverted", () => {
    // The wire used to be wall -> finish. Links already sent must keep working.
    const legacy = btoa(JSON.stringify({ f: { [wallId]: "stone-veneer" } }))
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");
    expect(decode(legacy, model).finishOf).toEqual({ [wallId]: "stone-veneer" });
  });

  it("writes each finish id once, however many walls carry it", () => {
    /*
     * The link budget is 6 KB and a fully painted house used to spend 5.4 KB of
     * it on repeating a handful of finish names 122 times, which left no room
     * for furniture — the reason schemes stopped being shareable at all.
     */
    const everyWall: Scheme = {
      finishOf: Object.fromEntries(model.walls.map((w) => [w.id, "painted-shiplap-fog"])),
      furniture: [],
    };
    const payload = encode(everyWall)!;
    /*
     * 3.4 KB, up from 1.8 KB: placed wall ids (`W-L2-529x278-160`) are about
     * seven characters longer than the index form they replaced, times 131
     * walls. That is the price of a rebuild no longer emptying saved schemes,
     * and it is worth paying — but it halved the headroom, so the claim that
     * actually matters is asserted separately below rather than inferred.
     */
    expect(payload.length).toBeLessThan(3600);
    expect(decode(payload, model)).toEqual(everyWall);
  });

  it("still fits a painted house PLUS thirty pieces of furniture in a link", () => {
    /*
     * The README's claim, and the one the id change put at risk. Asserted
     * end-to-end rather than reasoned about from the two sizes, because the
     * budget is a hard refusal (`encode` returns null) and a scheme that
     * cannot be shared is the failure the inversion was done to prevent.
     */
    const level = model.levels[0]!.id;
    const loaded: Scheme = {
      finishOf: Object.fromEntries(model.walls.map((w) => [w.id, "painted-shiplap-fog"])),
      furniture: Array.from({ length: 30 }, (_, i) => ({
        id: `p${i}`,
        kind: "bed-king",
        level,
        at: [-540.25 + i, 300.5] as [number, number],
        size: [6.33, 6.67] as [number, number],
        heightFt: 2,
        rotationDeg: 90,
      })),
    };
    const payload = encode(loaded);
    expect(payload, "a painted house plus 30 pieces no longer fits in a link").not.toBeNull();
    expect(decode(payload!, model)).toEqual(loaded);
  });

  it("refuses to build a link too long to survive a paste", () => {
    const huge: Scheme = {
      finishOf: {},
      furniture: Array.from({ length: 4000 }, (_, i) => ({
        ...sample.furniture[0]!,
        id: `piece-number-${i}`,
        label: "a fairly long label to inflate the payload",
      })),
    };
    // Silently truncating would decode to a plausible-looking partial layout.
    expect(encode(huge)).toBeNull();
  });
});

// ── Named saves and files ────────────────────────────────────────────────────

/**
 * The tests run in node, so `window` is stubbed.
 *
 * Deliberately a real Map behind the same three methods rather than a mock with
 * assertions on calls: what matters is that a value written can be read back,
 * which is the whole contract localStorage offers.
 */
function stubStorage(setItem?: (k: string, v: string) => void) {
  const map = new Map<string, string>();
  const storage = {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: setItem ?? ((k: string, v: string) => void map.set(k, v)),
    removeItem: (k: string) => void map.delete(k),
  };
  (globalThis as { window?: unknown }).window = {
    localStorage: storage,
    location: { href: "https://example.test/house/?s=abc&view=iso" },
    history: {
      replaceState: (_s: unknown, _t: string, url: string) => {
        (globalThis as { window?: { location: { href: string } } }).window!.location.href = url;
      },
    },
  };
  return map;
}

afterEach(() => {
  delete (globalThis as { window?: unknown }).window;
});

describe("scheme files", () => {
  it("round-trips through a file", () => {
    const read = fromFile(toFile("Kitchen v2", sample), model);
    expect(read?.name).toBe("Kitchen v2");
    expect(read?.scheme).toEqual(sample);
  });

  it("keeps a named save's own timestamp when one is given", () => {
    /*
     * Downloading five saves in one sitting must not stamp all five with the
     * same moment. The file records when the SCHEME was made, so the exported
     * files stay distinguishable and match the list they came from.
     */
    const made = "2026-03-04T05:06:07.000Z";
    const text = toFile("Scheme A", sample, made);
    expect(text).toContain(`"savedAt": "${made}"`);
    // And still round-trips.
    expect(fromFile(text, model)?.name).toBe("Scheme A");
  });

  it("stamps now when no timestamp is given", () => {
    // Exporting whatever is on screen has no earlier moment to claim.
    const before = Date.now();
    const stamp = JSON.parse(toFile("Current", sample)) as { savedAt: string };
    const at = Date.parse(stamp.savedAt);
    expect(at).toBeGreaterThanOrEqual(before - 1000);
    expect(at).toBeLessThanOrEqual(Date.now() + 1000);
  });

  it("writes readable JSON, not base64", () => {
    // The model is hand-verifiable on purpose; a scheme laid over it that is an
    // opaque blob gives that up for no reason.
    const text = toFile("Readable", sample);
    expect(text).toContain('"kind": "dimple-dell-3d.scheme"');
    expect(text).toContain("bed-king");
  });

  it("refuses a file that says it is something else", () => {
    // Reading an unrelated .json yields an empty scheme, and "loaded fine, and
    // it was empty" is a confusing lie. Better to refuse by name.
    const foreign = JSON.stringify({ kind: "some-other-app", scheme: { p: [] } });
    expect(fromFile(foreign, model)).toBeNull();
  });

  it("accepts a bare wire object and a pasted share link", () => {
    const payload = encode(sample)!;
    expect(fromFile(payload, model)?.scheme).toEqual(sample);
    expect(fromFile(`https://example.test/?s=${payload}&view=iso`, model)?.scheme).toEqual(sample);
  });

  it("returns null rather than throwing on junk", () => {
    for (const junk of ["", "   ", "{", "[]", "null", "not a link", "!!!"]) {
      expect(() => fromFile(junk, model), junk).not.toThrow();
      expect(fromFile(junk, model), junk).toBeNull();
    }
  });
});

describe("named saves", () => {
  beforeEach(() => stubStorage());

  it("saves, lists and loads by name", () => {
    const saved = saveNamed("Ground floor", sample);
    expect(saved.ok).toBe(true);
    const list = listSaved();
    expect(list).toHaveLength(1);
    expect(list[0]!.name).toBe("Ground floor");
    expect(list[0]!.pieces).toBe(1);
    expect(list[0]!.painted).toBe(1);
    expect(loadSaved(list[0]!.id, model)).toEqual(sample);
  });

  it("replaces a save with the same name instead of accumulating", () => {
    // Two saves called the same thing is someone updating theirs; keeping both
    // buries the one they mean.
    saveNamed("Draft", sample);
    saveNamed("draft", { ...sample, furniture: [] });
    const list = listSaved();
    expect(list).toHaveLength(1);
    expect(list[0]!.pieces).toBe(0);
  });

  it("refuses a blank name", () => {
    const r = saveNamed("   ", sample);
    expect(r.ok).toBe(false);
    expect(listSaved()).toHaveLength(0);
  });

  it("reports a storage refusal instead of pretending to have saved", () => {
    /*
     * The failure this feature exists to prevent. The autosave may swallow a
     * quota error — it retries on the next change — but someone who typed a
     * name and pressed Save has to be told when it did not stick.
     */
    stubStorage(() => {
      throw new Error("QuotaExceededError");
    });
    const r = saveNamed("Too big", sample);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toMatch(/refused/i);
  });

  it("deletes one without disturbing the others", () => {
    saveNamed("Keep", sample);
    saveNamed("Drop", sample);
    const drop = listSaved().find((s2) => s2.name === "Drop")!;
    deleteSaved(drop.id);
    expect(listSaved().map((s2) => s2.name)).toEqual(["Keep"]);
    expect(loadSaved(drop.id, model)).toBeNull();
  });

  it("ignores rubbish already sitting in storage", () => {
    const map = stubStorage();
    map.set("dimple-dell.saved.v1", '{"not":"an array"}');
    expect(listSaved()).toEqual([]);
    map.set("dimple-dell.saved.v1", '[3,null,{"id":"x"},{"id":"y","name":"ok","w":{}}]');
    expect(listSaved().map((r) => r.id)).toEqual(["y"]);
  });

  it("caps the library rather than failing at the quota", () => {
    for (let i = 0; i < 50; i++) saveNamed(`scheme ${i}`, sample);
    expect(listSaved()).toHaveLength(50);
    const over = saveNamed("one too many", sample);
    expect(over.ok).toBe(false);
    // Replacing an existing name still works at the cap.
    expect(saveNamed("scheme 7", sample).ok).toBe(true);
  });
});

describe("clearUrlScheme", () => {
  it("drops the payload and keeps everything else", () => {
    /*
     * Without this, a viewer who arrived by shared link and then loaded one of
     * their own saves would get the LINK back on the next reload — the URL wins
     * on load — and their save would look like it had reverted.
     */
    stubStorage();
    clearUrlScheme();
    const href = (globalThis as { window?: { location: { href: string } } }).window!.location.href;
    expect(href).not.toContain("s=abc");
    expect(href).toContain("view=iso");
  });
});

describe("surviving a model rebuild", () => {
  /*
   * The reason any of this exists. Wall ids changed from array indices to
   * measurements of where the wall is, and a rebuild renumbers walls — so
   * without a migration a saved scheme loads as an unpainted house and the
   * viewer is told nothing. These tests simulate the post-rebuild world by
   * building a model whose walls carry the NEW ids and feeding it wire data
   * carrying the OLD ones.
   */
  const rebuilt: HouseModel = {
    ...model,
    walls: model.walls.map((w, i) => ({ ...w, id: assignWallIds(model.walls, model.frames)[i]! })),
  };
  const legacyPairs = Object.entries(LEGACY_WALL_IDS);
  /**
   * Walls demolished as built (tools/data/as-built.ts): the garage apron's four
   * 3 ft walls, and storage 215's east wall, which the Rev C main stair took out.
   */
  const demolished = new Set([
    "W-L2-550x261-080",
    "W-L2-547x261-170",
    "W-L2-550x258-010",
    "W-L2-556x258-010",
    "W-L2-532x281-070",
  ]);

  it("recovers every legacy id but the one never paintable and the five demolished", () => {
    /*
     * The map was captured from a 131-wall model. Since then nine walls were
     * added for orphan doors, and two of the walls the map names moved:
     *
     *   W-L2-010 -> W-L2-536x290-070   shifted a foot; recovered by measuring
     *   W-L1-024 -> W-L1-552x291-160   absorbed when its neighbour grew
     *
     * The second is genuinely gone. It is `interior-2x4` and was NOT in
     * `paintableWalls` — both faces are room surfaces, so it never appeared in
     * the palette and no saved scheme could carry a finish for it. That is why
     * the loss is acceptable rather than merely small, and it is asserted here
     * so a future absorption of a PAINTABLE wall fails instead of passing.
     *
     * Five more are gone on purpose: the garage apron's 3 ft walls, which the
     * contractor took out, and storage 215's east wall, which the Rev C main
     * stair removed. A finish saved on a wall that no longer exists has nowhere
     * to go.
     */
    const report = { exact: 0, remapped: 0, dropped: 0 };
    const scheme = fromWire(
      { fi: { "charred-timber": legacyPairs.map(([o]) => o) }, p: [] },
      rebuilt,
      report,
    );
    expect(legacyPairs.filter(([, next]) => demolished.has(next))).toHaveLength(5);
    expect(report.remapped).toBe(125);
    expect(report.dropped).toBe(1 + 5);
    // 125 ids onto 123 walls: S2's cheek walls were two pieces a side, each
    // pair now one wall that both of its old ids land on.
    expect(Object.keys(scheme.finishOf).length).toBe(123);

    const paintable = paintableWalls(model);
    const unrecoverable = legacyPairs.filter(
      ([, next]) => !rebuilt.walls.some((w) => w.id === next),
    );
    for (const [, next] of unrecoverable) {
      expect(paintable.has(next), `${next} was paintable and is now unreachable`).toBe(false);
    }
  });

  it("loads a pre-rebuild scheme onto the right walls, and says so", () => {
    const [oldId, newId] = legacyPairs[7]!;
    const report = { exact: 0, remapped: 0, dropped: 0 };
    const scheme = fromWire({ fi: { "charred-timber": [oldId] }, p: [] }, rebuilt, report);
    expect(scheme.finishOf[newId]).toBe("charred-timber");
    expect(report).toEqual({ exact: 0, remapped: 1, dropped: 0 });
  });

  it("recovers a whole painted house rather than a fraction of it", () => {
    // The case that matters: several saves, every wall painted, then a rebuild.
    const fi: Record<string, string[]> = { "pale-limestone": legacyPairs.map(([o]) => o) };
    const report = { exact: 0, remapped: 0, dropped: 0 };
    const scheme = fromWire({ fi, p: [] }, rebuilt, report);
    // The never-paintable partition, and the five walls demolished as built.
    expect(report.dropped).toBe(1 + 5);
    /*
     * A literal, not `legacyPairs.length`. Deriving the expectation from the
     * same map under test made this pass with the map EMPTY — nothing in,
     * nothing out, zero equals zero. The count is the model's wall count and
     * the point is that every one of them survives.
     */
    expect(Object.keys(scheme.finishOf).length).toBe(123);
    // 132 until Rev C: four walls out (the stair's west wall, storage 215's
    // two, the coat closet's north wall), three in (the west wall's stub and
    // the closet's two rebuilt walls).
    expect(model.walls.length).toBe(131);
  });

  it("re-resolves a placed id whose wall has shifted a foot", () => {
    // A re-detected wall can move slightly; the id is a measurement, so this
    // is the case the new format was chosen for.
    const target = rebuilt.walls[12]!;
    const parts = parseWallId(target.id)!;
    const nudged = `W-${parts.level}-${Math.abs(parts.x)}x${parts.y + 1}-${String(parts.bearingDeg).padStart(3, "0")}`;
    const report = { exact: 0, remapped: 0, dropped: 0 };
    const scheme = fromWire({ fi: { "light-zinc": [nudged] }, p: [] }, rebuilt, report);
    expect(scheme.finishOf[target.id]).toBe("light-zinc");
    expect(report.remapped).toBe(1);
  });

  it("drops what it cannot place, and counts it instead of swallowing it", () => {
    const report = { exact: 0, remapped: 0, dropped: 0 };
    const scheme = fromWire(
      { fi: { "falu-red": ["W-L9-999", "W-L1-999x999-070", "not-an-id"] }, p: [] },
      rebuilt,
      report,
    );
    expect(scheme.finishOf).toEqual({});
    expect(report.dropped).toBe(3);
  });

  it("still fits a fully painted house in a link after the ids grew", () => {
    // Placed ids are ~7 characters longer than indices, over ~100 painted
    // walls. The 6 KB ceiling is the constraint; assert the headroom survived.
    const fi = rebuilt.walls.map((w) => w.id);
    const link = encode({
      finishOf: Object.fromEntries(fi.map((id) => [id, "charred-timber"])),
      furniture: [],
    });
    expect(link, "a fully painted house no longer fits in a link").not.toBeNull();
  });
});

describe("withDefaultFurniture", () => {
  it("swaps in the default furniture and keeps the finishes and roof", () => {
    const wall = Object.keys(fromWire(DEFAULT_SCHEME_WIRE, model).finishOf)[0]!;
    const mine: Scheme = {
      finishOf: { [wall]: "paint-charcoal" },
      roofFinish: "roof-zinc",
      furniture: [
        {
          id: "mine",
          kind: "sofa",
          level: "L2",
          at: [-550, 305],
          size: [7, 3],
          heightFt: 2.75,
          rotationDeg: 0,
        },
      ],
    };
    const next = withDefaultFurniture(mine, model);
    expect(next.furniture).toEqual(defaultScheme(model).furniture);
    expect(next.furniture.some((p) => p.id === "mine")).toBe(false);
    expect(next.finishOf).toEqual({ [wall]: "paint-charcoal" });
    expect(next.roofFinish).toBe("roof-zinc");
    expect(mine.furniture).toHaveLength(1); // the input is not mutated
  });
});

describe("the shipped default scheme", () => {
  /*
   * A first-time visitor used to get a bare shell — no finishes, no furniture —
   * which shows none of what the app does. The default is a real arrangement
   * exported from the Saves panel and committed: since 2026-11-15, Julia's
   * ("julia furniture"), on Tommy's word.
   *
   * It is the one scheme that cannot be fixed by the viewer, so it gets the
   * strictest checks: it must load whole against the CURRENT model, and it must
   * go through the same validation as anything arriving from a URL.
   */
  it("loads whole, with nothing dropped", () => {
    const report = { exact: 0, remapped: 0, dropped: 0 };
    const scheme = fromWire(DEFAULT_SCHEME_WIRE, model, report);
    expect(report.dropped, "the shipped default names walls this model does not have").toBe(0);
    // Julia's finishes are the v4 set unchanged: 82 walls, every one an exact
    // id match against the current model. Her furniture is the difference.
    expect(Object.keys(scheme.finishOf).length).toBe(82);
    expect(scheme.furniture).toHaveLength(95);
  });

  it("puts furniture on both levels, so either level shows something", () => {
    const scheme = fromWire(DEFAULT_SCHEME_WIRE, model);
    const levels = new Set(scheme.furniture.map((p) => p.level));
    expect([...levels].sort()).toEqual(["L1", "L2"]);
  });

  it("names only finishes that exist", () => {
    const scheme = fromWire(DEFAULT_SCHEME_WIRE, model);
    for (const id of new Set(Object.values(scheme.finishOf))) {
      expect(FINISH_BY_ID.has(id), `${id} is not a finish`).toBe(true);
    }
    if (scheme.roofFinish) expect(ROOF_FINISH_IDS.has(scheme.roofFinish)).toBe(true);
  });

  it("paints only walls the palette actually offers", () => {
    // A default that painted an interior partition would put a finish somewhere
    // the viewer can never select or undo.
    const scheme = fromWire(DEFAULT_SCHEME_WIRE, model);
    const paintable = paintableWalls(model);
    const stray = Object.keys(scheme.finishOf).filter((id) => !paintable.has(id));
    expect(stray, `not paintable: ${stray.join(", ")}`).toEqual([]);
  });

  it("is too large for a share link, and that is a deliberate trade", () => {
    /*
     * 82 painted walls plus 95 pieces of furniture does not fit the 6 KB URL
     * ceiling; 30 pieces would, at 5,207 characters. The alternative was to
     * trim the arrangement until it fitted, which means deleting work someone
     * did — so the furniture stays and "Copy link" degrades the way it already
     * does, with a message pointing at Saves and a downloadable file.
     *
     * Asserted rather than left implicit so that if the format ever gets
     * cheaper this is revisited on purpose.
     */
    const scheme = fromWire(DEFAULT_SCHEME_WIRE, model);
    expect(encode(scheme)).toBeNull();
    // The inversion still earns its keep: the same house with 30 pieces fits.
    expect(encode({ ...scheme, furniture: scheme.furniture.slice(0, 30) })).not.toBeNull();
  });
});
