import { describe, expect, it } from "vitest";
import {
  COALESCE_IDLE_MS,
  HISTORY_DEPTH,
  canRedo,
  canUndo,
  commit,
  endGesture,
  initHistory,
  redo,
  reset,
  undo,
} from "./history";

/**
 * The undo stack, asserted on the three things that decide whether it actually
 * works: that undo returns the EXACT prior state, that a drag is one entry
 * rather than sixty, and that loading a save clears the stack rather than
 * letting you undo across a deliberate switch.
 *
 * A plain object stands in for `Scheme`. The reducer is generic and knows
 * nothing about schemes, so testing it against one would only add noise — and
 * the identity assertions below (`toBe`, not `toEqual`) are what prove no state
 * is reconstructed or cloned on the way back.
 */

interface S {
  n: number;
}

describe("undo and redo", () => {
  it("restores the exact prior state, by identity", () => {
    const a: S = { n: 1 };
    const b: S = { n: 2 };
    const c: S = { n: 3 };

    let h = initHistory<S>(a);
    h = commit(h, b);
    h = commit(h, c);

    expect(h.present).toBe(c);
    h = undo(h);
    // toBe, not toEqual: undo must hand back the object that was on screen, not
    // an equal-looking copy, or anything holding a reference goes stale.
    expect(h.present).toBe(b);
    h = undo(h);
    expect(h.present).toBe(a);
  });

  it("is a no-op at either end rather than throwing", () => {
    const a: S = { n: 1 };
    let h = initHistory<S>(a);

    expect(canUndo(h)).toBe(false);
    expect(undo(h)).toBe(h);
    expect(canRedo(h)).toBe(false);
    expect(redo(h)).toBe(h);

    h = commit(h, { n: 2 });
    expect(canUndo(h)).toBe(true);
  });

  it("redoes what it undid, then runs out", () => {
    const b: S = { n: 2 };
    let h = commit(initHistory<S>({ n: 1 }), b);

    h = undo(h);
    expect(canRedo(h)).toBe(true);
    h = redo(h);
    expect(h.present).toBe(b);
    expect(canRedo(h)).toBe(false);
  });

  it("drops the redo future when you edit after undoing", () => {
    // Otherwise redo can jump to a state that never followed from what is on
    // screen, which is the one way an undo stack can lose work of its own.
    let h = commit(initHistory<S>({ n: 1 }), { n: 2 });
    h = undo(h);
    expect(canRedo(h)).toBe(true);

    h = commit(h, { n: 99 });
    expect(canRedo(h)).toBe(false);
    expect(h.present).toEqual({ n: 99 });
  });

  it("keeps at most HISTORY_DEPTH steps, dropping the oldest", () => {
    let h = initHistory<S>({ n: 0 });
    for (let i = 1; i <= HISTORY_DEPTH + 10; i++) h = commit(h, { n: i });

    expect(h.past).toHaveLength(HISTORY_DEPTH);
    // The oldest survivor, not the original: n:0 has fallen off the end.
    expect(h.past[0]).toEqual({ n: 10 });
  });
});

describe("gesture coalescing", () => {
  it("collapses a drag into one entry", () => {
    // Sixty pointer moves, as a real drag produces.
    let h = initHistory<S>({ n: 0 });
    for (let i = 1; i <= 60; i++) h = commit(h, { n: i }, { key: "move:sofa", now: i * 16 });

    expect(h.past).toHaveLength(1);
    expect(h.present).toEqual({ n: 60 });

    // And undo lands where the drag STARTED, not one pointer-move back.
    expect(undo(h).present).toEqual({ n: 0 });
  });

  it("starts a new entry once the gesture ends", () => {
    let h = initHistory<S>({ n: 0 });
    h = commit(h, { n: 1 }, { key: "move:sofa", now: 0 });
    h = commit(h, { n: 2 }, { key: "move:sofa", now: 16 });
    h = endGesture(h);
    h = commit(h, { n: 3 }, { key: "move:sofa", now: 32 });

    expect(h.past).toHaveLength(2);
    expect(undo(h).present).toEqual({ n: 2 });
  });

  it("starts a new entry after an idle pause, with no pointer-up to go on", () => {
    // The size boxes in the furniture panel have no gesture end to report, so
    // idle time is the only signal that one edit finished and another began.
    let h = initHistory<S>({ n: 0 });
    h = commit(h, { n: 1 }, { key: "size:sofa", now: 0 });
    h = commit(h, { n: 2 }, { key: "size:sofa", now: COALESCE_IDLE_MS + 1 });

    expect(h.past).toHaveLength(2);
  });

  it("does not collapse two different gestures", () => {
    let h = initHistory<S>({ n: 0 });
    h = commit(h, { n: 1 }, { key: "move:sofa", now: 0 });
    h = commit(h, { n: 2 }, { key: "move:bed", now: 16 });

    expect(h.past).toHaveLength(2);
  });

  it("never collapses keyless commits, however fast they arrive", () => {
    // Painting walls is one discrete decision per click even when you click
    // quickly, so those commits carry no key and must each stand alone.
    let h = initHistory<S>({ n: 0 });
    h = commit(h, { n: 1 }, { now: 0 });
    h = commit(h, { n: 2 }, { now: 1 });
    h = commit(h, { n: 3 }, { now: 2 });

    expect(h.past).toHaveLength(3);
  });

  it("closes the open gesture on undo, so the next move cannot merge into it", () => {
    let h = initHistory<S>({ n: 0 });
    h = commit(h, { n: 1 }, { key: "move:sofa", now: 0 });
    h = undo(h);
    h = commit(h, { n: 5 }, { key: "move:sofa", now: 16 });

    // Without this, the post-undo move would replace the restored state in
    // place and the undo would appear not to have happened.
    expect(h.past).toHaveLength(1);
    expect(undo(h).present).toEqual({ n: 0 });
  });
});

describe("reset", () => {
  it("clears the stack, so you cannot undo across loading a save", () => {
    let h = initHistory<S>({ n: 1 });
    h = commit(h, { n: 2 });
    h = commit(h, { n: 3 });
    expect(canUndo(h)).toBe(true);

    const loaded: S = { n: 42 };
    h = reset(loaded);

    expect(h.present).toBe(loaded);
    expect(canUndo(h)).toBe(false);
    expect(canRedo(h)).toBe(false);
  });
});
