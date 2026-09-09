/**
 * Undo and redo for the scheme, as a pure reducer.
 *
 * Every arrangement in this app is one `Scheme` object held in one `useState`,
 * which is why undo is small enough to be worth having: there is a single value
 * to snapshot, it is a few KB, and a depth of thirty costs nothing. Before this
 * there was no undo anywhere — a `grep` for the word found only the string
 * "This cannot be undone." — and four actions destroyed work with no
 * confirmation and no way back, the worst of them wiping every painted wall on
 * one click while the autosave overwrote the only stored copy on the next tick.
 *
 * ## Why a reducer rather than a hook
 *
 * The test suite runs under `environment: "node"` with no DOM and no component
 * tests. A hook would be untestable here; these functions are not. The hook in
 * `App.tsx` is a five-line wrapper around them and carries no logic of its own,
 * so everything worth asserting is asserted.
 *
 * ## Coalescing, and why a drag is one entry
 *
 * A furniture drag calls `onMove` on every pointer move — sixty times a second.
 * Pushed naively that is sixty undo entries for one gesture, and pressing undo
 * would nudge the sofa a pixel back sixty times, which is worse than no undo at
 * all because it looks broken.
 *
 * So a commit can carry a `key` naming the gesture that produced it
 * (`"move:sofa-abc"`). A commit whose key matches the one that produced the
 * current present replaces it in place instead of pushing. Two things end a
 * run: `endGesture`, called on pointer-up where there is a real signal for it,
 * and `COALESCE_IDLE_MS` of silence, which covers the paths that have no such
 * signal — typing in the size boxes, mainly — so that returning to a piece
 * after a pause starts a fresh entry rather than merging into a stale one.
 *
 * `now` is a parameter rather than a call to `Date.now()` inside, so the idle
 * behaviour is testable without a fake clock.
 */

/** How many undo steps to keep. A scheme is a few KB; thirty is free. */
export const HISTORY_DEPTH = 30;

/** Silence after which the same gesture key starts a new entry, ms. */
export const COALESCE_IDLE_MS = 1200;

export interface History<T> {
  /** Older states, oldest first. At most `HISTORY_DEPTH`. */
  readonly past: readonly T[];
  readonly present: T;
  /** States undone away, nearest-first, so `future[0]` is the next redo. */
  readonly future: readonly T[];
  /** Gesture that produced `present`, or null when none is open. */
  readonly key: string | null;
  /** When `present` was committed, ms since epoch. */
  readonly at: number;
}

export function initHistory<T>(present: T, now = 0): History<T> {
  return { past: [], present, future: [], key: null, at: now };
}

export interface CommitOptions {
  /**
   * Names the gesture. Consecutive commits sharing a key collapse into one
   * entry — see the coalescing note above. Omit it for a discrete action.
   */
  key?: string;
  now?: number;
}

/**
 * Record a new state.
 *
 * Pushes the previous present onto `past` and drops any redo future, since
 * editing after an undo is a new branch and keeping the old one would let redo
 * jump to a state that never followed from what is on screen.
 */
export function commit<T>(h: History<T>, next: T, opts: CommitOptions = {}): History<T> {
  const { key, now = 0 } = opts;
  const sameGesture = key !== undefined && key === h.key && now - h.at <= COALESCE_IDLE_MS;

  if (sameGesture) {
    // Replace in place: the entry already on `past` is the state this gesture
    // began from, which is exactly what undo should return to.
    return { ...h, present: next, at: now };
  }

  const past = [...h.past, h.present];
  return {
    past: past.length > HISTORY_DEPTH ? past.slice(past.length - HISTORY_DEPTH) : past,
    present: next,
    future: [],
    key: key ?? null,
    at: now,
  };
}

/**
 * Close any open gesture, so the next commit pushes a fresh entry.
 *
 * Called on pointer-up. Cheap and idempotent, so callers do not have to know
 * whether a gesture was open.
 */
export function endGesture<T>(h: History<T>): History<T> {
  return h.key === null ? h : { ...h, key: null };
}

export function canUndo<T>(h: History<T>): boolean {
  return h.past.length > 0;
}

export function canRedo<T>(h: History<T>): boolean {
  return h.future.length > 0;
}

/** Step back one state. A no-op with nothing to undo, rather than a throw. */
export function undo<T>(h: History<T>): History<T> {
  const prev = h.past[h.past.length - 1];
  if (prev === undefined) return h;
  return {
    past: h.past.slice(0, -1),
    present: prev,
    future: [h.present, ...h.future],
    // An undo closes whatever gesture was open: the state it restored was not
    // produced by that gesture, so a following move must not merge into it.
    key: null,
    at: h.at,
  };
}

export function redo<T>(h: History<T>): History<T> {
  const next = h.future[0];
  if (next === undefined) return h;
  return {
    past: [...h.past, h.present],
    present: next,
    future: h.future.slice(1),
    key: null,
    at: h.at,
  };
}

/**
 * Start over from a given state, discarding the history.
 *
 * For loading a save, opening a file or arriving by shared link. Those are
 * deliberate switches to a different arrangement, and undoing *across* one
 * would silently resurrect work the viewer had chosen to put away — the stack
 * would offer to take them back to a scheme they had just replaced on purpose.
 */
export function reset<T>(present: T, now = 0): History<T> {
  return initHistory(present, now);
}
