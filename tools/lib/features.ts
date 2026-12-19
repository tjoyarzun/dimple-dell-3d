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

/**
 * How far a UP/DN label can sit from the flight it describes.
 *
 * Generous, because the label sits beside the stair rather than on it. Ownership
 * (see `ownLabels`) is what keeps that generosity from doing damage.
 */
const LABEL_REACH_FT = 14;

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
  /** A UP/DN label fixed this flight's direction, rather than the drawn order. */
  labelled: boolean;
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
  /** Tread depth, feet — set only where spacing cannot state it (one tread). */
  goingFt?: number;
  /** Drawn only on the lower sheet: the floor above covers it. */
  coveredAbove?: boolean;
  /**
   * The drawn lines as RISERS, oriented bottom first — only for a stair built
   * from a `StairFactInput`, where that reading is established. The walkthrough
   * ramps between these rather than between tread centres.
   */
  risers?: [number, number, number, number][];
}

/** A section's word on one stair. See `tools/data/stair-facts.ts`. */
export interface StairFactInput {
  stairId: string;
  outline: [number, number][];
  foot: [number, number];
  level: string;
  bottomFt: number;
  topFt: number;
  risers?: number;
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
): { treads: [number, number, number, number][]; descends: boolean; labelled: boolean } {
  const a = midOf(treads[0]!);
  const b = midOf(treads[treads.length - 1]!);

  let best: DirectionLabel | null = null;
  let bestD = LABEL_REACH_FT;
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
  if (!best) return { treads, descends: false, labelled: false };

  // treads[0] must end up at the label (the start of travel); then, for a
  // descent, the whole flight is flipped so the BOTTOM comes first.
  let out = atFirst ? treads : [...treads].reverse();
  if (best.word === "down") out = [...out].reverse();
  return { treads: out, descends: best.word === "down", labelled: true };
}

/**
 * Give each label to the ONE flight it is nearest, and no other.
 *
 * The main stair is a switchback: two parallel flights, 4 ft apart, sharing a
 * landing at their east end — and the sheet labels it ONCE, at the foot of the
 * lower flight. Letting every flight within 14 ft read that label made both
 * flights climb the same way, because the label sat 2.90 ft from one flight's
 * end and 3.40 ft from the other's. Two parallel flights climbing in the same
 * direction is not a stair, and it left the main stair as two disconnected
 * 5 ft descents once flights were required to meet head to foot.
 *
 * A flight that owns no label keeps the order it was drawn in, which for the
 * upper flight of that switchback is already correct.
 */
function ownLabels(runs: StairRun[], labels: DirectionLabel[]): DirectionLabel[][] {
  const owned: DirectionLabel[][] = runs.map(() => []);
  for (const l of labels) {
    let best = -1;
    let bestD = LABEL_REACH_FT;
    runs.forEach((run, i) => {
      for (const t of [run.treads[0]!, run.treads[run.treads.length - 1]!]) {
        const m = midOf(t);
        const d = Math.hypot(l.at[0] - m[0], l.at[1] - m[1]);
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      }
    });
    if (best >= 0) owned[best]!.push(l);
  }
  return owned;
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
 * How far apart two flights of one stair can be, measured end to end.
 *
 * Deliberately generous, because DISTANCE ALONE CANNOT DECIDE THIS. Measured on
 * this drawing:
 *
 *   7.06 ft  the ADU stair's own two flights, either side of its landing —
 *            genuinely one stair
 *   6.40 ft  the main stair and the stair beside it, whose ends happen to face
 *            each other across a corridor — genuinely two stairs
 *
 * No threshold separates those, and an earlier 5 ft one split the ADU stair in
 * half while a 7.07 ft one (a landing's diagonal) welded the other two together
 * into a 34-riser stair with a 3.77" rise. What settles it is not the gap but
 * the matching: see `linkFlights`.
 */
const LANDING_REACH_FT = 8;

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
  facts: StairFactInput[] = [],
): AssembledStair[] {
  /*
   * The plain reading runs exactly as it always has, on runs of three or more
   * lines, so every stair no fact speaks to comes out byte-identical — label
   * ownership, grouping and stair ids included. Facts then REPLACE the stairs
   * they cover. Pulling a fact's runs out first would free its UP/DN labels for
   * a neighbouring stair to claim, which is how a fix to one stair turns into a
   * regression in another.
   */
  const plain = assemblePlain(
    perSheet.map((sh) => ({ ...sh, runs: sh.runs.filter((r) => r.treads.length >= 3) })),
    levelElevation,
    floorToFloorFt,
  );
  let out = plain;
  for (const fact of facts) {
    const runs = perSheet.flatMap((sh) =>
      sh.runs
        .filter((r) => r.treads.every((t) => insidePolygon(midOf(t), fact.outline)))
        .map((r) => ({ level: sh.level, lines: r.treads })),
    );
    const built = factStair(fact, runs, levelElevation);
    const replaced = new Set(
      out
        .filter((f) => f.treads.every((t) => insidePolygon(midOf(t), fact.outline)))
        .map((f) => f.stairId),
    );
    if (replaced.size !== 1 || !replaced.has(fact.stairId)) {
      throw new Error(
        `stair fact ${fact.stairId}: its outline covers [${[...replaced].join(", ")}] in the plain ` +
          `reading — expected exactly ${fact.stairId}. The outline or the stair ids have moved.`,
      );
    }
    const at = out.findIndex((f) => f.stairId === fact.stairId);
    out = [
      ...out.slice(0, at),
      ...built,
      ...out.slice(at).filter((f) => f.stairId !== fact.stairId),
    ];
  }
  // Flight ids are positional, as before.
  return out.map((f, i) => ({ ...f, id: `ST-${i + 1}` }));
}

/** Ray-cast point-in-polygon, plan feet. */
function insidePolygon(p: [number, number], poly: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]!;
    const [xj, yj] = poly[j]!;
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi)
      inside = !inside;
  }
  return inside;
}

