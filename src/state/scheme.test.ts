/**
 * The scheme is the only user-authored state in the app, and it arrives from
 * two untrusted places: a URL anyone can edit, and localStorage that may hold
 * an older shape. Decoding has to be total — never throw, never emit a piece
 * the renderer cannot draw.
 */
import { describe, it, expect } from "vitest";
import { encode, decode, EMPTY_SCHEME, type Scheme } from "./scheme";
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
