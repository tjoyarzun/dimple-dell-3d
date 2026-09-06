/**
 * Railings and stairs from the DWG.
 *
 *   A-FLOR-HRAL  guardrails, drawn as a pair of lines a few inches apart
 *   S-STRS       stairs, drawn as a ladder of tread lines across the run
 *
 * Both are geometry the plan states directly, so neither needs the pairing and
 * inference the walls did. The only real work is grouping: collapsing each
 * railing's two lines into one centreline, and gathering tread lines into runs.
 *
 * All units FEET, in plan coordinates.
 */
import type { Seg } from "./dxf.ts";
import { segLen, segBear } from "./dxf.ts";

/** Guardrail height. A101/A102 sheet notes: "36" MIN. ... GUARDRAIL". */
export const RAILING_HEIGHT_FT = 3;

export interface Railing {
  a: [number, number];
  b: [number, number];
}

export interface StairRun {
  /** Tread lines, ordered along the direction of travel. */
  treads: [number, number, number, number][];
}

function bearDelta(a: number, b: number): number {
  const d = Math.abs(a - b) % 180;
  return Math.min(d, 180 - d);
}

/**
 * Collapse the two lines of each railing into one centreline.
 *
 * A guardrail is drawn as its two faces, 2-4" apart. Rendering both gives a
 * doubled, slightly transparent-looking rail; merging them gives one clean
 * plane. Lines are paired when parallel, close, and overlapping.
 */
export function extractRailings(segs: Seg[], minLengthFt = 0.75): Railing[] {
  const long = segs.filter((s) => segLen(s) >= minLengthFt);
  const used = new Set<number>();
  const out: Railing[] = [];

  for (let i = 0; i < long.length; i++) {
    if (used.has(i)) continue;
    const s = long[i]!;
    const bi = segBear(s);

    let partner = -1;
    let bestD = 0.5; // up to 6" apart
    for (let j = i + 1; j < long.length; j++) {
      if (used.has(j)) continue;
      const t = long[j]!;
      if (bearDelta(bi, segBear(t)) > 2) continue;
      // Perpendicular distance between the two parallel lines.
      const dx = s.b[0] - s.a[0];
      const dy = s.b[1] - s.a[1];
      const L = Math.hypot(dx, dy) || 1;
      const d = Math.abs((t.a[0] - s.a[0]) * (-dy / L) + (t.a[1] - s.a[1]) * (dx / L));
      if (d > bestD) continue;
      // ...and they must actually run alongside each other.
      const proj = ((t.a[0] - s.a[0]) * dx + (t.a[1] - s.a[1]) * dy) / (L * L);
      if (proj < -0.5 || proj > 1.5) continue;
      bestD = d;
      partner = j;
    }

    if (partner >= 0) {
      const t = long[partner]!;
      used.add(partner);
      out.push({
        a: [(s.a[0] + t.a[0]) / 2, (s.a[1] + t.a[1]) / 2],
        b: [(s.b[0] + t.b[0]) / 2, (s.b[1] + t.b[1]) / 2],
      });
    } else {
      out.push({ a: [...s.a] as [number, number], b: [...s.b] as [number, number] });
    }
    used.add(i);
  }

  return out;
}

/**
 * Group tread lines into stair runs.
 *
 * Treads are the defining signature: a stack of parallel lines of similar
 * length at even spacing. Grouping is by bearing and proximity — a run's treads
 * are all parallel to each other and no more than a couple of feet apart.
 */