type Line = [number, number, number, number];
const lineDist = (a: [number, number], b: [number, number]): number =>
  Math.hypot(a[0] - b[0], a[1] - b[1]);

/** The tread between two riser lines: the line through their midpoints, end for end. */
function treadBetween(a: Line, b: Line): Line {
  const straight =
    lineDist([a[0], a[1]], [b[0], b[1]]) + lineDist([a[2], a[3]], [b[2], b[3]]) <=
    lineDist([a[0], a[1]], [b[2], b[3]]) + lineDist([a[2], a[3]], [b[0], b[1]]);
  const [b0x, b0y, b1x, b1y] = straight ? b : [b[2], b[3], b[0], b[1]];
  return [(a[0] + b0x) / 2, (a[1] + b0y) / 2, (a[2] + b1x) / 2, (a[3] + b1y) / 2];
}

const len = (l: Line): number => Math.hypot(l[2] - l[0], l[3] - l[1]);

/** One drawn line, on two sheets: parallel, and centred within 3 in. */
function sameLine(a: Line, b: Line): boolean {
  const cross =
    ((a[2] - a[0]) * (b[3] - b[1]) - (a[3] - a[1]) * (b[2] - b[0])) / (len(a) * len(b) || 1);
  return Math.abs(cross) < 0.1 && lineDist(midOf(a), midOf(b)) < 0.25;
}

/** Parallel lines in order across them — the order a flight is climbed in, one way or the other. */
function alongFlight(lines: Line[]): Line[] {
  const l = lines[0]!;
  const n: [number, number] = [-(l[3] - l[1]) / len(l), (l[2] - l[0]) / len(l)];
  const at = (q: Line): number => midOf(q)[0] * n[0] + midOf(q)[1] * n[1];
  return [...lines].sort((p, q) => at(p) - at(q));
}

/**
 * A stair assembled from what a section says about it.
 *
 * Every drawn line is a RISER here — the fact is what establishes that — so a
 * flight of n lines is n-1 treads plus the riser onto whatever is above it, and
 * a turning step is a flight of two lines: one tread. The chain starts at
 * `foot` and follows head to nearest foot, because on a stair that turns twice
 * the top flight finishes directly over the bottom step and a nearest-pair
 * matcher closes the loop the wrong way round.
 */
