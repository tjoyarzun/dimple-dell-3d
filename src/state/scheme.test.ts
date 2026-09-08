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
  type Scheme,
} from "./scheme";
import { loadModel } from "../model/loadModel";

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
    expect(payload.length).toBeLessThan(2500);
    expect(decode(payload, model)).toEqual(everyWall);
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