export function extractStairs(segs: Seg[], minTreads = 3): StairRun[] {
  // Treads are the repeated, similar-length lines; stringers and outlines are
  // the long ones running the other way.
  const cand = segs.filter((s) => {
    const L = segLen(s);
    return L > 1.5 && L < 12;
  });

  const used = new Set<number>();
  const runs: StairRun[] = [];

  for (let i = 0; i < cand.length; i++) {
    if (used.has(i)) continue;
    const seed = cand[i]!;
    const bearing = segBear(seed);
    const group = [i];
    used.add(i);

    // Gather everything parallel and nearby, transitively.
    let grew = true;
    while (grew) {
      grew = false;
      for (let j = 0; j < cand.length; j++) {
        if (used.has(j)) continue;
        const t = cand[j]!;
        if (bearDelta(bearing, segBear(t)) > 3) continue;
        const near = group.some((k) => {
          const s = cand[k]!;
          const mid1: [number, number] = [(s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2];
          const mid2: [number, number] = [(t.a[0] + t.b[0]) / 2, (t.a[1] + t.b[1]) / 2];
          return Math.hypot(mid1[0] - mid2[0], mid1[1] - mid2[1]) < 2.5;
        });
        if (!near) continue;
        group.push(j);
        used.add(j);
        grew = true;
      }
    }

    if (group.length < minTreads) continue;

    // Order the treads along the run: perpendicular to the tread direction.
    const rad = (bearing * Math.PI) / 180;
    const nx = -Math.sin(rad);
    const ny = Math.cos(rad);
    const ordered = group
      .map((k) => cand[k]!)
      .map((s) => ({
        s,
        along: ((s.a[0] + s.b[0]) / 2) * nx + ((s.a[1] + s.b[1]) / 2) * ny,
      }))
      .sort((p, q) => p.along - q.along);

    // S-STRS draws TWO lines per tread — the tread and its nosing, a couple of
    // inches apart. Counting both doubles the tread count and halves the going,
    // which showed up as a 20-tread stair only 8 ft long (5" per tread).
    // Collapse lines that sit within half a tread of each other.
    const treads: [number, number, number, number][] = [];
    let lastAlong = -Infinity;
    for (const { s, along } of ordered) {
      if (along - lastAlong < 0.35) continue;
      lastAlong = along;
      treads.push([s.a[0], s.a[1], s.b[0], s.b[1]]);
    }

    if (treads.length < minTreads) continue;
    runs.push({ treads });
  }

  return runs;
}

/** An UP / DN label with its position, from S-STRS-IDEN. */
export interface DirectionLabel {
  word: "up" | "down";
  at: [number, number];
}

/** A single flight, in PLAN coordinates, ordered so treads[0] is the BOTTOM. */
export interface Flight {
  /** Sheet it was read from. */
  level: string;
  treads: [number, number, number, number][];
  /** True when the same flight is drawn on the other sheet too. */
  onBothSheets: boolean;
  /** The sheet labelled it DN: it leaves this floor going DOWN. */
  descends: boolean;
}

/** A stair: one or more flights, with heights that actually stack. */
export interface AssembledStair {
  id: string;
  /** Flights of one stair share this. */
  stairId: string;
  /** Level whose floor `baseOffsetFt` is measured from. */
  level: string;
  /** Height of the first tread above that floor. Non-zero for upper flights. */
  baseOffsetFt: number;
  riseFt: number;
  treads: [number, number, number, number][];
  /** True when this stair carries you between the two levels. */
  spansLevels: boolean;
}

const midOf = (t: [number, number, number, number]): [number, number] => [
  (t[0] + t[2]) / 2,
  (t[1] + t[3]) / 2,
];

/**
 * Orient a run so treads[0] is the bottom of the climb.
 *
 * The nearest UP/DN label marks the end you START from, and that is true of
 * BOTH words: "UP" sits at the foot of a climb, "DN" at the head of a descent.
 * So the label end is the start of travel either way — and for "DN" the start
 * of travel is the TOP, which is why a descent has to be reversed to put its
 * bottom first.
 *
 * An earlier version negated `atFirst` for "down", which sent every descending
 * flight off in the opposite direction from the one the drawing shows.
 */
function orientToClimb(
  treads: [number, number, number, number][],
  labels: DirectionLabel[],
): { treads: [number, number, number, number][]; descends: boolean } {
  const a = midOf(treads[0]!);
  const b = midOf(treads[treads.length - 1]!);

  let best: DirectionLabel | null = null;
  let bestD = 14;
  let atFirst = true;
  for (const l of labels) {
    const dA = Math.hypot(l.at[0] - a[0], l.at[1] - a[1]);
    const dB = Math.hypot(l.at[0] - b[0], l.at[1] - b[1]);
    const d = Math.min(dA, dB);
    if (d < bestD) {
      bestD = d;
      best = l;
      atFirst = dA <= dB;
    }
  }
  if (!best) return { treads, descends: false };

  // treads[0] must end up at the label (the start of travel); then, for a
  // descent, the whole flight is flipped so the BOTTOM comes first.
  let out = atFirst ? treads : [...treads].reverse();
  if (best.word === "down") out = [...out].reverse();
  return { treads: out, descends: best.word === "down" };
}

/**
 * Do two flights describe the same drawn geometry?
 *
 * Compared as a SUBSET, not a near-match. Each sheet cuts the stair at its own
 * floor, so the two sheets show different amounts of the same flight — the main
 * stair appears as 5 treads on A101 and 7 on A102, starting from the identical
 * point and running the same way. An earlier version required the counts to be
 * within one of each other and so treated those as two separate flights,
 * stacking one on top of the other and halving the riser.
 *
 * So: take the SHORTER flight and ask whether it is contained in the longer.
 */
function sameFlight(a: Flight, b: Flight, tolFt = 0.75): boolean {
  const [short, long] = a.treads.length <= b.treads.length ? [a, b] : [b, a];
  const lm = long.treads.map(midOf);
  let hits = 0;
  for (const t of short.treads.map(midOf)) {
    if (lm.some((q) => Math.hypot(q[0] - t[0], q[1] - t[1]) < tolFt)) hits++;
  }
  return hits / short.treads.length >= 0.7;
}

/**
 * Landing gap: two flights of one stair meet across a landing this wide.
 *
 * Chosen from a plateau, not tuned. Sweeping 3 to 6 ft gives two stable
 * answers: below 4.5 ft the main stair loses a flight and its derived riser
 * comes out at 10.15", which the IRC's 7.75" maximum rules out outright; from
 * 4.5 to 6 ft the result does not change at all, and both level-spanning stairs
 * land on 6.60" and 7.33" risers. 5 ft is the middle of that plateau, and is
 * also about the depth a real landing has.
 */
const LANDING_FT = 5;
/** Fallback riser where the drop is not floor-to-floor (exterior steps). */
const STANDARD_RISER_FT = 7.5 / 12;

/**
 * Turn per-sheet runs into stairs whose treads stack.
 *
 * Three faults this replaces, all visible in the render:
 *
 *  1. The same exterior flight is drawn on BOTH sheets, and both were rendered,
 *     giving two interleaved sets of treads.
 *  2. Every run began at its own floor, so a switchback's upper flight restarted
 *     at ground level instead of continuing from the landing.
 *  3. The riser was floor-to-floor divided by ONE flight's risers, which never
 *     landed in a plausible range, so every stair fell back to 7.5" and none of
 *     them reached the next floor. The main stair is 10 treads on A101 and 7 on
 *     A102 — 18 risers over 11 ft, which is 7 5/16", a textbook residential
 *     stair. Only the assembled stair knows that.
 *
 * A stair spans the levels when its flights come from DIFFERENT sheets after
 * de-duplication. That is the discriminator: a flight drawn twice is one
 * exterior flight visible from both floors, whereas two DISTINCT continuous
 * flights on different sheets are one stair passing through the floor opening.
 */
export function assembleStairs(
  perSheet: { level: string; runs: StairRun[]; labels: DirectionLabel[] }[],
  levelElevation: Record<string, number>,
  floorToFloorFt: number,
): AssembledStair[] {
  // 1. Orient every run to climb, and flatten.
  let flights: Flight[] = [];
  for (const sheet of perSheet) {
    for (const run of sheet.runs) {
      const oriented = orientToClimb(run.treads, sheet.labels);
      flights.push({
        level: sheet.level,
        treads: oriented.treads,
        descends: oriented.descends,
        onBothSheets: false,
      });
    }
  }

  // 2. Drop cross-sheet duplicates, keeping the one on the LOWER level so the
  //    flight is measured from the floor you actually stand on to reach it.
  const kept: Flight[] = [];
  for (const f of flights) {
    const dup = kept.find((k) => sameFlight(k, f));
    if (dup) {
      if (dup.level !== f.level) dup.onBothSheets = true;
      // Keep whichever sheet shows MORE of the flight; a sheet cut at its own
      // floor shows only part of it.
      if (f.treads.length > dup.treads.length) {
        dup.treads = f.treads;
        dup.descends = f.descends;
      }
      // Measure from the LOWER floor either way: that is the one you stand on.
      if ((levelElevation[f.level] ?? 0) < (levelElevation[dup.level] ?? 0)) dup.level = f.level;
      continue;
    }
    kept.push(f);
  }
  flights = kept;

  // 3. Cluster flights into stairs: an end within a landing of another end.
  const parent = flights.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i]!)));
  const union = (i: number, j: number): void => {
    parent[find(i)] = find(j);
  };
  for (let i = 0; i < flights.length; i++) {
    for (let j = i + 1; j < flights.length; j++) {
      const ends = (f: Flight) => [midOf(f.treads[0]!), midOf(f.treads[f.treads.length - 1]!)];
      const [ai, bi] = ends(flights[i]!);
      const [aj, bj] = ends(flights[j]!);
      const close = [ai, bi].some((p) =>
        [aj, bj].some((q) => Math.hypot(p![0] - q![0], p![1] - q![1]) < LANDING_FT),
      );
      if (close) union(i, j);
    }
  }

  const groups = new Map<number, number[]>();
  flights.forEach((_, i) => {
    const r = find(i);
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r)!.push(i);
  });

  // 4. Height each stair.
  const out: AssembledStair[] = [];
  let n = 0;
  let g = 0;
  for (const idx of groups.values()) {
    const stairId = `S${++g}`;
    const group = idx.map((i) => flights[i]!);

    // Order the flights bottom to top: start from the one whose foot is not
    // near any other flight's head, then chain.
    const head = (f: Flight): [number, number] => midOf(f.treads[f.treads.length - 1]!);
    const foot = (f: Flight): [number, number] => midOf(f.treads[0]!);
    const remaining = [...group];
    const chain: Flight[] = [];
    let current =
      remaining.find(
        (f) => !remaining.some((o) => o !== f && Math.hypot(...sub(foot(f), head(o))) < LANDING_FT),
      ) ?? remaining[0]!;
    while (current) {
      chain.push(current);
      remaining.splice(remaining.indexOf(current), 1);
      const h = head(current);
      current = remaining.find((f) => Math.hypot(...sub(foot(f), h)) < LANDING_FT) ?? remaining[0]!;
      if (remaining.length === 0) break;
    }

    const sheets = new Set(chain.map((f) => f.level));
    const spansLevels = sheets.size > 1;
    const totalTreads = chain.reduce((s2, f) => s2 + f.treads.length, 0);
    // One riser per tread, PLUS one more per flight — the step up onto each
    // landing, and finally onto the floor above. Dividing by treads+1 while
    // stacking treads+1 risers per flight overshot the upper floor by a riser
    // for every landing in the stair.
    const totalRisers = totalTreads + chain.length;
    const riseFt = spansLevels ? floorToFloorFt / totalRisers : STANDARD_RISER_FT;

    // The base is the lowest floor any flight was drawn on.
    const baseLevel = chain.reduce(
      (lo, f) => ((levelElevation[f.level] ?? 0) < (levelElevation[lo] ?? 0) ? f.level : lo),
      chain[0]!.level,
    );

    /*
     * Where the bottom of the whole stair sits, relative to `baseLevel`.
     *
     * A stair that spans the levels starts ON the lower floor and climbs.
     * Everything else DESCENDS from its floor, and that is not a default so
     * much as the only possibility: a stair that climbs has to arrive
     * somewhere, and if it arrived at another level it would span them. So a
     * non-spanning stair can only be steps down to grade.
     *
     * Most are labelled DN on the sheet and agree. The north deck stair carries
     * no label within range and used to climb, which left it hanging in the air
     * 5 ft below the upper floor and 5 ft above the lower one.
     */
    const offsetStart = spansLevels ? 0 : -totalRisers * riseFt;
    let offset = offsetStart;
    for (const f of chain) {
      out.push({
        id: `ST-${++n}`,
        stairId,
        level: baseLevel,
        baseOffsetFt: Number(offset.toFixed(4)),
        riseFt: Number(riseFt.toFixed(4)),
        treads: f.treads,
        spansLevels,
      });
      // The next flight starts one riser above this flight's last tread.
      offset += (f.treads.length + 1) * riseFt;
    }
  }

  return out;
}

const sub = (a: [number, number], b: [number, number]): [number, number] => [
  a[0] - b[0],
  a[1] - b[1],
];