export function factStair(
  fact: StairFactInput,
  runs: { level: string; lines: Line[] }[],
  levelElevation: Record<string, number>,
): AssembledStair[] {
  // The same flight drawn on both sheets is one flight; keep the longer drawing.
  const kept: { lines: Line[]; sheets: Set<string> }[] = [];
  for (const r of runs) {
    const as = (lines: Line[]): Flight => ({
      level: r.level,
      treads: lines,
      onBothSheets: false,
      descends: false,
      labelled: false,
    });
    const dup = kept.find((k) => sameFlight(as(k.lines), as(r.lines)));
    /*
     * A straight flight each sheet shows only PART of: the east site stair is
     * lines 1-10 on A101 and 8-15 on A102. Sharing two lines is too little for
     * `sameFlight`, and chaining the halves stacked those two risers twice, so
     * the drawn lines are pooled instead and each kept once.
     */
    const overlap = dup
      ? undefined
      : kept.find((k) => r.lines.some((p) => k.lines.some((q) => sameLine(p, q))));
    if (dup) {
      dup.sheets.add(r.level);
      if (r.lines.length > dup.lines.length) dup.lines = r.lines;
    } else if (overlap) {
      overlap.sheets.add(r.level);
      overlap.lines = alongFlight([
        ...overlap.lines,
        ...r.lines.filter((p) => !overlap.lines.some((q) => sameLine(p, q))),
      ]);
    } else kept.push({ lines: r.lines, sheets: new Set([r.level]) });
  }
  if (kept.length === 0)
    throw new Error(`stair fact ${fact.stairId}: no drawn lines inside its outline`);

  // Chain from the foot, turning each flight to face the way it is climbed.
  const facing = (lines: Line[], from: [number, number]): Line[] =>
    lineDist(midOf(lines[lines.length - 1]!), from) < lineDist(midOf(lines[0]!), from)
      ? [...lines].reverse()
      : lines;
  const nearestEnd = (k: { lines: Line[] }, p: [number, number]): number =>
    Math.min(lineDist(midOf(k.lines[0]!), p), lineDist(midOf(k.lines[k.lines.length - 1]!), p));
  const pool = [...kept];
  const chain: { lines: Line[]; sheets: Set<string> }[] = [];
  let from = fact.foot;
  while (pool.length > 0) {
    pool.sort((p, q) => nearestEnd(p, from) - nearestEnd(q, from));
    const next = pool.shift()!;
    if (chain.length > 0 && nearestEnd(next, from) > LANDING_REACH_FT) {
      throw new Error(
        `stair fact ${fact.stairId}: a flight is ${nearestEnd(next, from).toFixed(1)} ft from the last — not one stair`,
      );
    }
    const lines = facing(next.lines, from);
    chain.push({ lines, sheets: next.sheets });
    from = midOf(lines[lines.length - 1]!);
  }

  const total = chain.reduce((n, f) => n + f.lines.length, 0);
  if (fact.risers !== undefined && fact.risers !== total) {
    throw new Error(
      `stair fact ${fact.stairId}: the section states ${fact.risers} risers but the plans draw ${total} lines`,
    );
  }
  const riseFt = (fact.topFt - fact.bottomFt) / total;
  const lowest = Object.entries(levelElevation).sort((a, b) => a[1] - b[1])[0]?.[0];

  const out: AssembledStair[] = [];
  let below = 0;
  for (const f of chain) {
    const treads: Line[] = [];
    for (let i = 0; i + 1 < f.lines.length; i++)
      treads.push(treadBetween(f.lines[i]!, f.lines[i + 1]!));
    out.push({
      id: "",
      stairId: fact.stairId,
      level: fact.level,
      baseOffsetFt: Number((fact.bottomFt + below * riseFt).toFixed(4)),
      riseFt: Number(riseFt.toFixed(4)),
      treads,
      spansLevels: fact.spansLevels,
      ...(treads.length === 1 ? { goingFt: lineDist(midOf(f.lines[0]!), midOf(f.lines[1]!)) } : {}),
      ...(fact.spansLevels && f.sheets.size === 1 && f.sheets.has(lowest ?? "")
        ? { coveredAbove: true }
        : {}),
      risers: f.lines,
    });
    below += f.lines.length;
  }
  return out;
}

