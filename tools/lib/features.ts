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

/**
 * Which way does this run travel, and how far does each tread rise?
 *
 * Direction: the nearest UP/DN label marks the end you START from — "UP" sits
 * at the bottom of a climb, "DN" at the top of a descent. So the run's treads
 * are ordered from that end.
 *
 * Rise: where a run has enough treads to plausibly connect the two floors, the
 * rise is DERIVED — floor-to-floor divided by the riser count, so the top tread
 * lands exactly on the upper floor. Otherwise (short exterior steps down to
 * grade, where the drop is not in the drawing) it falls back to 7.5", the
 * ordinary riser height and just under the 2021 IRC maximum of 7.75".
 */
export function resolveRun(
  run: StairRun,
  labels: DirectionLabel[],
  floorToFloorFt: number,
): { direction: "up" | "down"; riseFt: number; treads: StairRun["treads"] } {
  const first = run.treads[0]!;
  const last = run.treads[run.treads.length - 1]!;
  const mid = (t: [number, number, number, number]): [number, number] => [
    (t[0] + t[2]) / 2,
    (t[1] + t[3]) / 2,
  ];
  const a = mid(first);
  const b = mid(last);

  let best: DirectionLabel | null = null;
  let bestD = 14; // labels sit within a few feet of the run they annotate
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

  // Order the treads so the run always climbs from treads[0].
  let treads = run.treads;
  if (best) {
    const startIsFirst = best.word === "up" ? atFirst : !atFirst;
    if (!startIsFirst) treads = [...run.treads].reverse();
  }

  const risers = treads.length + 1;
  const derived = floorToFloorFt / risers;
  const STANDARD_RISER_FT = 7.5 / 12;
  // Accept the derived rise only when it lands in the range a real stair uses.
  const riseFt = derived >= 6 / 12 && derived <= 7.75 / 12 ? derived : STANDARD_RISER_FT;

  return { direction: best?.word === "down" ? "down" : "up", riseFt, treads };
}