/** The plain reading: every line a tread, one extra riser per flight. */
function assemblePlain(
  perSheet: { level: string; runs: StairRun[]; labels: DirectionLabel[] }[],
  levelElevation: Record<string, number>,
  floorToFloorFt: number,
): AssembledStair[] {
  // 1. Orient every run to climb, and flatten.
  let flights: Flight[] = [];
  for (const sheet of perSheet) {
    const owned = ownLabels(sheet.runs, sheet.labels);
    for (const [i, run] of sheet.runs.entries()) {
      const oriented = orientToClimb(run.treads, owned[i]!);
      flights.push({
        level: sheet.level,
        treads: oriented.treads,
        descends: oriented.descends,
        labelled: oriented.labelled,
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
      /*
       * Keep whichever sheet shows MORE of the flight — a sheet cut at its own
       * floor shows only part of it — but NOT at the cost of a known direction.
       *
       * The main stair is labelled UP once, on A101, which shows 5 treads of
       * its lower flight; A102 shows all 7 but carries no label there. Taking
       * A102's geometry wholesale discarded the only statement of which way
       * that stair runs, and the flight reverted to the order it happened to be
       * drawn in, which is backwards. So the longer geometry is adopted and
       * then turned to agree with the labelled direction.
       */
      if (f.treads.length > dup.treads.length) {
        const keepDirection = dup.labelled && !f.labelled;
        let treads = f.treads;
        if (keepDirection) {
          const travel = (rows: typeof treads): [number, number] => {
            const a = midOf(rows[0]!);
            const b = midOf(rows[rows.length - 1]!);
            return [b[0] - a[0], b[1] - a[1]];
          };
          const [dx, dy] = travel(dup.treads);
          const [fx, fy] = travel(treads);
          if (dx * fx + dy * fy < 0) treads = [...treads].reverse();
        }
        dup.treads = treads;
        if (!keepDirection) dup.descends = f.descends;
        dup.labelled = dup.labelled || f.labelled;
      }
      // Measure from the LOWER floor either way: that is the one you stand on.
      if ((levelElevation[f.level] ?? 0) < (levelElevation[dup.level] ?? 0)) dup.level = f.level;
      continue;
    }
    kept.push(f);
  }
  flights = kept;

  /*
   * 3. Chain flights into stairs by MATCHING, not by proximity alone.
   *
   * A flight has at most one flight below it and at most one above it. That
   * constraint is what separates a landing from a coincidence: the main stair's
   * upper flight sits 4.2 ft from its own lower flight and 6.4 ft from the top
   * of an unrelated stair, and taking the shortest link first claims the right
   * one and leaves the wrong one with nowhere to go. Both flights are oriented
   * bottom-first by `orientToClimb`, so head and foot are already known.
   */
  const foot = (f: Flight): [number, number] => midOf(f.treads[0]!);
  const head = (f: Flight): [number, number] => midOf(f.treads[f.treads.length - 1]!);
  const parent = flights.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i]!)));
  const union = (i: number, j: number): void => {
    parent[find(i)] = find(j);
  };

  const links: { i: number; j: number; d: number }[] = [];
  for (let i = 0; i < flights.length; i++) {
    for (let j = 0; j < flights.length; j++) {
      if (i === j) continue;
      const h = head(flights[i]!);
      const t = foot(flights[j]!);
      const d = Math.hypot(h[0] - t[0], h[1] - t[1]);
      if (d < LANDING_REACH_FT) links.push({ i, j, d });
    }
  }
  links.sort((a, b) => a.d - b.d);

  const hasAbove = new Set<number>();
  const hasBelow = new Set<number>();
  for (const l of links) {
    if (hasAbove.has(l.i) || hasBelow.has(l.j)) continue;
    // Would close a loop: the two are already one stair.
    if (find(l.i) === find(l.j)) continue;
    hasAbove.add(l.i);
    hasBelow.add(l.j);
    union(l.i, l.j);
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
    const remaining = [...group];
    const chain: Flight[] = [];
    let current =
      remaining.find(
        (f) =>
          !remaining.some(
            (o) => o !== f && Math.hypot(...sub(foot(f), head(o))) < LANDING_REACH_FT,
          ),
      ) ?? remaining[0]!;
    while (current) {
      chain.push(current);
      remaining.splice(remaining.indexOf(current), 1);
      const h = head(current);
      current =
        remaining.find((f) => Math.hypot(...sub(foot(f), h)) < LANDING_REACH_FT) ?? remaining[0]!;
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

/**
 * Join railing runs that are one rail, and drop the ones that are nothing.
 *
 * `extractRailings` pairs the two drawn faces of a rail into a centreline, one
 * pair at a time. It never looks along the rail, so a guard drawn as three
 * lengths of line comes out as three railings — and the renderer then gives
 * each one its own posts at both ends, so a continuous run gets a clump of
 * posts wherever the draughtsman lifted the pen. On the east stairwell one rail
 * was split at (-516.9, 290.6) and (-517.0, 290.6): a tenth of a foot apart,
 * collinear, and drawn with six posts where four belong.
 *
 * The extraction also emits junk that survives only because the renderer
 * guards against it: 18 of 75 railings had ZERO length, and two were exact
 * duplicates of another run, which draws the same rail twice in the same place.
 *
 * Three passes, in order:
 *   1. drop anything shorter than `minFt` — a 2 in rail is a pen twitch
 *   2. drop duplicates, comparing endpoints in either direction
 *   3. join runs whose ends nearly meet and whose bearings agree
 *
 * Called per sheet, so per level, because that is how extraction runs — two
 * rails on different floors can never be one run.
 *
 * ⚠️ The bearing test is what keeps a switchback intact. Two flights meeting at
 * a landing have rails whose ends touch but which turn through 90 or 180
 * degrees; joining those would draw a rail straight through the landing. The
 * joined span is re-checked against both parts' bearings, so a pair that meets
 * at an angle is left alone.
 */
export function joinRailings(
  rails: readonly Railing[],
  opts: { minFt?: number; gapFt?: number; bearingDeg?: number } = {},
): { joined: Railing[]; dropped: number; merged: number } {
  const minFt = opts.minFt ?? 0.5;
  const gapFt = opts.gapFt ?? 0.6;
  const bearingDeg = opts.bearingDeg ?? 4;

  const lenOf = (r: Railing): number => Math.hypot(r.b[0] - r.a[0], r.b[1] - r.a[1]);
  const bearOf = (r: Railing): number => {
    const d = (Math.atan2(r.b[1] - r.a[1], r.b[0] - r.a[0]) * 180) / Math.PI;
    return ((d % 180) + 180) % 180;
  };
  const gap = (a: number, b: number): number => {
    const d = Math.abs(a - b) % 180;
    return Math.min(d, 180 - d);
  };

  const before = rails.length;

  // 1. Anything with no length.
  let work = rails.filter((r) => lenOf(r) >= minFt);

  // 2. Duplicates, either direction.
  const seen = new Set<string>();
  work = work.filter((r) => {
    const p = (q: readonly [number, number]): string => `${q[0].toFixed(2)},${q[1].toFixed(2)}`;
    const k = [p(r.a), p(r.b)].sort().join("|");
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });

  // 3. Join, repeatedly, until nothing more will.
  const list = work.map((r) => ({
    ...r,
    a: [...r.a] as [number, number],
    b: [...r.b] as [number, number],
  }));
  let merged = 0;
  let changed = true;
  while (changed) {
    changed = false;
    outer: for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const p = list[i]!;
        const q = list[j]!;
        if (gap(bearOf(p), bearOf(q)) > bearingDeg) continue;

        // Which ends meet? Try all four pairings.
        const ends: [
          readonly [number, number],
          readonly [number, number],
          [number, number],
          [number, number],
        ][] = [
          [p.a, q.a, p.b, q.b],
          [p.a, q.b, p.b, q.a],
          [p.b, q.a, p.a, q.b],
          [p.b, q.b, p.a, q.a],
        ];
        for (const [pe, qe, pFar, qFar] of ends) {
          if (Math.hypot(pe[0] - qe[0], pe[1] - qe[1]) > gapFt) continue;
          // The joined span must run the same way as both parts, or the two
          // rails meet at a corner and belong apart.
          const span: Railing = { a: pFar, b: qFar };
          if (lenOf(span) < 1e-6) continue;
          if (gap(bearOf(span), bearOf(p)) > bearingDeg) continue;
          if (gap(bearOf(span), bearOf(q)) > bearingDeg) continue;
          list[i] = { ...span };
          list.splice(j, 1);
          merged++;
          changed = true;
          break outer;
        }
      }
    }
  }

  return { joined: list, dropped: before - work.length, merged };
}
