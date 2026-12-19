/**
 * Build src/model/house.model.json from the DWG/DXF plan set.
 *
 * This replaces the PDF pipeline (tools/01-04), which is retired. The DWG is a
 * better source in every way that matters — see agent-docs/extraction.md.
 *
 *   pnpm model:build [--force]
 *
 * Prerequisite: DWG -> DXF, once:
 *   brew install libredwg
 *   pnpm dxf:convert
 */
import { writeFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { readDxf, segmentsOnLayers, clipToExtent, extentOf, toFeet, type Seg } from "./lib/dxf.ts";
import {
  detectFrames,
  detectWalls,
  joinCorners,
  closeGaps,
  closeJogs,
  dangling,
  type Wall,
} from "./lib/dxf-walls.ts";
import {
  buildSlab,
  buildDifference,
  buildRooms,
  subtractRects,
  intersectRects,
  unionRects,
  fillRectHoles,
  remeshRects,
  dropSlivers,
  type SlabRect,
} from "./lib/slab.ts";
import { assignWallIds, assertPlanIsWest, isLegacyWallId } from "../src/model/wallId.ts";
import {
  readPlacements,
  attachOpenings,
  openingSeals,
  fallbackSeals,
  reoffsetOpenings,
  wallsForGlazedRuns,
  wallsForOrphanDoors,
  typeId,
  type Placement,
} from "./lib/openings.ts";
import {
  extractRailings,
  joinRailings,
  extractStairs,
  assembleStairs,
  factStair,
  type DirectionLabel,
  type StairRun,
} from "./lib/features.ts";
import { DOORS, WINDOWS, ROOMS, parseFeetInches } from "./data/a501-schedules.ts";
import { CLERESTORY } from "./data/clerestory.ts";
import { UNDRAWN_DOORS } from "./data/undrawn-doors.ts";
import { STAIR_FACTS } from "./data/stair-facts.ts";
import { LANDING_PADS } from "./data/landing-pads.ts";
import { DECK_CLEARINGS } from "./data/deck-clearings.ts";
import { AS_BUILT } from "./data/as-built.ts";

/**
 * Landing pads: the ones the sheets state, then the half-turn landings of
 * stairs rebuilt as built, at the top of the flight they follow.
 */
const PADS = [
  ...LANDING_PADS,
  ...AS_BUILT.flatMap((change) => {
    const st = change.stair;
    if (!st?.landing) return [];
    const fact = STAIR_FACTS.find((f) => f.stairId === st.stairId);
    if (!fact) throw new Error(`as built ${change.id}: no stair fact for ${st.stairId}`);
    const total = st.flights.reduce((n, f) => n + f.risers.length, 0);
    const below = st.flights
      .slice(0, st.landing.afterFlight + 1)
      .reduce((n, f) => n + f.risers.length, 0);
    return [
      {
        id: `PAD-${st.stairId}`,
        level: fact.level,
        outline: st.landing.outline,
        offsetFt: Number(
          (fact.bottomFt + (below * (fact.topFt - fact.bottomFt)) / total).toFixed(4),
        ),
        because: `As built (${change.id}): ${change.because}`,
      },
    ];
  }),
];
import { ELEVATION_SILLS, elevationSill } from "./data/elevation-sills.ts";
import { registerRcp, ceilingCallouts, assignCeilings } from "./lib/rcp.ts";
import { readDimensions, type PlanDimension } from "./lib/dimensions.ts";
import { buildDriveway } from "./lib/site.ts";
import { buildRoofPlanes, planeHeightAt } from "./lib/roof.ts";
import {
  ELEVATION_VIEWS,
  measureRoofPlanes,
  MIN_TOPMOST_FT,
  HEIGHT_TOLERANCE_FT,
} from "./lib/elevation.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, "out");
const MODEL_DIR = join(HERE, "..", "src", "model");
const MODEL_PATH = join(MODEL_DIR, "house.model.json");
const force = process.argv.includes("--force");

/** Layers carrying wall faces. Everything else on the sheet is ignored. */
const WALL_LAYERS = new Set(["A-WALL", "I-WALL", "S-FNDN"]);

/**
 * Layers rasterised for the floor slab. Doors and glazing are INCLUDED so their
 * openings are sealed — a slab wants a solid outline. S-FNDN is EXCLUDED: it
 * carries footings that project well beyond the walls and inflated the traced
 * area by ~20%.
 */
const SLAB_LAYERS = new Set(["A-WALL", "I-WALL", "A-DOOR", "A-DOOR-FRAM", "A-GLAZ"]);

/** Edges that bound exterior floor: deck perimeters and their guardrails. */
const DECK_LAYERS = new Set(["A-FLOR", "A-FLOR-HRAL", "A-FLOR-HRAL-MBND"]);

/**
 * Top of the roof above the second-floor datum, DERIVED:
 *   11'-0"    highest L2 ceiling tagged on A402
 * + 11 7/8"   TJI/210 rafter depth, from the structural general notes
 * = 11.99 ft
 *
 * This is the TYPICAL plane only. A201's "T.O. ROOF 23'-8 7/8"" is the top of
 * the tall vaulted mass; the step up to it is applied below, per wall, from the
 * openings that prove a flat ceiling cannot be right.
 */
const ROOF_TOP_FT = 11 + 11.875 / 12;
const ROOF_THICKNESS_FT = 11.875 / 12;

/**
 * Site retaining walls, from A002.
 *
 * The site plan states these directly: "36" MIN. HEIGHT CONCRETE RETAINING
 * WALL", "42" MIN. HEIGHT CONCRETE RETAINING WALL", and a "3'-0" HIGH
 * REINFORCED FENCE ON CONCRETE RETAINING" wall. They are drawn on A101/A102
 * like any other wall, so without this they stood a full storey tall — most
 * visibly around the garage and the east stairs.
 *
 * 36" is used because it is the stated minimum and covers most of the run. A002
 * also calls for 42" in places, but never says which stretch is which, so
 * picking per-wall would be invention.
 */
const RETAINING_WALL_FT = 3;

const SHEETS = [
  { file: "a101", level: "L1" },
  { file: "a102", level: "L2" },
];

const loaded = SHEETS.map((s) => {
  const p = join(OUT, `${s.file}.dxf`);
  if (!existsSync(p)) {
    throw new Error(`missing ${p} — run 'pnpm dxf:convert' first`);
  }
  const ents = readDxf(p);
  // Walls are all genuine model geometry, so their extent defines where the
  // building is. Everything else is clipped to it, which removes the door and
  // window symbol blocks authored at the origin ~550 ft away.
  const segs = segmentsOnLayers(ents, WALL_LAYERS);
  const ext = extentOf(segs, 40);
  const clip = (layers: Set<string>): Seg[] => {
    const raw = segmentsOnLayers(ents, layers);
    return ext ? clipToExtent(raw, ext) : raw;
  };
  return { ...s, ents, ext, segs, slabSegs: clip(SLAB_LAYERS), clip };
});

/**
 * Detect frames ONCE across both levels.
 *
 * Per-sheet detection would let the two levels disagree by a fraction of a
 * degree, and that error compounds across a 70 ft building into walls that no
 * longer stack. The DWG places both levels in the same model space, so pooling
 * the segments is both valid and more robust.
 */
const allSegs: Seg[] = loaded.flatMap((l) => l.segs);
const frames = detectFrames(allSegs, 3);

console.log("frames (pooled across both levels):");
for (const f of frames) {
  console.log(
    `   ${f.id.padEnd(6)} ${f.rotationDeg.toFixed(3)} deg   aligned ${f.alignedLengthFt.toFixed(0)} ft`,
  );
}

const slabs: Record<string, SlabRect[]> = {};
const decks: Record<string, SlabRect[]> = {};
const railings: { level: string; a: [number, number]; b: [number, number] }[] = [];
/**
 * Stairs are assembled ACROSS both sheets after the loop, not per sheet.
 *
 * A stair is not a per-sheet object: the main flight is drawn partly on A101
 * and partly on A102, and exterior steps are drawn on both. Heighting a run
 * using only its own sheet is what left every stair short of the floor above.
 */
const stairSheets: { level: string; runs: StairRun[]; labels: DirectionLabel[] }[] = [];

/** L2 elevation minus L1 elevation, from A301. Used to derive stair risers. */
const FLOOR_TO_FLOOR_FT = 11;

/** Level datums from A301's A-FLOR-LEVL lines: -11, 0, and T.O. ROOF 23.738. */
const LEVELS = [
  { id: "L1", name: "First Level", elevation: -11.0, conditionedSF: 1755 },
  { id: "L2", name: "Second Level", elevation: 0.0, conditionedSF: 1245 },
] as const;

const roofPlanes: {
  id: string;
  level: string;
  topFt: number;
  thicknessFt: number;
  gradient: [number, number];
  originAt: [number, number];
  tower: boolean;
  rects: SlabRect[];
}[] = [];

const dimensions: (PlanDimension & { level: string })[] = [];

for (const { level, slabSegs, ents, clip, ext } of loaded) {
  const slab = buildSlab(slabSegs);

  // The architect's own dimensions. `ext` already carries a 40 ft margin, which
  // is needed: dimension strings are drawn OUTSIDE the walls, so a tight clip
  // would discard every one of them.
  const dims = readDimensions(ents, ext);
  for (const d of dims) dimensions.push({ ...d, level });
  slabs[level] = slab.rects;

  // The deck is bounded by floor edges and guardrails rather than walls, so it
  // is what encloses floor MINUS the building itself.
  const deckBounds = clip(DECK_LAYERS);
  const deck = buildDifference([...slabSegs, ...deckBounds], slabSegs);
  // Slab and deck share an elevation, so any overlap is two coplanar faces
  // fighting for the depth buffer. They come from separate rasterisations whose
  // edges disagree by a cell, which left 6 SF of shimmer on L1.
  decks[level] = remeshRects(subtractRects(deck.rects, slab.rects));

  /*
   * Railings, joined into runs.
   *
   * `extractRailings` pairs the two drawn faces of a rail one pair at a time
   * and never looks along it, so a guard drawn as three lengths of line came
   * out as three railings — and the renderer gives each its own posts at both
   * ends, so a continuous rail got a clump of posts wherever the draughtsman
   * lifted the pen. It also emitted a lot that drew nothing: on the east
   * stairwell, 18 of 75 railings had zero length and 20 were exact duplicates
   * of another run, which draws the same rail twice in the same place.
   */
  {
    const raw = extractRailings(clip(new Set(["A-FLOR-HRAL"])));
    const { joined, dropped, merged } = joinRailings(raw);
    if (dropped > 0 || merged > 0) {
      console.log(
        `   ${level} railings: ${raw.length} runs -> ${joined.length}` +
          ` (${dropped} drew nothing or were duplicates, ${merged} joined into their neighbour)`,
      );
    }
    for (const r of joined) {
      railings.push({
        level,
        a: [Number(r.a[0].toFixed(3)), Number(r.a[1].toFixed(3))],
        b: [Number(r.b[0].toFixed(3)), Number(r.b[1].toFixed(3))],
      });
    }
  }

  const labels: DirectionLabel[] = [];
  for (const e of ents) {
    if (e.type !== "MTEXT" && e.type !== "TEXT") continue;
    if (e.layer !== "S-STRS-IDEN") continue;
    const at = e.at ?? e.a;
    const t = (e.text ?? "").trim().toUpperCase();
    if (!at || (t !== "UP" && t !== "DN" && t !== "DOWN")) continue;
    labels.push({ word: t === "UP" ? "up" : "down", at: [toFeet(at[0]), toFeet(at[1])] });
  }

  // Two lines kept: a turning step is a run of two. `assembleStairs` still
  // drops them everywhere a stair fact does not claim them.
  const runs = extractStairs(clip(new Set(["S-STRS"])), 2);
  stairSheets.push({ level, runs, labels });

  // The roof is drawn once, on A103, so build it from the upper level only.
  if (level === "L2") {
    const roofEnts = readDxf(join(OUT, "a103.dxf"));
    const planes = buildRoofPlanes(roofEnts, ext, { eaveFt: ROOF_TOP_FT });
    for (const pl of planes) {
      roofPlanes.push({
        id: pl.id,
        level,
        topFt: Number(pl.topFt.toFixed(4)),
        thicknessFt: Number(ROOF_THICKNESS_FT.toFixed(4)),
        gradient: [Number(pl.gradient[0].toFixed(6)), Number(pl.gradient[1].toFixed(6))],
        originAt: [Number(pl.originAt[0].toFixed(3)), Number(pl.originAt[1].toFixed(3))],
        tower: pl.tower,
        rects: pl.rects,
      });
      let lo = Infinity;
      let hi = -Infinity;
      for (const [rx, ry, rw, rh] of pl.rects) {
        for (const c of [
          [rx, ry],
          [rx + rw, ry],
          [rx, ry + rh],
          [rx + rw, ry + rh],
        ] as [number, number][]) {
          const z = planeHeightAt(pl, c);
          lo = Math.min(lo, z);
          hi = Math.max(hi, z);
        }
      }
      console.log(
        `   roof ${pl.id}: ${pl.areaSF.toFixed(0).padStart(4)} SF  ` +
          `${lo.toFixed(2)} .. ${hi.toFixed(2)} ft  slope 1:12` +
          (pl.tower ? "   [TOWER over the stairwell]" : ""),
      );
    }
  }

  console.log(
    `   ${level}: slab ${slab.areaSF.toFixed(0)} SF, deck ${deck.areaSF.toFixed(0)} SF, ` +
      `${railings.filter((x) => x.level === level).length} railings, ${runs.length} stair runs, ` +
      `${dims.length} plan dimensions`,
  );
}

/**
 * Assemble the stairs now that both sheets have been read.
 *
 * Per-sheet heighting was the bug: the main stair is 10 treads on A101 and 7 on
 * A102, and neither half alone divides 11 ft into a plausible riser, so both
 * fell back to 7.5" and stopped well short of the floor above. Together they
 * are 18 risers over 11 ft — 7 5/16", a textbook residential stair.
 */
const assembled = (() => {
  const elevations = Object.fromEntries(LEVELS.map((l) => [l.id, l.elevation]));
  let out = assembleStairs(stairSheets, elevations, FLOOR_TO_FLOOR_FT, STAIR_FACTS);
  /*
   * A stair the builder rebuilt: its flights come from as-built riser lines
   * instead of the plans, heighted by the same fact, in the same place in the
   * list. Flight ids are positional, so they are renumbered after.
   */
  for (const change of AS_BUILT) {
    if (!change.stair) continue;
    const { stairId, flights } = change.stair;
    const fact = STAIR_FACTS.find((f) => f.stairId === stairId);
    if (!fact) throw new Error(`as built ${change.id}: no stair fact for ${stairId}`);
    const first = flights[0]!.risers[0]!;
    const foot: [number, number] = [(first[0] + first[2]) / 2, (first[1] + first[3]) / 2];
    const built = factStair(
      { ...fact, foot },
      flights.map((f) => ({ level: fact.level, lines: f.risers })),
      elevations,
    );
    if (built.length !== flights.length) {
      throw new Error(
        `as built ${change.id}: ${flights.length} flights given, ${built.length} assembled`,
      );
    }
    const at = out.findIndex((f) => f.stairId === stairId);
    if (at < 0) throw new Error(`as built ${change.id}: ${stairId} is not in the plain reading`);
    const rebuilt = built.map((f, i) => {
      const { coveredAbove: _drawn, ...rest } = f;
      return flights[i]!.coveredAbove ? { ...rest, coveredAbove: true } : rest;
    });
    out = [...out.slice(0, at), ...rebuilt, ...out.slice(at).filter((f) => f.stairId !== stairId)];
    console.log(
      `   as built (${change.id}): ${stairId} rebuilt, ${flights.map((f) => f.risers.length).join(" + ")} risers`,
    );
  }
  return out.map((f, i) => ({ ...f, id: `ST-${i + 1}` }));
})();

for (const change of AS_BUILT) {
  for (const r of change.railings?.remove ?? []) {
    const hits = railings.filter(
      (x) =>
        x.level === r.level &&
        Math.hypot((x.a[0] + x.b[0]) / 2 - r.near[0], (x.a[1] + x.b[1]) / 2 - r.near[1]) <= 0.1,
    );
    if (hits.length !== 1) {
      throw new Error(
        `as built ${change.id}: ${hits.length} ${r.level} railings at ${r.near.join(",")}, expected one`,
      );
    }
    railings.splice(railings.indexOf(hits[0]!), 1);
  }
  for (const r of change.railings?.add ?? []) railings.push({ level: r.level, a: r.a, b: r.b });
}

const stairs = assembled.map((a) => ({
  id: a.id,
  stairId: a.stairId,
  level: a.level,
  baseOffsetFt: Number(a.baseOffsetFt.toFixed(4)),
  riseFt: Number(a.riseFt.toFixed(4)),
  spansLevels: a.spansLevels,
  treads: a.treads.map(
    (t) => t.map((v) => Number(v.toFixed(3))) as [number, number, number, number],
  ),
  // Only where set, so stairs without a fact emit exactly what they did.
  ...(a.goingFt !== undefined ? { goingFt: Number(a.goingFt.toFixed(4)) } : {}),
  ...(a.coveredAbove ? { coveredAbove: true } : {}),
}));

/*
 * A rail along a site stair belongs to the floor that stair is measured from.
 * A102 draws the top of S2's west handrail the way it draws S2's walls, so it
 * was placed on L2 and stood flat at 0 ft over a flight that tops out at -4.29.
 */
{
  const near = (p: [number, number], t: [number, number, number, number]): number => {
    const l2 = (t[2] - t[0]) ** 2 + (t[3] - t[1]) ** 2 || 1;
    const u = Math.max(
      0,
      Math.min(1, ((p[0] - t[0]) * (t[2] - t[0]) + (p[1] - t[1]) * (t[3] - t[1])) / l2),
    );
    return Math.hypot(p[0] - (t[0] + u * (t[2] - t[0])), p[1] - (t[1] + u * (t[3] - t[1])));
  };
  const site = stairs.filter(
    (st) => !st.spansLevels && STAIR_FACTS.some((f) => f.stairId === st.stairId),
  );
  for (const r of railings) {
    const st = site.find(
      (s) => s.level !== r.level && [r.a, r.b].every((p) => s.treads.some((t) => near(p, t) <= 1)),
    );
    if (!st) continue;
    console.log(
      `   railing on ${r.level} along ${st.stairId} moved to ${st.level}, the floor it is measured from`,
    );
    r.level = st.level;
  }
}

{
  const byStair = new Map<string, typeof stairs>();
  for (const f of stairs) {
    if (!byStair.has(f.stairId)) byStair.set(f.stairId, []);
    byStair.get(f.stairId)!.push(f);
  }
  console.log(`   stairs: ${byStair.size} from ${stairs.length} flights`);
  for (const [id, flights] of byStair) {
    const treads = flights.reduce((n, f) => n + f.treads.length, 0);
    // Each flight is its treads plus the riser onto whatever is above it.
    const last = flights[flights.length - 1]!;
    const rise =
      last.baseOffsetFt + (last.treads.length + 1) * last.riseFt - flights[0]!.baseOffsetFt;
    console.log(
      `      ${id}: ${flights.length} flight(s), ${treads} treads, riser ` +
        `${(flights[0]!.riseFt * 12).toFixed(2)}", total rise ${rise.toFixed(2)} ft` +
        (flights[0]!.spansLevels ? "  [spans levels]" : ""),
    );
    // A level-spanning stair whose derived riser falls outside what a person
    // can climb means the assembly missed a flight. Say so rather than shipping
    // a ladder.
    const inches = flights[0]!.riseFt * 12;
    if (flights[0]!.spansLevels && (inches < 6 || inches > 7.75)) {
      console.log(
        `      ! ${id} riser ${inches.toFixed(2)}" is outside 6-7.75" — a flight is probably missing`,
      );
    }
  }
}

function classify(w: Wall): string {
  const inches = w.thicknessFt * 12;
  if (w.foundation || inches >= 7.5) return "foundation";
  if (inches >= 5.5) return "exterior-2x6";
  return "interior-2x4";
}

/**
 * Window sill heights are not in the plan geometry — a floor plan has no
 * heights. Match each placed window to its A501 row by size and take the sill
 * from there. Where A501 says `<varies>` (types A and W) or no row matches, the
 * sill stays null and the wall is left unpunched: an unpunched wall is honest,
 * an invented sill is not.
 */
const A501_WINDOWS = WINDOWS.map((w) => ({
  mark: w.mark,
  wIn: Math.round(parseFeetInches(w.width) * 12),
  hIn: Math.round(parseFeetInches(w.height) * 12),
  sill: w.sill === null ? null : parseFeetInches(w.sill),
}));

const A501_DOORS = DOORS.map((d) => ({
  mark: d.mark,
  wIn: Math.round(parseFeetInches(d.width) * 12),
  hIn: Math.round(parseFeetInches(d.height) * 12),
}));

/**
 * Sill height, plus the A501 row this size corresponds to.
 *
 * The mark is a cross-check, not an identity: several doors share a size, so
 * this says "a door of these dimensions is scheduled", not "this is D105".
 */
/**
 * The sill and the A501 mark for a placement's size.
 *
 * ⚠️ The mark is recorded ONLY when the size identifies one schedule row.
 *
 * This used to take the first match, which made a guess look like a fact: 29 of
 * 63 placements carried a mark chosen by `.find()` from an ambiguous set, and
 * `D-32x84` matches THIRTEEN A501 rows — one exterior full-lite door and twelve
 * interior ones. The east entrance therefore reported itself as "D101B", which
 * is just the first of the thirteen. Seven door sizes are ambiguous that way
 * (13, 8, 3, 3, 3, 2 and 3 rows).
 *
 * It is the same rule `glazedDoor` already applies, and for the same reason:
 * "which schedule row is this" is not a question the schedule can answer from a
 * size alone, and the drawing carries no mark on the door blocks — the DWG has
 * no ATTRIB entities. A null mark says so; a first match does not.
 */
function sillFor(p: Placement): { sill: number | null; mark: string | null } {
  const wIn = Math.round(p.widthFt * 12);
  const hIn = Math.round(p.heightFt * 12);
  const only = <T extends { wIn: number; hIn: number }>(rows: T[]): T | null => {
    const hits = rows.filter((r) => r.wIn === wIn && r.hIn === hIn);
    return hits.length === 1 ? hits[0]! : null;
  };
  if (p.kind === "door") {
    return { sill: 0, mark: only(A501_DOORS)?.mark ?? null };
  }
  /*
   * For a window the SILL comes from the row too, so an ambiguous size would
   * make the sill a guess as well. No window size is ambiguous today — all 24
   * marks have distinct sizes — but the guard costs nothing and the failure it
   * prevents is a window at the wrong height, which looks entirely plausible.
   */
  const row = only(A501_WINDOWS);
  return { sill: row ? row.sill : null, mark: row?.mark ?? null };
}

interface OpeningSpec {
  kind: string;
  width: number;
  height: number;
  sill: number | null;
  type: string;
  exterior: boolean;
  /** Carry glass. Windows always do; a door only under `doorIsGlazed`. */
  glazed: boolean;
  a501Mark: string | null;
}
/**
 * The A501 door row for a size, ONLY when the size is unambiguous.
 *
 * This is the check that was missing, and its absence caused a real defect.
 * Openings are keyed by size, and `D-32x84` maps to THIRTEEN A501 marks — one
 * exterior full-lite door and twelve interior ones. So "does the schedule say
 * this size is glazed" is not a question the schedule can answer for it, and
 * glazing on that basis put glass across a dozen interior doorways.
 *
 * Four door sizes do map to exactly one row: D110 (double sliding glass), D201
 * (partial glazing), D202 (the 12 ft bi-fold) and D217A (the overhead). For
 * those the row IS the door, and can be trusted.
 */
function uniqueDoorRow(widthFt: number, heightFt: number): (typeof DOORS)[number] | null {
  const wIn = Math.round(widthFt * 12);
  const hIn = Math.round(heightFt * 12);
  const rows = DOORS.filter(
    (d) =>
      Math.round(parseFeetInches(d.width) * 12) === wIn &&
      Math.round(parseFeetInches(d.height) * 12) === hIn,
  );
  return rows.length === 1 ? rows[0]! : null;
}

/**
 * Should this door carry glass?
 *
 * Three conditions, all required. The size must identify ONE schedule row, that
 * row must be an EXTERIOR door, and either the row's type or the block's own
 * family name must say glass. The uniqueness test is what keeps this off the
 * interior doors; the exterior test is a second guard; and the block name is
 * allowed as evidence only once both hold — which is how the 12 ft bi-fold
 * qualifies, since A501 calls it "BI-FOLD EXTERIOR OUTSWING 4-PANEL" without
 * using the word glass while the block is "...Bi-Fold-Full_Glass-4-Panel...".
 *
 * The overhead garage door is the useful negative: unique and exterior, but
 * "INSULATED METAL OVERHEAD" with "no windows" in the block name, so no glass.
 */
function doorIsGlazed(p: Placement): boolean {
  if (p.kind !== "door") return false;
  const row = uniqueDoorRow(p.widthFt, p.heightFt);
  if (!row) return false;
  if (!/exterior/i.test(row.function ?? "")) return false;
  if (/no[_ ]?window/i.test(p.type)) return false;
  return /GLASS|LITE|GLAZ/i.test(row.type) || /GLASS|LITE|GLAZ/i.test(p.type);
}

const openings: Record<string, OpeningSpec> = {};
const noSill = new Set<string>();
const noA501 = new Set<string>();

/**
 * Flat ceiling height per level, from the reflected ceiling plans.
 *
 * L2 is 11'-0" — six callouts on A402 agree, and none dissents. L1 is untagged
 * on A401 and takes 11'-0" floor-to-floor less a ~2'-0" floor assembly.
 */
const LEVEL_CEILING_FT: Record<string, number> = { L1: 9.0, L2: 11.0 };

/**
 * An opening placed in a wall. `sill` overrides the size-keyed type's, and is
 * set only by the undrawn-door pass — see `OpeningRef.sill` in the schema.
 */
type Ref = { ref: string; offset: number; sill?: number };

/**
 * Framing above an opening head: a doubled 2x10 header plus its plate.
 * Structural general notes; used only as the clearance a wall must add above
 * its tallest opening.
 */
const HEADER_FT = 1.0;

/**
 * How tall this wall has to be.
 *
 * Normally the level's ceiling. But a wall must physically contain the openings
 * cut into it, and on this house one does not: window mark J is 2'-6" x 10'-0"
 * on a 3'-0" sill, so its head is at 13'-0" — two feet above the 11'-0" ceiling
 * A402 states for the flat-ceilinged rooms. Both sources for J agree exactly
 * (the DWG block name "Fixed - 30_ x 120_" and the hand-transcribed A501 row),
 * so the window is right and a uniform ceiling is wrong.
 *
 * That is the proof that the space is vaulted, and it needs no guesswork: the
 * sheet note "VAULTED CEILING TO MATCH ROOF SLOPE ABOVE" says such spaces
 * exist, and an opening taller than the flat ceiling identifies WHICH ones
 * without having to interpret a leader or a room tag.
 *
 * The height returned is the MINIMUM the drawing forces, not the true vault.
 * A201 shows the roof over that bay near 19-20 ft; assigning those heights back
 * to plan regions is not solved (see agent-docs/extraction.md), so this stops
 * at what is derivable and leaves the rest visibly conservative.
 */
function wallHeightFor(level: string, refs: Ref[]): number | null {
  const flat = LEVEL_CEILING_FT[level];
  if (flat === undefined) return null;
  let needed = 0;
  for (const r of refs) {
    const o = openings[r.ref];
    const sill = r.sill ?? o?.sill ?? null;
    if (!o || sill === null) continue;
    needed = Math.max(needed, sill + o.height + HEADER_FT);
  }
  /*
   * A wall cannot grow past the floor above it.
   *
   * Mark J's 13 ft head raises an L2 wall to 14 ft and that is right — nothing
   * sits on top of it, so the vault is the only thing the opening can be
   * telling us about. On a level with a storey above, the same arithmetic is
   * wrong: D101A opens off a landing 4.29 ft below L2, so its head is 13.37 ft
   * above L1's floor, and raising the L1 wall to hold it would push it 3.37 ft
   * up through L2's floor and duplicate the wall already standing there. The
   * part above the floor line belongs to the wall above, which is why the
   * opening is placed on both and each clamps its own portion.
   */
  const storey = storeyHeight(level);
  if (storey !== null) needed = Math.min(needed, storey);
  return needed > flat ? Number(needed.toFixed(4)) : null;
}

/** Floor-to-floor for a level, or null at the top where nothing sits above. */
function storeyHeight(level: string): number | null {
  const me = LEVELS.find((l) => l.id === level);
  if (!me) return null;
  const above = LEVELS.filter((l) => l.elevation > me.elevation).map(
    (l) => l.elevation - me.elevation,
  );
  return above.length > 0 ? Math.min(...above) : null;
}

/**
 * Retaining walls, identified by two independent signals agreeing.
 *
 * A wall qualifies only when it is BOTH outside the roof footprint and drawn on
 * the site plan's foundation/guardrail layers. On this model that is unanimous:
 * all 20 walls outside the roof appear on A002, and every one is `foundation`
 * kind — the two clusters being the east stairwells and the garage surround.
 *
 * Neither test alone is enough. Outside-the-roof alone would catch a deck wall;
 * on-the-site-plan alone would catch the building's own foundation, which A002
 * draws as context.
 */
const sitePath = join(OUT, "a002.dxf");
const siteSegs = existsSync(sitePath)
  ? segmentsOnLayers(readDxf(sitePath), new Set(["S-FNDN", "A-FLOR-HRAL"]))
  : [];
if (siteSegs.length === 0) {
  console.log("   ! a002.dxf not converted — retaining walls will stand full height");
}

const roofRects = roofPlanes.flatMap((r) => r.rects);

function isRetaining(mid: [number, number]): boolean {
  if (siteSegs.length === 0 || roofRects.length === 0) return false;
  const underRoof = roofRects.some(
    (r) =>
      mid[0] >= r[0] - 1 &&
      mid[0] <= r[0] + r[2] + 1 &&
      mid[1] >= r[1] - 1 &&
      mid[1] <= r[1] + r[3] + 1,
  );
  if (underRoof) return false;
  return siteSegs.some((s) => {
    const dx = s.b[0] - s.a[0];
    const dy = s.b[1] - s.a[1];
    const l2 = dx * dx + dy * dy;
    const t =
      l2 === 0
        ? 0
        : Math.max(0, Math.min(1, ((mid[0] - s.a[0]) * dx + (mid[1] - s.a[1]) * dy) / l2));
    return Math.hypot(mid[0] - (s.a[0] + t * dx), mid[1] - (s.a[1] + t * dy)) < 1.2;
  });
}

let retainingCount = 0;

const walls = loaded.flatMap(({ segs, level, ents }) => {
  const detected = detectWalls(segs, frames);
  const { placements, unparsed } = readPlacements(ents);
  /*
   * A fully glazed run has one drawn face, so pairing cannot find it — and the
   * opening then attaches to whatever wall WAS found nearby, which for the
   * living room's bi-fold was the kitchen wall 0.94 ft behind it.
   */
  const glazedRuns = wallsForGlazedRuns(segs, placements, detected, frames);
  for (const g of glazedRuns) {
    console.log(
      `   ${level}: wall for the glazed run at "${g.because.type.slice(0, 34)}" — ` +
        `${g.lengthFt.toFixed(2)} ft, ${(g.thicknessFt * 12).toFixed(1)}" thick ` +
        `(one drawn face, so pairing found nothing)`,
    );
  }
  /*
   * Interior doors whose wall pairing never found — a closet front is two jamb
   * stubs and a hole, and a hole has no linework to pair. A first pass finds
   * which doors landed nowhere; the wall each belongs to is then measured off
   * the drawing and the attach is redone with those walls in the set.
   *
   * This is not cosmetic. The missing wall, not the missing door, is what let
   * the room fill run between BATH 208 and the 2-car garage.
   */
  const firstPass = attachOpenings([...detected, ...glazedRuns], placements, frames);
  const orphan = wallsForOrphanDoors(segs, firstPass.unmatched, frames);
  for (const w of orphan.walls) {
    console.log(
      `   ${level}: wall for the orphan door "${w.because.type.slice(0, 34)}" — ` +
        `${w.lengthFt.toFixed(2)} ft, ${(w.thicknessFt * 12).toFixed(1)}" thick ` +
        `(measured between its two drawn faces)`,
    );
  }
  for (const s of orphan.skipped) {
    console.log(`   ${level}: no wall for "${s.placement.type.slice(0, 34)}" — ${s.reason}`);
  }
  const attached = attachOpenings(
    [...detected, ...glazedRuns, ...orphan.walls],
    placements,
    frames,
  );
  // Two passes: joinCorners handles the common perpendicular same-frame case,
  // closeGaps then reaches the collinear, long and cross-frame ones it cannot.
  const joined = joinCorners(attached.walls) as typeof attached.walls;
  /*
   * Then the jogs: two parallel walls stepped across each other have no corner
   * to extend into, so the short return between them has to be added.
   */
  const jogs = closeJogs(closeGaps(joined, frames), frames);
  const squared = [
    ...(jogs.walls as typeof attached.walls),
    ...jogs.returns.map((r) => ({ ...r, openings: [] }) as (typeof attached.walls)[number]),
  ];
  if (jogs.returns.length > 0) {
    console.log(
      `   ${level}: ${jogs.returns.length} corner return${jogs.returns.length === 1 ? "" : "s"} ` +
        `added where the facade steps (parallel walls, no crossing to extend into)`,
    );
  }
  /*
   * Offsets last: every pass above moves wall ends, so an offset measured
   * before them is stale by however far the near end grew.
   */
  const found = reoffsetOpenings(squared, frames);
  const d = dangling(found);

  console.log(
    `   ${level}: ${segs.length} face segments -> ${found.length} walls ` +
      `(>=3 ft: ${found.filter((w) => w.lengthFt >= 1.5).length}), ` +
      `dangling ${d.free}/${d.total}; ` +
      `openings ${attached.placed}/${placements.length} placed` +
      (unparsed.length ? `, ${unparsed.length} blocks without a parseable size` : ""),
  );

  /*
   * The orphans, said out loud.
   *
   * `attachOpenings` has always returned these and nothing ever read them, so
   * every build silently dropped a set of real doors. They are not a mystery:
   * an opening lands here when no detected wall runs the right way near it,
   * which for an interior door means THE WALL IT BELONGS TO WAS NEVER FOUND —
   * a closet front is two 3-inch jamb stubs either side of a 4 ft door, and
   * pairing needs 2 ft of overlap to make a wall out of a pair of faces.
   */
  for (const p of attached.unmatched) {
    const near = found
      .map((w) => {
        const f = frames.find((x) => x.id === w.frame);
        const rad = f ? (f.rotationDeg * Math.PI) / 180 : 0;
        const tp = (q: readonly [number, number]): [number, number] => [
          q[0] * Math.cos(rad) - q[1] * Math.sin(rad),
          q[0] * Math.sin(rad) + q[1] * Math.cos(rad),
        ];
        const a = tp(w.start);
        const b = tp(w.end);
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        const d = Math.abs(
          ((p.at[0] - a[0]) * -(b[1] - a[1]) + (p.at[1] - a[1]) * (b[0] - a[0])) / len,
        );
        return { w, d };
      })
      .sort((x, y) => x.d - y.d)[0];
    console.log(
      `   ! ${level} orphan opening: "${p.type.slice(0, 42)}" ` +
        `${p.widthFt.toFixed(2)}x${p.heightFt.toFixed(2)} ft at ` +
        `${p.at[0].toFixed(1)},${p.at[1].toFixed(1)} rot ${p.rotationDeg.toFixed(0)}` +
        (near ? ` — nearest wall ${near.d.toFixed(2)} ft away` : " — no wall at all"),
    );
  }

  return (
    found
      // Corner returns are legitimately short — see closeJogs.
      .filter((w) => w.lengthFt >= 1.5 || w.corner === true)
      .map((w, i) => {
        // Round the endpoints FIRST, then derive the length from them. Clamping
        // an offset against the unrounded length and rounding afterwards leaves
        // the opening a few thousandths past the wall end, which the schema's
        // overrun check then rejects -- correctly.
        const start: [number, number] = [
          Number(w.start[0].toFixed(4)),
          Number(w.start[1].toFixed(4)),
        ];
        const end: [number, number] = [Number(w.end[0].toFixed(4)), Number(w.end[1].toFixed(4))];
        const lengthFt = Math.hypot(end[0] - start[0], end[1] - start[1]);

        const fr = frames.find((f) => f.id === w.frame);
        const rad = fr ? (fr.rotationDeg * Math.PI) / 180 : 0;
        const toPlan = (p2: [number, number]): [number, number] => [
          p2[0] * Math.cos(rad) - p2[1] * Math.sin(rad),
          p2[0] * Math.sin(rad) + p2[1] * Math.cos(rad),
        ];
        const pa = toPlan(start);
        const pb = toPlan(end);
        const retaining = isRetaining([(pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2]);
        if (retaining) retainingCount++;

        const refs: Ref[] = [];
        for (const o of w.openings) {
          const id = typeId(o.placement);
          const { sill, mark } = sillFor(o.placement);
          if (!openings[id]) {
            openings[id] = {
              kind: o.placement.kind,
              width: Number(o.placement.widthFt.toFixed(4)),
              height: Number(o.placement.heightFt.toFixed(4)),
              sill: sill === null ? null : Number(sill.toFixed(4)),
              type: o.placement.type,
              /*
               * Only where the size names ONE schedule row. An ambiguous size
               * has both interior and exterior rows behind it, so the honest
               * answer is "not known from the schedule", which is what `false`
               * means here — the field is a cross-check, nothing renders from it.
               */
              exterior: /exterior/i.test(
                uniqueDoorRow(o.placement.widthFt, o.placement.heightFt)?.function ?? "",
              ),
              glazed: doorIsGlazed(o.placement),
              a501Mark: mark,
            };
            if (!mark) noA501.add(id);
            else if (o.placement.kind === "window" && sill === null) {
              noSill.add(`${id} (A501 ${mark}: sill varies)`);
            }
          }
          // Clamp: extension can leave an opening a hair past the wall end.
          const maxOffset = Math.max(0, lengthFt - o.placement.widthFt);
          const offset = Number(Math.min(o.offsetFt, maxOffset).toFixed(4));
          refs.push({ ref: id, offset: Math.min(offset, maxOffset) });
        }

        return {
          id: `W-${level}-${String(i + 1).padStart(3, "0")}`,
          level,
          frame: w.frame,
          start,
          end,
          thickness: Number(w.thicknessFt.toFixed(4)),
          kind: classify(w),
          corner: w.corner === true,
          // Set below, once the stairs are known.
          stairwell: false,
          height: retaining ? RETAINING_WALL_FT : wallHeightFor(level, refs),
          // Set below, once the roof planes are known.
          risesToRoof: false,
          openings: refs,
        };
      })
  );
});

/*
 * Site retaining walls: one wall per run, at the height its ground demands.
 *
 * The site work stands outside the building, so A101 and A102 both draw the
 * same concrete — and the extraction, reading each sheet as its own level, made
 * two 3 ft stubs out of every run: one from -11 to -8 and one from 0 to +3,
 * with 8 ft of nothing between them. A102 also splits runs differently from
 * A101, so matching them end to end missed half the cases.
 *
 * How tall a run is depends on what it retains, and A002 will not say — its
 * notes are "36" MIN. HEIGHT", "42" MIN. HEIGHT" and "RETAINING WALLS AS
 * REQUIRED AT WALK-OUT BASEMENT", none of them attached to a wall. But the
 * STAIRS say it, and not as a preference:
 *
 *   - a run alongside a stair that spans the levels AND passes under the roof is
 *     the side of a well. That stair is inside the building envelope, so the
 *     ground beside it has been cut away to the lower floor and something has
 *     to hold it: base at the lower floor, top 3 ft above the upper grade. That
 *     is the ADU stairwell under the garage — 21 of its 42 tread ends are under
 *     a roof plane.
 *   - a stair entirely OUTSIDE the roof is a path down a slope. The grade
 *     follows it, so the wall beside it is 3 ft above the local grade the whole
 *     way — A002's own minimum, and what Tommy confirmed for the east stair,
 *     which spans the levels but has 0 of 34 tread ends under any roof.
 *
 * Where the grade actually runs is not in the set at all: A002 says "FINAL SITE
 * GRADING - SEE ELEVATIONS" and carries no spot elevations, so a wall whose top
 * follows the grade cannot be modelled as anything but its stated minimum.
 */
{
  const planEnds = (w: (typeof walls)[number]): [[number, number], [number, number]] => {
    const f = frames.find((x) => x.id === w.frame);
    const rad = f ? (f.rotationDeg * Math.PI) / 180 : 0;
    const tp = (p2: readonly [number, number]): [number, number] => [
      p2[0] * Math.cos(rad) - p2[1] * Math.sin(rad),
      p2[0] * Math.sin(rad) + p2[1] * Math.cos(rad),
    ];
    return [tp(w.start), tp(w.end)];
  };

  const lowerId = LEVELS[0]!.id;
  const upperId = LEVELS[LEVELS.length - 1]!.id;
  const storeyFt = (LEVELS[LEVELS.length - 1]!.elevation ?? 0) - (LEVELS[0]!.elevation ?? 0);

  const underRoof = (q: readonly [number, number]): boolean =>
    roofRects.some(
      (r) =>
        q[0] >= r[0] - 0.5 &&
        q[0] <= r[0] + r[2] + 0.5 &&
        q[1] >= r[1] - 0.5 &&
        q[1] <= r[1] + r[3] + 0.5,
    );

  /**
   * Tread ends of stairs that both span the levels and run under the roof.
   *
   * Both halves matter: spanning makes it a full-storey descent, and running
   * under the roof makes it a well cut into the building rather than a path
   * down the hillside.
   */
  const wellStairs = stairs.filter(
    (st) =>
      st.spansLevels && st.treads.some((t) => underRoof([t[0], t[1]]) || underRoof([t[2], t[3]])),
  );
  const spanningTreads = wellStairs.flatMap((st) =>
    st.treads.flatMap((t): [number, number][] => [
      [t[0], t[1]],
      [t[2], t[3]],
    ]),
  );
  /** How close a run must be to such a stair to be its stairwell wall. */
  const WELL_REACH_FT = 1.5;

  /*
   * The east site stairs and the landing between them are the same kind of
   * wall from the other side: A301's "CAST-IN-PLACE CONCRETE STAIR RETAINING
   * WALL, MIN. HEIGHT 42" FROM TOE OF STAIR SLOPE", which Section 1 shows
   * standing 41.9" above S2's nosings. Kept at L2 as 3 ft stubs they stood on
   * nothing, 4.3 ft above the landing and 11 ft above S2's foot, with a 3 ft
   * gap where A101's copy had been dropped. A stair or landing a fact or pad
   * states is between the floors, so whatever runs beside it is raked like a
   * stairwell wall — even drawn on one sheet only.
   */
  const siteIds = new Set(STAIR_FACTS.filter((f) => !f.spansLevels).map((f) => f.stairId));
  const siteTreads = stairs
    .filter((st) => siteIds.has(st.stairId))
    .flatMap((st) =>
      st.treads.flatMap((t): [number, number][] => [
        [t[0], t[1]],
        [t[2], t[3]],
      ]),
    );
  const toSegment = (
    q: readonly [number, number],
    c: readonly [number, number],
    d: readonly [number, number],
  ): number => {
    const l2 = (d[0] - c[0]) ** 2 + (d[1] - c[1]) ** 2 || 1;
    const t = Math.max(
      0,
      Math.min(1, ((q[0] - c[0]) * (d[0] - c[0]) + (q[1] - c[1]) * (d[1] - c[1])) / l2),
    );
    return Math.hypot(q[0] - (c[0] + t * (d[0] - c[0])), q[1] - (c[1] + t * (d[1] - c[1])));
  };
  const siteKept = new Set<(typeof walls)[number]>();
  const besidePad = (o: (typeof walls)[number]): boolean => {
    const [c, d] = planEnds(o);
    const pts: [number, number][] = [c, d, [(c[0] + d[0]) / 2, (c[1] + d[1]) / 2]];
    return PADS.some((pad) =>
      pts.every((q) =>
        pad.outline.some(
          (a, i) => toSegment(q, a, pad.outline[(i + 1) % pad.outline.length]!) <= WELL_REACH_FT,
        ),
      ),
    );
  };

  const retaining = walls.filter((w) => w.height === RETAINING_WALL_FT);
  const seen = new Set<(typeof walls)[number]>();
  let merged = 0;
  let deepened = 0;

  for (const w of retaining) {
    if (seen.has(w)) continue;
    const [a, b] = planEnds(w);
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 1e-6) continue;
    const ux = (b[0] - a[0]) / len;
    const uy = (b[1] - a[1]) / len;

    // The whole run: everything collinear with this wall, on either level.
    const run = retaining.filter((o) => {
      if (seen.has(o) && o !== w) return false;
      const [c, d] = planEnds(o);
      const l = Math.hypot(d[0] - c[0], d[1] - c[1]);
      if (l < 1e-6) return false;
      const dot = Math.abs(((d[0] - c[0]) * ux + (d[1] - c[1]) * uy) / l);
      if (dot < 0.997) return false; // within ~4 degrees
      const perp = Math.abs((c[0] - a[0]) * -uy + (c[1] - a[1]) * ux);
      if (perp > 1) return false;
      const lo = Math.min(
        (c[0] - a[0]) * ux + (c[1] - a[1]) * uy,
        (d[0] - a[0]) * ux + (d[1] - a[1]) * uy,
      );
      const hi = Math.max(
        (c[0] - a[0]) * ux + (c[1] - a[1]) * uy,
        (d[0] - a[0]) * ux + (d[1] - a[1]) * uy,
      );
      return hi > -2 && lo < len + 2;
    });
    for (const o of run) seen.add(o);
    const site = run.some(
      (o) => besidePad(o) || siteTreads.some((q) => toSegment(q, ...planEnds(o)) <= WELL_REACH_FT),
    );
    if (run.length < 2 && !site) continue;

    const nearWell = run.some((o) => {
      const [c, d] = planEnds(o);
      const l = Math.hypot(d[0] - c[0], d[1] - c[1]) || 1;
      return spanningTreads.some((q) => {
        const t = Math.max(
          0,
          Math.min(1, ((q[0] - c[0]) * (d[0] - c[0]) + (q[1] - c[1]) * (d[1] - c[1])) / (l * l)),
        );
        return (
          Math.hypot(q[0] - (c[0] + t * (d[0] - c[0])), q[1] - (c[1] + t * (d[1] - c[1]))) <=
          WELL_REACH_FT
        );
      });
    });

    // Keep the level whose floor the wall's base sits on, drop the other copy.
    const deep = nearWell || site;
    const keepLevel = deep ? lowerId : upperId;
    let keep = run.filter((o) => o.level === keepLevel);
    let drop = run.filter((o) => o.level !== keepLevel);
    // Drawn on A102 alone, it still stands on the ground below the landing.
    if (keep.length === 0 && site) {
      for (const o of run) o.level = lowerId;
      [keep, drop] = [run, []];
    }
    if (keep.length === 0) continue;
    for (const o of drop) walls.splice(walls.indexOf(o), 1);
    merged += drop.length;
    if (site) for (const o of keep) siteKept.add(o);
    if (deep) {
      for (const o of keep) {
        o.height = Number((storeyFt + RETAINING_WALL_FT).toFixed(4));
        // The renderer rakes these along the stair; see Wall.stairwell.
        o.stairwell = true;
      }
      deepened += keep.length;
      console.log(
        `   stairwell wall: ${keep.map((o) => o.id).join(", ")} raised to ` +
          `${(storeyFt + RETAINING_WALL_FT).toFixed(2)} ft — it retains the storey the ` +
          `${nearWell ? "ADU stair descends" : "east site stairs and landing climb"} ` +
          `(dropped ${drop.map((o) => o.id).join(", ") || "nothing"})`,
      );
    }
  }
  /*
   * And joined. A101 draws S2's cheek walls broken where its plan cuts the
   * stair, so each came out as two pieces with 3 to 4.6 ft of nothing between
   * them; A002 draws both continuous from the landing to the foot. Pieces in
   * one frame, on one line, within 6 ft end to end, become one wall.
   */
  const pieces = [...siteKept];
  for (const w of pieces) {
    if (!walls.includes(w)) continue;
    const alongX = Math.abs(w.start[1] - w.end[1]) < 1e-6;
    const fixed = (o: (typeof walls)[number]): number => (alongX ? o.start[1] : o.start[0]);
    const span = (o: (typeof walls)[number]): [number, number] => {
      const [p, q] = alongX ? [o.start[0], o.end[0]] : [o.start[1], o.end[1]];
      return [Math.min(p, q), Math.max(p, q)];
    };
    const line = pieces.filter(
      (o) =>
        walls.includes(o) &&
        o.frame === w.frame &&
        o.level === w.level &&
        (alongX
          ? Math.abs(o.start[1] - o.end[1]) < 1e-6
          : Math.abs(o.start[0] - o.end[0]) < 1e-6) &&
        Math.abs(fixed(o) - fixed(w)) <= 1,
    );
    line.sort((p, q) => span(p)[0] - span(q)[0]);
    for (let i = 1; i < line.length; i++) {
      const [a, b] = [line[i - 1]!, line[i]!];
      const gap = span(b)[0] - span(a)[1];
      if (gap > 6) continue;
      const [lo, hi] = [Math.min(span(a)[0], span(b)[0]), Math.max(span(a)[1], span(b)[1])];
      const k = fixed(a);
      const forward = alongX ? a.start[0] <= a.end[0] : a.start[1] <= a.end[1];
      const [from, to] = forward ? [lo, hi] : [hi, lo];
      a.start = alongX ? [from, k] : [k, from];
      a.end = alongX ? [to, k] : [k, to];
      a.thickness = Math.max(a.thickness, b.thickness);
      walls.splice(walls.indexOf(b), 1);
      line.splice(i--, 1);
      console.log(`   site retaining wall: joined two pieces across a ${gap.toFixed(1)} ft break`);
    }
  }
  if (merged > 0) {
    console.log(
      `   site retaining walls: ${merged} duplicate stub${merged === 1 ? "" : "s"} removed, ` +
        `${deepened} run${deepened === 1 ? "" : "s"} taken down to the lower floor`,
    );
  }
}

/*
 * As built: what the contractor changed after the drawings were issued. See
 * tools/data/as-built.ts. Applied before the ids are assigned, so a wall that
 * moved is measured where it now stands.
 */
{
  const rad = (w: (typeof walls)[number]): number =>
    ((frames.find((f) => f.id === w.frame)?.rotationDeg ?? 0) * Math.PI) / 180;
  const toPlan = (w: (typeof walls)[number], p: readonly [number, number]): [number, number] => {
    const r = rad(w);
    return [p[0] * Math.cos(r) - p[1] * Math.sin(r), p[0] * Math.sin(r) + p[1] * Math.cos(r)];
  };
  const toFrame = (w: (typeof walls)[number], p: readonly [number, number]): [number, number] => {
    const r = rad(w);
    return [
      Number((p[0] * Math.cos(r) + p[1] * Math.sin(r)).toFixed(4)),
      Number((-p[0] * Math.sin(r) + p[1] * Math.cos(r)).toFixed(4)),
    ];
  };
  for (const change of AS_BUILT) {
    for (const r of change.remove ?? []) {
      const hits = walls.filter((w) => {
        if (w.level !== r.level) return false;
        const [a, b] = [toPlan(w, w.start), toPlan(w, w.end)];
        return Math.hypot((a[0] + b[0]) / 2 - r.near[0], (a[1] + b[1]) / 2 - r.near[1]) <= 1;
      });
      if (hits.length !== 1) {
        throw new Error(
          `as built ${change.id}: ${hits.length} ${r.level} walls at ${r.near.join(",")}, expected one`,
        );
      }
      walls.splice(walls.indexOf(hits[0]!), 1);
    }
    let moved = 0;
    const moves = change.move ? [change.move].flat() : [];
    for (const { levels, from, to, withinFt = 0.5 } of moves) {
      let here = 0;
      for (const w of walls) {
        if (!levels.includes(w.level)) continue;
        for (const k of ["start", "end"] as const) {
          const p = toPlan(w, w[k]);
          if (Math.hypot(p[0] - from[0], p[1] - from[1]) > withinFt) continue;
          w[k] = toFrame(w, to);
          here++;
        }
      }
      if (here < levels.length)
        throw new Error(`as built ${change.id}: no wall ends at ${from.join(",")}`);
      moved += here;
    }
    for (const a of change.add ?? []) {
      // In the frame of the nearest wall: the same block, so the same rotation.
      const mid = [(a.from[0] + a.to[0]) / 2, (a.from[1] + a.to[1]) / 2];
      const gap = (w: (typeof walls)[number]): number => {
        const [p, q] = [toPlan(w, w.start), toPlan(w, w.end)];
        return Math.hypot((p[0] + q[0]) / 2 - mid[0]!, (p[1] + q[1]) / 2 - mid[1]!);
      };
      const like = walls.filter((w) => w.level === a.level).sort((p, q) => gap(p) - gap(q))[0];
      if (!like) throw new Error(`as built ${change.id}: no ${a.level} walls to add to`);
      const ends = [a.from, a.to].map((p) => toFrame(like, p));
      walls.push({
        ...like,
        id: `W-${a.level}-as-built`,
        start: ends[0]!,
        end: ends[1]!,
        thickness: a.thicknessFt,
        kind: a.kind as (typeof like)["kind"],
        corner: false,
        stairwell: false,
        height: wallHeightFor(a.level, []),
        risesToRoof: false,
        openings: (a.openings ?? []).map((o) => ({ ref: o.ref, offset: o.offsetFt })),
      });
    }
    console.log(
      `   as built (${change.id}): ${change.remove?.length ?? 0} walls removed, ${moved} wall ends moved, ` +
        `${change.add?.length ?? 0} added — ${change.because}`,
    );
  }
}

/*
 * Wall ids, assigned from WHERE EACH WALL IS rather than from its position in
 * this array.
 *
 * This is the last point the wall set changes, so it is where the ids can be
 * derived. They used to be `W-<level>-<index>`, which made every id a function
 * of every wall detected before it — so any improvement to detection renumbered
 * the tail of the list, and wall ids are the keys saved user schemes store
 * finishes against. That is why this script refused to regenerate at all.
 *
 * See src/model/wallId.ts for the format and for what it buys. The pairing with
 * the old numbering is recorded once in src/model/wallIdMigration.ts.
 */
{
  assertPlanIsWest(walls, frames);
  const ids = assignWallIds(walls, frames);
  const before = walls.map((w) => w.id);
  walls.forEach((w, i) => {
    const next = ids[i];
    if (next == null) throw new Error(`no id for wall ${w.id}: its frame ${w.frame} is missing`);
    w.id = next;
  });
  const suffixed = ids.filter((i) => i !== null && /-[a-z]$/.test(i)).length;
  console.log(
    `\n   wall ids: ${walls.length} placed` +
      (suffixed > 0 ? `, ${suffixed} suffixed for sharing a foot and a bearing` : "") +
      `  (e.g. ${before[0]} -> ${walls[0]?.id})`,
  );
}

/*
 * A corner return is as tall as the shorter of the two walls it joins.
 *
 * They are created before any height is known, so they all defaulted to
 * rising to the roof — which is right between two storey walls and wrong
 * between two 3 ft site walls, where it leaves a full-height fin standing on
 * the terrace. The shorter neighbour wins because a return cannot be taller
 * than the wall it returns into without sticking out of it.
 */
{
  const planEnds = (w: (typeof walls)[number]): [[number, number], [number, number]] => {
    const f = frames.find((x) => x.id === w.frame);
    const rad = f ? (f.rotationDeg * Math.PI) / 180 : 0;
    const tp = (p2: readonly [number, number]): [number, number] => [
      p2[0] * Math.cos(rad) - p2[1] * Math.sin(rad),
      p2[0] * Math.sin(rad) + p2[1] * Math.cos(rad),
    ];
    return [tp(w.start), tp(w.end)];
  };
  const dist2seg = (q: readonly [number, number], a: number[], b: number[]): number => {
    const dx = b[0]! - a[0]!;
    const dy = b[1]! - a[1]!;
    const l2 = dx * dx + dy * dy;
    const t =
      l2 === 0 ? 0 : Math.max(0, Math.min(1, ((q[0] - a[0]!) * dx + (q[1] - a[1]!) * dy) / l2));
    return Math.hypot(q[0] - (a[0]! + t * dx), q[1] - (a[1]! + t * dy));
  };

  let shortened = 0;
  for (const w of walls) {
    if (!w.corner) continue;
    const ends = planEnds(w);
    const neighbours = walls.filter((o) => {
      if (o === w || o.corner || o.level !== w.level) return false;
      const [a, b] = planEnds(o);
      return ends.some((e) => dist2seg(e, a, b) < 0.4);
    });
    if (neighbours.length === 0) continue;
    // A null height means "up to the roof", which is taller than any number.
    if (neighbours.some((o) => o.height === null)) continue;
    const lowest = Math.min(...neighbours.map((o) => o.height!));
    if (w.height === null || lowest < w.height) {
      w.height = lowest;
      shortened++;
    }
  }
  if (shortened > 0) {
    console.log(`   ${shortened} corner returns capped at the height of the wall they join`);
  }
}

/**
 * The driveway.
 *
 * Anchored on the garage door because that is the one place its position is
 * certain: whatever the paving does elsewhere, it meets the overhead door.
 * The door is found by size — it is the only opening over 10 ft wide — and the
 * approach point is stepped off the wall on whichever side is NOT inside the
 * building.
 */
/** Distances to step off the garage door looking for clear paving, feet. */
const APPROACH_STEPS_FT = [4, 6, 8, 10];

const garageApproach: [number, number][] = (() => {
  for (const w of walls) {
    for (const o of w.openings) {
      const spec = openings[o.ref];
      /*
       * Identify the overhead door by its TYPE, not by being wide.
       *
       * "wider than 10 ft" was unique until the living room's 12 ft bi-fold was
       * placed, at which point this picked the bi-fold, anchored the driveway
       * flood on the north side of the house, and cut it from 1251 SF to 625.
       * A test caught it; the heuristic was always the weak part.
       */
      if (!spec || spec.kind !== "door") continue;
      if (!/garage|overhead/i.test(spec.type)) continue;
      const f = frames.find((x) => x.id === w.frame);
      if (!f) continue;
      const rad = (f.rotationDeg * Math.PI) / 180;
      const toPlan = (p: readonly [number, number]): [number, number] => [
        p[0] * Math.cos(rad) - p[1] * Math.sin(rad),
        p[0] * Math.sin(rad) + p[1] * Math.cos(rad),
      ];
      const a = toPlan(w.start);
      const b = toPlan(w.end);
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 1e-6) continue;
      const t = (o.offset + spec.width / 2) / len;
      const c: [number, number] = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      /*
       * Step 6 ft off the wall, on the OUTSIDE.
       *
       * Tested against the ROOF footprint, not the floor slab. The slab is
       * traced from the conditioned floor and does not include the garage, so
       * both sides of this particular door tested "outside" and the first one
       * won — which put the anchor 6 ft INSIDE the garage and lost the parking
       * pad in front of it entirely. The roof covers the garage, so it is the
       * footprint that actually separates indoors from out.
       */
      const nx = -(b[1] - a[1]) / len;
      const ny = (b[0] - a[0]) / len;
      const underRoof = (p: [number, number]): boolean =>
        roofRects.some(
          (r) =>
            p[0] >= r[0] - 0.5 &&
            p[0] <= r[0] + r[2] + 0.5 &&
            p[1] >= r[1] - 0.5 &&
            p[1] <= r[1] + r[3] + 0.5,
        );
      const plus: [number, number] = [c[0] + nx * 6, c[1] + ny * 6];
      const minus: [number, number] = [c[0] - nx * 6, c[1] - ny * 6];
      if (underRoof(plus) === underRoof(minus)) {
        // Neither test discriminated. Say so rather than picking blind.
        console.log(
          `   ! garage door at ${c.map((v) => v.toFixed(0)).join(",")}: cannot tell inside from out`,
        );
      }
      /*
       * A ladder of distances, not one step. 6 ft alone put the anchor on a
       * score joint on A002 — see buildDriveway. The sign is decided once,
       * then walked outward.
       */
      const sign = underRoof(plus) ? -1 : 1;
      return APPROACH_STEPS_FT.map((d): [number, number] => [
        c[0] + nx * d * sign,
        c[1] + ny * d * sign,
      ]);
    }
  }
  return [];
})();

/**
 * The driveway meets the garage floor, so it is placed at THAT level — the one
 * elevation the drawings fix. Everything else about its height is deferred to
 * civil: A002 says "RETAINING WALLS PER CIVIL PLANS" and "FINAL SITE GRADING -
 * SEE ELEVATIONS", and the set carries no spot elevations at all. So it is
 * flat, which is right at the door and increasingly approximate away from it.
 */
const drivewayLevel = "L2";
/*
 * The building's own outline, for the driveway flood.
 *
 * A002 has no wall layer — it draws the building as its roof outline, which
 * overhangs by ~2 ft — so the walls come from A101/A102 instead, converted to
 * plan coordinates. Opening seals go with them: without a seal the fill pours
 * through the 18 ft garage door and fills the house.
 */
const buildingBounds: Seg[] = [];
for (const w of walls) {
  const f = frames.find((x) => x.id === w.frame);
  if (!f) continue;
  const rad = (f.rotationDeg * Math.PI) / 180;
  const toPlan = (p: readonly [number, number]): [number, number] => [
    p[0] * Math.cos(rad) - p[1] * Math.sin(rad),
    p[0] * Math.sin(rad) + p[1] * Math.cos(rad),
  ];
  buildingBounds.push({ a: toPlan(w.start), b: toPlan(w.end), layer: "model-wall" });
}
for (const { ents } of loaded) {
  buildingBounds.push(...openingSeals(readPlacements(ents).placements));
}

const drivewayRaw = existsSync(sitePath)
  ? buildDriveway(sitePath, garageApproach, buildingBounds)
  : { rects: [], areaSF: 0, found: 0, anchors: 0, why: {} };

// Trimming waits until the room regions exist — see the consolidation pass
// below, which grows the slab to include them first.
const driveway = { ...drivewayRaw, rects: drivewayRaw.rects };
console.log(
  `   driveway: ${driveway.areaSF.toFixed(0)} SF in ${driveway.rects.length} rects ` +
    `(${driveway.found}/${driveway.anchors} anchors filled` +
    (garageApproach.length
      ? `, garage door approach at ${garageApproach[0]!.map((v) => v.toFixed(0)).join(",")}`
      : ", no garage door found") +
    ")",
);
if (driveway.rects.length === 0) {
  console.log("   ! driveway is empty — the flood found nothing or a002 is missing");
}
/*
 * Only the failures that matter. Individual steps of the garage-door ladder are
 * EXPECTED to fail — that is what the ladder is for — so what is worth saying
 * is whether the door found paving at all, and why the label anchor did not.
 */
{
  const steps = Object.keys(driveway.why).filter((id) => id.startsWith("garage-door"));
  if (garageApproach.length && steps.length === garageApproach.length) {
    console.log(
      `   ! driveway: no step off the garage door found paving (${driveway.why[steps[0]!]})`,
    );
  }
  for (const [id, reason] of Object.entries(driveway.why)) {
    if (!id.startsWith("garage-door")) console.log(`   ! driveway anchor ${id}: ${reason}`);
  }
}

console.log(`   retaining walls set to ${RETAINING_WALL_FT} ft (A002: 36" min): ${retainingCount}`);

if (noA501.size > 0) {
  console.log(`   ! sizes with no matching A501 row: ${[...noA501].join(", ")}`);
}
if (noSill.size > 0) {
  console.log(`   ! sill height varies, left unpunched: ${[...noSill].join(", ")}`);
}

/**
 * Room label anchors from A-AREA-IDEN.
 *
 * The tag is two MTEXT entities — the name and the number — at the same spot.
 * Matching on the NUMBER is reliable because numbers are unique, whereas six
 * rooms are called "CLOSET" and two "BEDROOM #2".
 *
 * Without room polygons this anchor is what lets the walkthrough name the room
 * you are standing in, by nearest label on the current level.
 */
const roomLabels: Record<string, [number, number]> = {};
for (const { ents } of loaded) {
  for (const e of ents) {
    // Position lands in `a` for MTEXT; only INSERT populates `at`.
    const at = e.at ?? e.a;
    if (e.type !== "MTEXT" || e.layer !== "A-AREA-IDEN" || !e.text || !at) continue;
    // Strip Revit's MTEXT formatting codes (\pxqc;, \W1.0; and friends).
    const t = e.text.replace(/\\[A-Za-z0-9.]+;?/g, "").trim();
    if (!/^\d{3}$/.test(t)) continue;
    roomLabels[t] = [Number(toFeet(at[0]).toFixed(3)), Number(toFeet(at[1]).toFixed(3))];
  }
}
console.log(`   room label anchors: ${Object.keys(roomLabels).length} of ${ROOMS.length}`);

/**
 * Pair each lower-level run with an upper-level run whose footprint overlaps
 * it: the same physical stair, drawn on both sheets. That pairing is what makes
 * an inter-level stairwell identifiable — no single extracted run spans the
 * 11 ft floor-to-floor, because the main stair is a switchback whose two
 * flights are separate runs either side of the landing.
 */

/**
 * Where the player can move between levels.
 *
 * Derived directly now: a stair whose flights came from different sheets passes
 * through the floor, so it IS the connection. The old code paired an L1 "up"
 * run with any overlapping L2 run and then had to filter out deck stairs by
 * direction and reject un-climbable slopes — all of which the assembly step
 * settles first.
 */
const stairConnections: {
  id: string;
  fromLevel: string;
  toLevel: string;
  bottom: [number, number];
  top: [number, number];
  bottomFt: number;
  topFt: number;
  arrivesAtBottom: boolean;
  arrivesAtTop: boolean;
  widthFt: number;
}[] = [];

{
  const midOf = (t: [number, number, number, number]): [number, number] => [
    (t[0] + t[2]) / 2,
    (t[1] + t[3]) / 2,
  ];
  const byStair = new Map<string, typeof stairs>();
  // And the east site stairs, which climb between the floors by way of the
  // D101A landing rather than floor to floor: walked, not just looked at.
  const siteFacts = new Set(STAIR_FACTS.filter((f) => !f.spansLevels).map((f) => f.stairId));
  for (const f of stairs) {
    if (!f.spansLevels && !siteFacts.has(f.stairId)) continue;
    if (!byStair.has(f.stairId)) byStair.set(f.stairId, []);
    byStair.get(f.stairId)!.push(f);
  }
  /*
   * ONE RAMP PER FLIGHT, not one per stair.
   *
   * A stair's bottom and top are the ends of a walkable path, not of a straight
   * line — and on a switchback the path doubles back, so those two ends are
   * 4.18 ft apart in plan while the climb between them is a full storey.
   * Interpolating height along that line is a lift, not a stair. Per flight,
   * each ramp is genuinely straight, and its own rise is already known.
   *
   * `arrivesAtBottom` / `arrivesAtTop` mark the ends that are actually floors,
   * so the walkthrough hands the player between levels there and nowhere else —
   * the top of a lower flight is a landing, and arriving on it must not
   * teleport anyone upstairs.
   */
  let n = 0;
  const factIds = new Set(STAIR_FACTS.map((f) => f.stairId));
  for (const flights of byStair.values()) {
    const first = flights[0]!;
    if (factIds.has(first.stairId)) {
      /*
       * A stair built from a fact knows its risers, so each flight ramps from
       * half a tread BEFORE its first riser to half a tread PAST its last. That
       * makes the ramp's pitch the stair's own (one riser per going) and puts
       * its ends exactly at the floor or landing either side — and gives a
       * one-tread turning step a real length, where tread centre to tread
       * centre is zero. Each landing gets a flat strip down its middle, as
       * wide as the landing, so walking across one does not drop the player to
       * the floor below.
       */
      const floorFt = LEVELS.find((l) => l.id === first.level)?.elevation ?? 0;
      const built = assembled.filter((a) => a.stairId === first.stairId);
      const r3 = (v: number): number => Number(v.toFixed(3));
      const len = (l: number[]): number => Math.hypot(l[2]! - l[0]!, l[3]! - l[1]!);
      /*
       * The floors it runs between, from its own heights rather than the level
       * it is measured from: S5 is measured from L2 and climbs to it from the
       * landing, so it runs L1 to L2 like the rest of the route. An end hands
       * the player between floors only where it IS a floor — within a step.
       */
      const last = built[built.length - 1]!;
      const ends = [
        floorFt + built[0]!.baseOffsetFt,
        floorFt + last.baseOffsetFt + last.risers!.length * last.riseFt,
      ];
      const isFloor = (ft: number): boolean =>
        LEVELS.some((l) => Math.abs(l.elevation - ft) <= 0.75);
      const byHeight = [...LEVELS].sort((a, b) => a.elevation - b.elevation);
      const lower =
        [...byHeight].reverse().find((l) => l.elevation <= ends[0]! + 0.75)?.id ?? first.level;
      const upper = byHeight.find((l) => l.elevation >= ends[1]! - 0.75)?.id ?? first.level;
      built.forEach((f, i) => {
        const rs = f.risers!;
        const top = f.baseOffsetFt + rs.length * f.riseFt;
        const m0 = midOf(rs[0]!);
        const m1 = midOf(rs[rs.length - 1]!);
        const span = Math.hypot(m1[0] - m0[0], m1[1] - m0[1]);
        const dir: [number, number] = [(m1[0] - m0[0]) / span, (m1[1] - m0[1]) / span];
        const half = span / (rs.length - 1) / 2;
        stairConnections.push({
          id: `SC-${++n}`,
          fromLevel: lower,
          toLevel: upper,
          bottom: [r3(m0[0] - dir[0] * half), r3(m0[1] - dir[1] * half)],
          top: [r3(m1[0] + dir[0] * half), r3(m1[1] + dir[1] * half)],
          bottomFt: r3(floorFt + f.baseOffsetFt),
          topFt: r3(floorFt + top),
          arrivesAtBottom: i === 0 && isFloor(ends[0]!),
          arrivesAtTop: i === built.length - 1 && isFloor(ends[1]!),
          widthFt: r3(len(rs[0]!)),
        });
        const next = built[i + 1];
        if (!next) return;
        // Straight on, as where the lower flight splits under the top landing:
        // the two ramps already meet half a tread past the riser between them.
        const nd = [midOf(next.risers![next.risers!.length - 1]!), midOf(next.risers![0]!)];
        const nspan = Math.hypot(nd[0]![0] - nd[1]![0], nd[0]![1] - nd[1]![1]) || 1;
        if (((nd[0]![0] - nd[1]![0]) * dir[0] + (nd[0]![1] - nd[1]![1]) * dir[1]) / nspan > 0.5)
          return;
        // A turn on a landing pad: the pad's own strip, added below, crosses it.
        const padHere = PADS.some((pad) => {
          const padFt = (LEVELS.find((l) => l.id === pad.level)?.elevation ?? NaN) + pad.offsetFt;
          if (Math.abs(padFt - (floorFt + top)) > 0.01) return false;
          let hit = false;
          const q = pad.outline;
          for (let a = 0, b = q.length - 1; a < q.length; b = a++) {
            if (
              q[a]![1] > m1[1] !== q[b]![1] > m1[1] &&
              m1[0] <
                ((q[b]![0] - q[a]![0]) * (m1[1] - q[a]![1])) / (q[b]![1] - q[a]![1]) + q[a]![0]
            )
              hit = !hit;
          }
          return hit;
        });
        if (padHere) return;
        // The landing: the box the two riser lines either side of it span,
        // in the lower flight's own axes, crossed down its longer middle.
        const a = rs[rs.length - 1]!;
        const b = next.risers![0]!;
        const ux = (a[2] - a[0]) / len(a);
        const uy = (a[3] - a[1]) / len(a);
        const pts = [
          [a[0], a[1]],
          [a[2], a[3]],
          [b[0], b[1]],
          [b[2], b[3]],
        ];
        const us = pts.map(([x, y]) => x! * ux + y! * uy);
        const vs = pts.map(([x, y]) => -x! * uy + y! * ux);
        const [u0, u1, v0, v1] = [
          Math.min(...us),
          Math.max(...us),
          Math.min(...vs),
          Math.max(...vs),
        ];
        const at = (u: number, v: number): [number, number] => [
          r3(u * ux - v * uy),
          r3(u * uy + v * ux),
        ];
        const alongU = u1 - u0 >= v1 - v0;
        const [p, q] = alongU
          ? [at(u0, (v0 + v1) / 2), at(u1, (v0 + v1) / 2)]
          : [at((u0 + u1) / 2, v0), at((u0 + u1) / 2, v1)];
        stairConnections.push({
          id: `SC-${++n}`,
          fromLevel: lower,
          toLevel: upper,
          bottom: p,
          top: q,
          bottomFt: r3(floorFt + top),
          topFt: r3(floorFt + top),
          arrivesAtBottom: false,
          arrivesAtTop: false,
          widthFt: r3(alongU ? v1 - v0 : u1 - u0),
        });
      });
      continue;
    }
    const upper = LEVELS.find((l) => l.id !== first.level)?.id ?? first.level;
    const floorFt = LEVELS.find((l) => l.id === first.level)?.elevation ?? 0;
    for (const [i, f] of flights.entries()) {
      const bottom = midOf(f.treads[0]!);
      const top = midOf(f.treads[f.treads.length - 1]!);
      const w = f.treads[0]!;
      // One riser per tread, plus the step onto the landing or floor above.
      const riseFt = (f.treads.length + 1) * f.riseFt;
      stairConnections.push({
        id: `SC-${++n}`,
        fromLevel: first.level,
        toLevel: upper,
        bottom: [Number(bottom[0].toFixed(3)), Number(bottom[1].toFixed(3))],
        top: [Number(top[0].toFixed(3)), Number(top[1].toFixed(3))],
        bottomFt: Number((floorFt + f.baseOffsetFt).toFixed(3)),
        topFt: Number((floorFt + f.baseOffsetFt + riseFt).toFixed(3)),
        arrivesAtBottom: i === 0,
        arrivesAtTop: i === flights.length - 1,
        widthFt: Number(Math.hypot(w[2] - w[0], w[3] - w[1]).toFixed(3)),
      });
    }
  }

  /*
   * A flat strip across each landing pad, from every flight that arrives on it
   * to every flight that leaves it — S2's head to S5's foot — or the walk drops
   * to the floor below halfway across, as it did on the main stair's landings.
   * Both ends must be on the pad: the main stair's upper landing is within a
   * hundredth of a foot of the same height, on the far side of a wall.
   */
  for (const pad of PADS) {
    const at = (LEVELS.find((l) => l.id === pad.level)?.elevation ?? 0) + pad.offsetFt;
    const onPad = (q: [number, number]): boolean => {
      let hit = false;
      for (let i = 0, j = pad.outline.length - 1; i < pad.outline.length; j = i++) {
        const [xi, yi] = pad.outline[i]!;
        const [xj, yj] = pad.outline[j]!;
        if (yi > q[1] !== yj > q[1] && q[0] < ((xj - xi) * (q[1] - yi)) / (yj - yi) + xi)
          hit = !hit;
      }
      return hit;
    };
    const ramps = stairConnections.filter((c) => c.topFt !== c.bottomFt);
    const heads = ramps.filter((c) => Math.abs(c.topFt - at) < 0.01 && onPad(c.top));
    const feet = ramps.filter((c) => Math.abs(c.bottomFt - at) < 0.01 && onPad(c.bottom));
    for (const h of heads) {
      for (const f of feet) {
        /*
         * Shortened by its own overshoot. A zone reaches a fifth of its length
         * past each end (see zoneAt), and the nearest height wins: a 10 ft strip
         * ran 2 ft up S5 and held the player flat until S5 was a step above
         * them, and they fell. This way the strip's reach ends where S2 ends and
         * S5 begins, and the ramps' own reach, held at their end heights, meets it.
         */
        const k = 0.2 / 1.4;
        const pull = (p: [number, number], q: [number, number]): [number, number] => [
          Number((p[0] + (q[0] - p[0]) * k).toFixed(3)),
          Number((p[1] + (q[1] - p[1]) * k).toFixed(3)),
        ];
        stairConnections.push({
          id: `SC-${++n}`,
          fromLevel: h.fromLevel,
          toLevel: f.toLevel,
          bottom: pull(h.top, f.bottom),
          top: pull(f.bottom, h.top),
          bottomFt: Number(at.toFixed(3)),
          topFt: Number(at.toFixed(3)),
          arrivesAtBottom: false,
          arrivesAtTop: false,
          widthFt: Math.min(h.widthFt, f.widthFt),
        });
      }
    }
  }
}
console.log(`   stair connections L1<->L2: ${stairConnections.length}`);

/**
 * Room areas, by flooding from each room's label anchor with doorways sealed.
 *
 * Regions are stored once and referenced: several rooms legitimately share one
 * space (Entry / Living Room / Kitchen are open-plan here), and duplicating the
 * rectangles per room would both bloat the model and imply a separation the
 * building does not have.
 */
const roomRegions: SlabRect[][] = [];
const regionOf: Record<string, number> = {};

for (const { level, ents, slabSegs, ext } of loaded) {
  const seals = openingSeals(readPlacements(ents).placements);
  const anchors = ROOMS.filter(
    (r) => (r.num.startsWith("1") ? "L1" : "L2") === level && roomLabels[r.num],
  ).map((r) => ({ id: r.num, at: roomLabels[r.num]! }));

  /*
   * Flood against the JOINED wall centrelines as well as the raw layers. The
   * raw layers are the drawing's own face lines, which stop short at every
   * corner the extraction had to close, and a fill escapes through a gap of any
   * size.
   */
  const wallSegs: Seg[] = [];
  for (const w of walls) {
    if (w.level !== level) continue;
    const f = frames.find((x) => x.id === w.frame);
    if (!f) continue;
    const rad = (f.rotationDeg * Math.PI) / 180;
    const toPlan = (q: readonly [number, number]): [number, number] => [
      q[0] * Math.cos(rad) - q[1] * Math.sin(rad),
      q[0] * Math.sin(rad) + q[1] * Math.cos(rad),
    ];
    wallSegs.push({ a: toPlan(w.start), b: toPlan(w.end), layer: "model-wall" });
  }

  // Openings whose block name has no size are sealed too — on A101 those were
  // the leak that failed 9 of 20 rooms.
  const extraSeals = fallbackSeals(ents, wallSegs, ext);

  const {
    rooms: found,
    failed,
    why,
  } = buildRooms([...slabSegs, ...wallSegs, ...seals, ...extraSeals], anchors);

  // Rooms whose fill produced the same rectangles are one space.
  const byKey = new Map<string, number>();
  const mine = new Set<number>();
  for (const [num, rects] of Object.entries(found)) {
    const key = JSON.stringify(rects);
    let idx = byKey.get(key);
    if (idx === undefined) {
      idx = roomRegions.length;
      roomRegions.push(rects);
      byKey.set(key, idx);
    }
    mine.add(idx);
    regionOf[num] = idx;
  }

  /*
   * Clip each region to the slab it is drawn on: 71 of 630 finish rectangles
   * hung over nothing, which renders as floor floating past the wall line.
   *
   * Only regions created on THIS pass. `roomRegions` accumulates across levels,
   * and clipping an L1 region against the L2 slab cut a 461 SF room to 6 SF the
   * first time this was written.
   */
  const lvlSlab = slabs[level] ?? [];
  for (const idx of mine) {
    const region = roomRegions[idx];
    if (!region) continue;
    const clipped = intersectRects(region, lvlSlab);
    const before = region.reduce((n, r) => n + r[2] * r[3], 0);
    const after = clipped.reduce((n, r) => n + r[2] * r[3], 0);
    // Keep the original if clipping all but destroys it: that means the region
    // is genuinely off-slab, which is a finding rather than something to trim.
    if (after >= before * 0.5) roomRegions[idx] = remeshRects(clipped);
    else if (before - after > 1) {
      console.log(
        `   ! region ${idx} on ${level}: ${(before - after).toFixed(0)} of ${before.toFixed(0)} SF sits off the slab — left as traced`,
      );
    }
  }

  const shared = [...byKey.values()].length;
  console.log(
    `   ${level} rooms: ${Object.keys(found).length} of ${anchors.length} filled ` +
      `into ${shared} distinct regions` +
      (failed.length ? `; failed: ${failed.map((f) => `${f} (${why[f]})`).join(", ")}` : ""),
  );
}

/**
 * Ceiling heights, from the reflected ceiling plans.
 *
 * A402 states 11'-0" over the main level's flat-ceilinged rooms and 9'-0" over
 * the storage bay. A401 states nothing at all, which is not a gap: the sheet
 * note reads "...WHERE CEILING HEIGHT IS NOTED", so an untagged room takes the
 * level default.
 *
 * A room left untagged on the TOP level is a different matter — it is a
 * candidate for the sheet's other note, "VAULTED CEILING TO MATCH ROOF SLOPE
 * ABOVE - SEE SECTIONS". This does not try to guess which; see the wall-height
 * derivation below, which settles the question per wall from hard evidence
 * instead.
 */
const ceilingOf: Record<string, number> = {};
for (const [level, planFile, rcpFile] of [
  ["L1", "a101", "a401"],
  ["L2", "a102", "a402"],
] as const) {
  const rcpPath = join(OUT, `${rcpFile}.dxf`);
  if (!existsSync(rcpPath)) {
    console.log(`   ${level} ceilings: ${rcpFile}.dxf not converted — skipping`);
    continue;
  }
  const reg = registerRcp(join(OUT, `${planFile}.dxf`), rcpPath);
  if (!reg) {
    console.log(`   ${level} ceilings: could not register ${rcpFile} onto ${planFile}`);
    continue;
  }
  const labels = ROOMS.filter(
    (r) => (r.num.startsWith("1") ? "L1" : "L2") === level && roomLabels[r.num],
  ).map((r) => ({ num: r.num, at: roomLabels[r.num]! }));
  const found = assignCeilings(ceilingCallouts(readDxf(rcpPath), reg.dx), labels);
  for (const [num, h] of found) ceilingOf[num] = h;
  console.log(
    `   ${level} ceilings: ${rcpFile} registered dx=${reg.dx.toFixed(3)} ft ` +
      `(${reg.matches} matches, spread ${reg.spreadFt.toFixed(3)} ft); ` +
      `${found.size} rooms tagged` +
      (found.size ? ` [${[...found].map(([n, h]) => `${n}:${h.toFixed(2)}`).join(" ")}]` : ""),
  );
}

/*
 * Give each roof plane the eave its own rooms imply.
 *
 * Every plane shared one datum before this — the main level's 11'-0" ceiling
 * plus the rafter — which made the garage roof exactly as tall as the house.
 * Tommy spotted that; the elevation confirms it. Over the garage's viewX span,
 * which is the one window in A201 where a single plane appears alone, the drawn
 * roof measures 9.7 to 12.8 ft against the 12.0 to 14.3 modelled.
 *
 * A 9'-0" garage ceiling plus the 11 7/8" rafter is 9.99 ft, and the elevation's
 * minimum there is 9.98. Agreement to a hundredth of a foot across two
 * unrelated sources is the strongest corroboration in this model, and 9'-0" is
 * a height the house already uses — A402 states it over the storage bay.
 *
 * So: a plane takes the LOWEST ceiling stated beneath it. Where nothing is
 * stated it keeps the default and stays a known approximation — see below.
 */
{
  /** A402 states no garage ceiling; 9'-0" is derived, then corroborated. */
  const GARAGE_CEILING_FT = 9;

  /*
   * Eave for a plane with no stated ceiling under it — the vaulted ones.
   *
   * A402's note is "VAULTED CEILING TO MATCH ROOF SLOPE ABOVE", so these have
   * no ceiling height to read; the roof itself is the ceiling. The height comes
   * from A201 instead, and this is a MEASUREMENT rather than a preference:
   * over view x 88 to 110 the sheet draws the roof up to 20.33 ft, the tower
   * ends at 87 so it is not that, and the only planes reaching there that could
   * be so high are the two with nothing stated beneath them. 18.0 puts their
   * peak at 20.34, matching the drawn 20.33.
   *
   * It is corroborated by an opening: window mark J is a 2'-6" x 10'-0"
   * vertical slot running from a 3 ft sill to a 13 ft head. A 10 ft slot only
   * makes sense in a room vaulted well above it, and at 18 ft the wall carries
   * another 5 ft over the head.
   *
   * The weak point is BEDROOM #2, which sits under one of these planes and is
   * only "vaulted" because A402 does not tag it. If it turns out to have a flat
   * ceiling, the plane over it is too high and wants splitting.
   */
  const VAULT_EAVE_FT = 18.0;

  for (const pl of roofPlanes) {
    /*
     * The tower is anchored to A201's T.O. ROOF and must not be re-datumed.
     * Without this exclusion the 9'-0" ceiling A402 states over STOR 215 —
     * which sits under the tower — dragged the whole tower down to 9.99 ft,
     * and the opening lift for mark B then hauled part of it back, which
     * almost hid the mistake.
     */
    if (pl.tower) continue;

    const under = ROOMS.filter((r) => {
      const level = r.num.startsWith("1") ? "L1" : "L2";
      const at = roomLabels[r.num];
      if (level !== pl.level || !at) return false;
      return pl.rects.some(
        (q) =>
          at[0] >= q[0] - 2 &&
          at[0] <= q[0] + q[2] + 2 &&
          at[1] >= q[1] - 2 &&
          at[1] <= q[1] + q[3] + 2,
      );
    });
    if (under.length === 0) continue;

    const isGarage = under.some((r) => /GARAGE/i.test(r.name));
    const stated = under.map((r) => ceilingOf[r.num]).filter((h): h is number => h !== undefined);

    let ceiling: number | null = null;
    if (isGarage) ceiling = GARAGE_CEILING_FT;
    else if (stated.length > 0) ceiling = Math.min(...stated);

    // Nothing stated and not the garage: a vaulted plane, heighted from A201.
    const eaveFt = ceiling === null ? VAULT_EAVE_FT : ceiling + ROOF_THICKNESS_FT;
    if (ceiling === null) {
      console.log(
        `   roof ${pl.id}: vaulted (${under.map((r) => r.name).join(", ")}) — eave ${VAULT_EAVE_FT.toFixed(2)} ft from A201`,
      );
    }
    if (Math.abs(eaveFt - ROOF_TOP_FT) < 0.01) continue;
    const shift = eaveFt - ROOF_TOP_FT;
    pl.topFt = Number((pl.topFt + shift).toFixed(4));
    if (ceiling !== null) {
      console.log(
        `   roof ${pl.id}: eave ${eaveFt.toFixed(2)} ft from a ${ceiling.toFixed(0)}'-0" ceiling ` +
          `(${shift > 0 ? "+" : ""}${shift.toFixed(2)} ft)${isGarage ? "  [garage]" : ""}`,
      );
    }
  }
}

/*
 * Correct each plane against the elevation that DRAWS the roof.
 *
 * The eaves above are inferred from the ceilings beneath, and that inference is
 * only sound where the ceiling follows the roof. Over a stated flat ceiling the
 * roof may sit anywhere above it, so a plane can be inferred low; and a plane
 * with nothing stated beneath it is assumed vaulted at one fitted height, so it
 * can be inferred high. A202's rear elevation draws the roof itself.
 *
 * The tower is the control. Its height comes from A201's stated T.O. ROOF and
 * not from this measurement, so its delta is a live check on the registration —
 * it reads 0.02 ft, which is what makes the rest of the numbers worth acting
 * on. See tools/lib/elevation.ts for why only one of the four views is used.
 */
{
  const measured = measureRoofPlanes(
    ELEVATION_VIEWS,
    roofPlanes,
    walls,
    frames.map((f) => ({ ...f, origin: [0, 0] as [number, number] })),
    openings,
    OUT,
  );
  for (const m of measured.sort((a, b) => b.topmostFt - a.topmostFt)) {
    const plane = roofPlanes.find((p) => p.id === m.id);
    const usable = m.topmostFt >= MIN_TOPMOST_FT;
    const off = Math.abs(m.deltaFt) > HEIGHT_TOLERANCE_FT;
    const verdict = m.isControl
      ? usable && !off
        ? "CONTROL — registration confirmed"
        : `CONTROL FAILED — the whole view is discarded (${m.view})`
      : !usable
        ? `topmost over only ${m.topmostFt} ft — not enough to attribute the silhouette`
        : off
          ? `LOWERED by ${(-m.deltaFt).toFixed(2)} ft`
          : "agrees";
    console.log(
      `   roof ${m.id} vs ${m.view}: model ${m.deltaFt > 0 ? "+" : ""}${m.deltaFt.toFixed(2)} ft ` +
        `over ${m.topmostFt} ft of view — ${verdict}`,
    );
    if (plane && usable && off && !m.isControl) {
      plane.topFt = Number((plane.topFt - m.deltaFt).toFixed(4));
    }
  }
}

/*
 * Fill in the sills A501 defers to the elevations for.
 *
 * Marks A and W print `<varies>` with "SEE ELEVATIONS FOR SILL HEIGHTS", so the
 * transcription keeps them null — which is faithful, and which makes the window
 * INVISIBLE: a null sill punches no hole and carries no glass. See
 * `data/elevation-sills.ts` for where the numbers come from.
 *
 * Runs after `assignWallIds`, because an entry may be qualified by wall id and
 * the ids are positional until then. And before the clerestory pass, so a
 * clerestory entry can still override with its own `sillFt`.
 */
if (ELEVATION_SILLS.length > 0) {
  const filled: string[] = [];
  for (const [id, spec] of Object.entries(openings)) {
    if (spec.sill !== null) continue;
    /*
     * The spec is shared by every placement of this SIZE, so all of them have
     * to resolve to the same sill or the answer would depend on which wall was
     * read first. Where they disagree the type needs splitting per wall, which
     * is a bigger change than this — so say so and leave it null rather than
     * pick one.
     */
    const sills = new Set<number>();
    const walls_ = walls.filter((w) => w.openings.some((o) => o.ref === id));
    for (const w of walls_) {
      const s = elevationSill(spec.a501Mark, id, w.id);
      if (s !== null) sills.add(s);
    }
    if (sills.size === 0) continue;
    if (sills.size > 1) {
      console.log(
        `   ! elevation sills disagree for ${id} (${[...sills].join(", ")}) — left unpunched`,
      );
      continue;
    }
    spec.sill = Number([...sills][0]!.toFixed(4));
    filled.push(`${id} (A501 ${spec.a501Mark}) at ${spec.sill} ft on ${walls_.length} wall(s)`);
  }
  for (const f of filled) console.log(`   sill from the elevations: ${f}`);
}

/*
 * Cut in the openings the floor plans do not draw.
 *
 * A101/A102 cut at about 4 ft, so the two windows A501 lists with sills above
 * the ceiling — mark B at 15'-10 3/4" and mark ZA at 18'-9" — have no block on
 * either sheet to find. The tower's own vent is one of them, and without it the
 * shaft is a blank box.
 *
 * Placed AFTER the walls exist, so the offset can be centred on the real wall
 * length, and after `openings` is populated so the size resolves to its A501
 * mark and inherits the sheet's sill.
 */
for (const c of CLERESTORY) {
  /*
   * The wall by id, or — for a transom — the wall holding the door below it.
   *
   * Ids are positional and move whenever wall detection changes, so an opening
   * that belongs to a door names the door instead. That is also the honest
   * statement of the relationship: the transom is part of that opening.
   */
  const wall = c.centredOn
    ? walls.find((w) => w.openings.some((o) => o.ref === c.centredOn!.ref))
    : walls.find((w) => w.id === c.wallId);
  if (!wall) {
    const what = c.centredOn ? `no wall holds ${c.centredOn.ref}` : `wall ${c.wallId} not found`;
    console.log(`   ! clerestory ${c.mark}: ${what} — skipped`);
    continue;
  }
  const lengthFt = Math.hypot(wall.end[0] - wall.start[0], wall.end[1] - wall.start[1]);
  if (lengthFt < c.widthFt) {
    console.log(
      `   ! clerestory ${c.mark}: ${c.wallId} is ${lengthFt.toFixed(2)} ft, too short for ${c.widthFt} ft`,
    );
    continue;
  }

  const id = typeId({
    kind: "window",
    widthFt: c.widthFt,
    heightFt: c.heightFt,
    type: c.type,
  } as Placement);
  const fromSheet = sillFor({
    kind: "window",
    widthFt: c.widthFt,
    heightFt: c.heightFt,
  } as Placement);
  const mark = fromSheet.mark;
  const sill = c.sillFt ?? fromSheet.sill;

  if (sill === null) {
    console.log(`   ! clerestory ${c.mark}: no sill in the A501 schedule for ${id} — skipped`);
    continue;
  }

  openings[id] ??= {
    kind: "window",
    width: Number(c.widthFt.toFixed(4)),
    height: Number(c.heightFt.toFixed(4)),
    sill: Number(sill.toFixed(4)),
    type: c.type,
    exterior: true,
    glazed: true,
    a501Mark: mark,
  };

  /*
   * Centred in the wall, unless it belongs to an opening below it.
   *
   * Centring suits a lone high window — a 7 ft vent in a 7.2 ft wall is nearly
   * the full width anyway. A transom is different: it is part of the door
   * beneath it, so it is positioned from that door's centre and moves with it.
   */
  let offset = Math.max(0, (lengthFt - c.widthFt) / 2);
  if (c.centredOn) {
    const host = wall.openings.find((o) => o.ref === c.centredOn!.ref);
    const spec = host ? openings[host.ref] : undefined;
    if (!host || !spec) {
      console.log(
        `   ! clerestory ${c.mark}: ${c.centredOn.ref} is not in ${c.wallId} — cannot place it`,
      );
      continue;
    }
    offset = host.offset + spec.width / 2 + c.centredOn.shiftFt - c.widthFt / 2;
  }
  offset = Number(Math.min(Math.max(0, offset), Math.max(0, lengthFt - c.widthFt)).toFixed(4));
  wall.openings.push({ ref: id, offset });
  console.log(
    `   clerestory ${c.mark} (${id}) cut into ${wall.id}: sill ${sill.toFixed(2)} ft, ` +
      `head ${(sill + c.heightFt).toFixed(2)} ft, offset ${offset.toFixed(2)} of ${lengthFt.toFixed(2)} ft`,
  );
}

/*
 * Cut in the doors the plans tag but never draw as a block.
 *
 * `readPlacements` keys on the `INSERT`, so a door drawn only as a gap in the
 * wall with a tag beside it is invisible to it. See `data/undrawn-doors.ts`
 * for the evidence behind each one. Runs after `assignWallIds`, since entries
 * name their wall, and after `openings` is populated, since they reference an
 * existing size-keyed type rather than introducing one.
 */
/**
 * The wall over an undrawn door whose head is above its own wall's top.
 *
 * D101A starts on a landing and runs 2.71 ft past L1's 11 ft, so its top
 * belongs to the L2 wall above — which A102 draws stopping at the door's edge,
 * because the door IS an opening in it. Left alone, the L1 wall holds the lower
 * part and nothing holds the rest: an open slot from the door's head to the
 * roof.
 *
 * So the L2 wall that stops at the door's edge is extended across the door to
 * where the wall below ends, and the door's upper part is cut into it at its
 * sill relative to L2. Its id is then recomputed from where it now is, because
 * an id is a measurement; saved schemes find it again within 2 ft.
 */
function bridgeOverDoor(
  host: (typeof walls)[number],
  d: (typeof UNDRAWN_DOORS)[number],
  widthFt: number,
  heightFt: number,
): void {
  if (d.sillFt + heightFt <= FLOOR_TO_FLOOR_FT + 1e-6) return;
  const order: string[] = LEVELS.map((l) => l.id);
  const upperLevel = order[order.indexOf(host.level) + 1];
  if (!upperLevel) return;
  const toPlan = (w: (typeof walls)[number], p: readonly [number, number]): [number, number] => {
    const f = frames.find((fr) => fr.id === w.frame)!;
    const a = (f.rotationDeg * Math.PI) / 180;
    return [p[0] * Math.cos(a) - p[1] * Math.sin(a), p[0] * Math.sin(a) + p[1] * Math.cos(a)];
  };
  const hs = toPlan(host, host.start);
  const he = toPlan(host, host.end);
  const hl = Math.hypot(he[0] - hs[0], he[1] - hs[1]);
  const u: [number, number] = [(he[0] - hs[0]) / hl, (he[1] - hs[1]) / hl];
  const along = (p: [number, number]): number => (p[0] - hs[0]) * u[0] + (p[1] - hs[1]) * u[1];
  const across = (p: [number, number]): number =>
    Math.abs((p[0] - hs[0]) * -u[1] + (p[1] - hs[1]) * u[0]);
  const near = d.offsetFt;
  const far = d.offsetFt + widthFt;

  // An upper wall on the host's line that stops at the door's near edge.
  const upper = walls.find((w) => {
    if (w.level !== upperLevel) return false;
    const s = toPlan(w, w.start);
    const e = toPlan(w, w.end);
    return across(s) < 1 && across(e) < 1 && Math.abs(Math.max(along(s), along(e)) - near) < 0.25;
  });
  if (!upper) {
    console.log(
      `   ! undrawn door ${d.mark}: no ${upperLevel} wall stops at its edge — head left open`,
    );
    return;
  }
  // Extend whichever end touches the door out to the far end of the host.
  const s = toPlan(upper, upper.start);
  const e = toPlan(upper, upper.end);
  const endTouches = along(e) > along(s);
  const reach = Math.max(far, along(he));
  const f = frames.find((fr) => fr.id === upper.frame)!;
  const a = (-f.rotationDeg * Math.PI) / 180;
  // Stay on the UPPER wall's own line: move the free end along it, not the host's.
  const ul = Math.hypot(e[0] - s[0], e[1] - s[1]);
  const dir: [number, number] = endTouches
    ? [(e[0] - s[0]) / ul, (e[1] - s[1]) / ul]
    : [(s[0] - e[0]) / ul, (s[1] - e[1]) / ul];
  const grow = reach - Math.max(along(s), along(e));
  const moved: [number, number] = [
    (endTouches ? e : s)[0] + dir[0] * grow,
    (endTouches ? e : s)[1] + dir[1] * grow,
  ];
  const local: [number, number] = [
    moved[0] * Math.cos(a) - moved[1] * Math.sin(a),
    moved[0] * Math.sin(a) + moved[1] * Math.cos(a),
  ];
  if (endTouches) upper.end = local;
  else upper.start = local;

  // The door, measured along the upper wall from its start.
  const us = toPlan(upper, upper.start);
  const ue = toPlan(upper, upper.end);
  const len = Math.hypot(ue[0] - us[0], ue[1] - us[1]);
  const uu: [number, number] = [(ue[0] - us[0]) / len, (ue[1] - us[1]) / len];
  const nearPt: [number, number] = [hs[0] + u[0] * near, hs[1] + u[1] * near];
  const farPt: [number, number] = [hs[0] + u[0] * far, hs[1] + u[1] * far];
  const o1 = (nearPt[0] - us[0]) * uu[0] + (nearPt[1] - us[1]) * uu[1];
  const o2 = (farPt[0] - us[0]) * uu[0] + (farPt[1] - us[1]) * uu[1];
  upper.openings.push({
    ref: d.ref,
    offset: Number(Math.min(o1, o2).toFixed(4)),
    sill: Number((d.sillFt - FLOOR_TO_FLOOR_FT).toFixed(4)),
    ...(d.glazed ? { glazed: true } : {}),
  });

  const was = upper.id;
  const ids = assignWallIds(walls, frames);
  const next = ids[walls.indexOf(upper)];
  if (next && next !== was && walls.some((w) => w !== upper && w.id === next)) {
    throw new Error(
      `bridging ${d.mark}: ${was} would become ${next}, which another wall already holds`,
    );
  }
  if (next) upper.id = next;
  console.log(
    `   wall over ${d.mark}: ${was} extended ${grow.toFixed(2)} ft across the door` +
      (next && next !== was ? `, now ${next}` : "") +
      `; head cut in at ${(d.sillFt - FLOOR_TO_FLOOR_FT).toFixed(4)} ft relative to ${upperLevel}`,
  );
}

for (const d of UNDRAWN_DOORS) {
  const wall = walls.find((w) => w.id === d.wallId);
  if (!wall) {
    console.log(`   ! undrawn door ${d.mark}: wall ${d.wallId} not found — skipped`);
    continue;
  }
  const spec = openings[d.ref];
  if (!spec) {
    console.log(`   ! undrawn door ${d.mark}: no opening type ${d.ref} — skipped`);
    continue;
  }
  const lengthFt = Math.hypot(wall.end[0] - wall.start[0], wall.end[1] - wall.start[1]);
  if (d.offsetFt < 0 || d.offsetFt + spec.width > lengthFt + 1e-6) {
    console.log(
      `   ! undrawn door ${d.mark}: ${spec.width} ft at offset ${d.offsetFt} does not fit ` +
        `${d.wallId} (${lengthFt.toFixed(2)} ft) — skipped`,
    );
    continue;
  }
  if (wall.openings.some((o) => o.ref === d.ref && Math.abs(o.offset - d.offsetFt) < 0.05)) {
    console.log(`   ! undrawn door ${d.mark}: already placed in ${d.wallId} — skipped`);
    continue;
  }
  wall.openings.push({
    ref: d.ref,
    offset: Number(d.offsetFt.toFixed(4)),
    sill: Number(d.sillFt.toFixed(4)),
    ...(d.glazed ? { glazed: true } : {}),
  });
  bridgeOverDoor(wall, d, spec.width, spec.height);
  console.log(
    `   undrawn door ${d.mark} (${d.ref}) cut into ${wall.id}: sill ${d.sillFt.toFixed(2)} ft, ` +
      `head ${(d.sillFt + spec.height).toFixed(2)} ft, offset ${d.offsetFt.toFixed(2)} of ${lengthFt.toFixed(2)} ft`,
  );
}

/*
 * Re-check every wall against the openings it ended up with.
 *
 * `wallHeightFor` runs while the wall objects are built, and the clerestory
 * pass above adds openings AFTER that — so a wall that needed raising to hold
 * one never was. Four openings were in that state: the three transoms over the
 * living room's bi-fold, whose heads reach 13.08 ft in a wall built to the
 * level's 11 ft ceiling, and mark B at a head of 20.90 ft in another. The hole
 * is clamped to the wall in `wallShape`, so what renders is a window with its
 * top cut off — and the glass, which is not clamped, standing proud of the wall
 * above it. That is the gap.
 *
 * Cheap and idempotent: ask the same function again now that `openings` is
 * final. A wall already tall enough is left alone, and a wall with an explicit
 * height from somewhere else — a retaining wall, a stairwell wall — keeps it
 * unless an opening genuinely needs more.
 */
{
  const raised: string[] = [];
  for (const w of walls) {
    const needed = wallHeightFor(w.level, w.openings);
    if (needed === null) continue;
    if (w.height !== null && w.height >= needed) continue;
    const was = w.height;
    w.height = needed;
    raised.push(`${w.id} ${was === null ? "(ceiling)" : `${was} ft`} -> ${needed.toFixed(2)} ft`);
  }
  for (const r of raised) console.log(`   raised to hold its openings: ${r}`);
}

/*
 * Which walls run up to the roof rather than stopping at the ceiling.
 *
 * The envelope does: exterior and foundation walls carry the roof, so they rake
 * up to the soffit. Interior walls stop at the ceiling — except under the
 * tower, where every wall goes up, because a tower over a stairwell is an open
 * shaft and that is what makes it a tower rather than a box sitting on a roof.
 * Without this the tower roof floated a full storey above 11 ft walls.
 *
 * Retaining walls are excluded outright. They stand outside the building at
 * 3 ft, and "under a roof plane" would otherwise pull one up to a soffit it has
 * nothing to do with.
 */
{
  const byFrame = new Map(frames.map((f) => [f.id, f]));
  const tower = roofPlanes.find((p) => p.tower);
  const underTower = (at: [number, number]): boolean =>
    tower
      ? tower.rects.some(
          (r) =>
            at[0] >= r[0] - 1 &&
            at[0] <= r[0] + r[2] + 1 &&
            at[1] >= r[1] - 1 &&
            at[1] <= r[1] + r[3] + 1,
        )
      : false;

  let envelope = 0;
  let towerWalls = 0;
  for (const w of walls) {
    if (w.height === RETAINING_WALL_FT) continue;
    const f = byFrame.get(w.frame);
    if (!f) continue;
    const rad = (f.rotationDeg * Math.PI) / 180;
    const toPlan = (q: readonly [number, number]): [number, number] => [
      q[0] * Math.cos(rad) - q[1] * Math.sin(rad),
      q[0] * Math.sin(rad) + q[1] * Math.cos(rad),
    ];
    const a = toPlan(w.start);
    const b = toPlan(w.end);
    const mid: [number, number] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

    const isEnvelope = w.kind === "exterior-2x6" || w.kind === "foundation";
    // Any part of the wall under the tower counts, not just its midpoint: a
    // long wall clipping the tower's corner still bounds the shaft.
    const inTower = [a, mid, b].some(underTower) && w.level === tower?.level;

    if (isEnvelope || inTower) {
      w.risesToRoof = true;
      if (inTower) towerWalls++;
      else envelope++;
    }
  }
  console.log(
    `   walls raked up to the roof: ${envelope} envelope + ${towerWalls} under the tower`,
  );
}

/*
 * Lift any roof plane an opening would otherwise come through.
 *
 * This replaces an earlier pass that stepped one flat roof by wall height. The
 * roof is now six real sloping planes from A103, so the same reasoning applies
 * per plane and to its own sloped surface: window mark J's head is at 13'-0",
 * two feet above the 11'-0" ceiling A402 states, and the plane above it has to
 * clear that.
 */
{
  const byFrame = new Map(frames.map((f) => [f.id, f]));
  const heads: { at: [number, number]; headFt: number }[] = [];
  for (const w of walls) {
    const f = byFrame.get(w.frame);
    if (!f) continue;
    const rad = (f.rotationDeg * Math.PI) / 180;
    const toPlan = (q: readonly [number, number]): [number, number] => [
      q[0] * Math.cos(rad) - q[1] * Math.sin(rad),
      q[0] * Math.sin(rad) + q[1] * Math.cos(rad),
    ];
    const a = toPlan(w.start);
    const b = toPlan(w.end);
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    for (const o of w.openings) {
      const spec = openings[o.ref];
      if (!spec || spec.sill === null) continue;
      const t = (o.offset + spec.width / 2) / len;
      heads.push({
        at: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t],
        headFt: spec.sill + spec.height + HEADER_FT,
      });
    }
  }

  for (const pl of roofPlanes) {
    let need = 0;
    for (const h of heads) {
      const under = pl.rects.some(
        (r) =>
          h.at[0] >= r[0] - 1 &&
          h.at[0] <= r[0] + r[2] + 1 &&
          h.at[1] >= r[1] - 1 &&
          h.at[1] <= r[1] + r[3] + 1,
      );
      if (under) need = Math.max(need, h.headFt);
    }
    if (need <= 0) continue;

    let lowest = Infinity;
    for (const [rx, ry, rw, rh] of pl.rects) {
      for (const c of [
        [rx, ry],
        [rx + rw, ry],
        [rx, ry + rh],
        [rx + rw, ry + rh],
      ] as [number, number][]) {
        lowest = Math.min(
          lowest,
          pl.topFt +
            (c[0] - pl.originAt[0]) * pl.gradient[0] +
            (c[1] - pl.originAt[1]) * pl.gradient[1],
        );
      }
    }
    if (lowest < need) {
      const lift = need - lowest;
      pl.topFt = Number((pl.topFt + lift).toFixed(4));
      console.log(
        `   roof ${pl.id}: lifted ${lift.toFixed(2)} ft to clear a ${need.toFixed(2)} ft opening head`,
      );
    }
  }
}

/*
 * Consolidate the horizontal surfaces so none overlap and none has a hole.
 *
 * Each step exists because the audit measured something:
 *
 *  1. Traced room floors JOIN the slab. The garage is unconditioned, so it is
 *     not on the layers the slab is traced from, and its 461 SF floor was
 *     simply absent — a hole in the model exactly where the driveway arrives.
 *     A room's floor is floor.
 *  2. The deck loses whatever the slab now covers; they share an elevation, so
 *     an overlap is two coplanar faces fighting for the depth buffer.
 *  3. The driveway loses whatever either now covers, for the same reason.
 *
 * Each step is an exact raster operation rather than a tolerance, so the result
 * cannot overlap or leave a sliver.
 */
for (const level of Object.keys(slabs)) {
  const regions = [
    ...new Set(
      Object.entries(regionOf)
        .filter(([num]) => (num.startsWith("1") ? "L1" : "L2") === level)
        .map(([, i]) => i),
    ),
  ].flatMap((i) => roomRegions[i] ?? []);
  if (regions.length === 0) continue;
  const before = (slabs[level] ?? []).reduce((n, r) => n + r[2] * r[3], 0);
  slabs[level] = remeshRects(fillRectHoles(unionRects(slabs[level] ?? [], regions)));
  const after = slabs[level]!.reduce((n, r) => n + r[2] * r[3], 0);
  if (after - before > 1) {
    console.log(
      `   ${level} slab: +${(after - before).toFixed(0)} SF of traced room floor merged in`,
    );
  }
}
// As built: floor where a wall moved outward. See tools/data/as-built.ts.
for (const change of AS_BUILT) {
  for (const level of change.floor?.levels ?? []) {
    slabs[level] = remeshRects(unionRects(slabs[level] ?? [], outlineCells(change.floor!.outline)));
  }
}
for (const level of Object.keys(decks)) {
  // NOT hole-filled. A deck legitimately has openings — it wraps around the
  // building and around stair wells, and those read as enclosed voids. Filling
  // them puts decking back over the slab, which is both wrong and the coplanar
  // overlap this subtraction exists to remove.
  decks[level] = remeshRects(subtractRects(decks[level] ?? [], slabs[level] ?? []));
  /*
   * Then the slivers. Subtracting the slab can leave a diagonal edge's
   * rasterised spur disconnected from the deck it belonged to, and a
   * disconnected patch of decking is a few square feet floating in mid air —
   * one was visible west of the garage's south-west corner.
   */
  const { kept, dropped } = dropSlivers(decks[level]!);
  if (dropped.length > 0) {
    decks[level] = kept;
    for (const g of dropped) {
      const sf = g.reduce((sum, r) => sum + r[2] * r[3], 0);
      const x = Math.min(...g.map((r) => r[0]));
      const y = Math.min(...g.map((r) => r[1]));
      console.log(
        `   ${level} deck: dropped a floating ${sf.toFixed(1)} SF patch of ${g.length} rects ` +
          `at plan ${x.toFixed(1)},${y.toFixed(1)} — too small to be a deck`,
      );
    }
  }
}
/*
 * Landings between the floors: each is its stated outline at its stated
 * height, and whatever deck was read inside that outline at the level's own
 * height is cleared — otherwise it hangs across the door head above.
 */
const insideOutline = (outline: [number, number][], x: number, y: number): boolean => {
  let hit = false;
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
    const [xi, yi] = outline[i]!;
    const [xj, yj] = outline[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
};
/**
 * Deck with every 3 in cell whose centre is inside `outline` removed, and the
 * area removed. Per cell, not per rectangle: the deck is meshed into rectangles
 * up to 20 ft long, and testing those by their centres kept the ones that
 * crossed an outline whole — 10 SF cleared from a landing that needed 50.
 */
const clearDeck = (
  deck: SlabRect[],
  outline: [number, number][],
): { kept: SlabRect[]; cut: number } => {
  const C = 0.25;
  const kept: SlabRect[] = [];
  let cut = 0;
  for (const [x, y, w, h] of deck) {
    for (let i = 0; i < Math.round(w / C); i++) {
      for (let j = 0; j < Math.round(h / C); j++) {
        const cx = x + i * C;
        const cy = y + j * C;
        if (insideOutline(outline, cx + C / 2, cy + C / 2)) cut += C * C;
        else kept.push([cx, cy, C, C]);
      }
    }
  }
  return { kept: remeshRects(kept), cut };
};
const pads: {
  id: string;
  level: string;
  offsetFt: number;
  outline: [number, number][];
  because: string;
}[] = [];
for (const pad of PADS) {
  const { kept, cut } = clearDeck(decks[pad.level] ?? [], pad.outline);
  decks[pad.level] = kept;
  pads.push({
    id: pad.id,
    level: pad.level,
    offsetFt: pad.offsetFt,
    outline: pad.outline,
    because: pad.because,
  });
  let area = 0;
  for (let i = 0, j = pad.outline.length - 1; i < pad.outline.length; j = i++) {
    area += pad.outline[j]![0] * pad.outline[i]![1] - pad.outline[i]![0] * pad.outline[j]![1];
  }
  console.log(
    `   pad ${pad.id}: ${Math.abs(area / 2).toFixed(1)} SF at ${pad.offsetFt} ft re ${pad.level}; ` +
      `cleared ${cut.toFixed(1)} SF of ${pad.level} deck from inside it`,
  );
}
// Deck read where the drawing has none: see tools/data/deck-clearings.ts.
for (const c of DECK_CLEARINGS) {
  const { kept, cut } = clearDeck(decks[c.level] ?? [], c.outline);
  decks[c.level] = kept;
  console.log(`   ${c.level} deck: cleared ${cut.toFixed(1)} SF — ${c.because}`);
}
// As built: paving added where walls came out. See tools/data/as-built.ts.
for (const change of AS_BUILT) {
  if (change.pave) driveway.rects = unionRects(driveway.rects, outlineCells(change.pave));
}
{
  const occupied = [...Object.values(slabs).flat(), ...Object.values(decks).flat()];
  const before = driveway.rects.reduce((sum, r) => sum + r[2] * r[3], 0);
  driveway.rects = remeshRects(fillRectHoles(subtractRects(driveway.rects, occupied)));
  driveway.areaSF = driveway.rects.reduce((sum, r) => sum + r[2] * r[3], 0);
  const cut = before - driveway.areaSF;
  if (cut > 0.05) console.log(`   driveway: ${cut.toFixed(1)} SF trimmed off floor and deck`);
}

const model = {
  units: "feet",
  // Name only. The address and permit number are deliberately NOT emitted --
  // the model ships inside a public JS bundle. See schema.ts.
  project: {
    name: "Dimple Dell Residence",
  },
  dimensions,
  driveway: { level: drivewayLevel, rects: driveway.rects },
  levels: [
    ...LEVELS.map((l) => ({
      ...l,
      defaultCeilingHeight: LEVEL_CEILING_FT[l.id]!,
      slab: slabs[l.id] ?? [],
      deck: decks[l.id] ?? [],
    })),
  ],
  frames: frames.map((f) => ({
    id: f.id,
    origin: [0, 0],
    rotationDeg: Number(f.rotationDeg.toFixed(4)),
  })),
  openings,
  walls,
  roomRegions,
  rooms: ROOMS.map((r) => ({
    num: r.num,
    name: r.name,
    level: r.num.startsWith("1") ? "L1" : "L2",
    frame: frames[0]!.id,
    polygon: [],
    labelAt: roomLabels[r.num] ?? null,
    regionIndex: regionOf[r.num] ?? null,
    floorFinish: r.floorFinish,
    ceilingHeight: ceilingOf[r.num] ?? null,
  })),
  roof: roofPlanes,
  railings,
  stairs,
  stairConnections,
  pads,
};

/*
 * The guard, and what it is actually guarding.
 *
 * It used to say the model "is hand-corrected". That was not true — every
 * commit to house.model.json is a change to this script — and a false reason is
 * worse than no guard, because it made regenerating look destructive and pushed
 * at least one geometry fix into the renderer instead.
 *
 * What a rebuild really costs is wall IDS: they are the keys saved user schemes
 * store finishes against. Since ids are now derived from where each wall is
 * (src/model/wallId.ts) that cost is small and, more importantly, VISIBLE — so
 * the guard prints the diff and only refuses when the id set would move.
 */
if (existsSync(MODEL_PATH)) {
  const prev = JSON.parse(readFileSync(MODEL_PATH, "utf8")) as { walls: { id: string }[] };
  const was = new Set(prev.walls.map((w) => w.id));
  const now = new Set(walls.map((w) => w.id));
  const gone = [...was].filter((i) => !now.has(i));
  const added = [...now].filter((i) => !was.has(i));

  if (gone.length > 0 || added.length > 0) {
    const legacy = gone.filter((i) => isLegacyWallId(i)).length;
    console.log(`\n   wall id diff vs the committed model:`);
    console.log(
      `     ${was.size - gone.length} unchanged, ${gone.length} gone, ${added.length} new`,
    );
    if (legacy > 0) {
      console.log(
        `     ${legacy} of the departing ids are the old index form — src/model/wallIdMigration.ts`,
      );
      console.log(`     carries their mapping, so saved schemes still load. Do not delete it.`);
    }
    for (const id of gone.slice(0, 6)) console.log(`       - ${id}`);
    for (const id of added.slice(0, 6)) console.log(`       + ${id}`);
    if (!force) {
      console.error(
        `\nRefusing to overwrite ${MODEL_PATH}: ${gone.length} wall id(s) would change.`,
      );
      console.error(`Saved schemes key finishes on wall ids. Anything not covered by`);
      console.error(`src/model/wallIdMigration.ts is re-resolved by measurement on load, and`);
      console.error(`whatever is left over is dropped and reported to the viewer.`);
      console.error(`Pass --force once you have read the diff above and accept it.`);
      process.exit(1);
    }
  } else if (!force) {
    console.log(`\n   wall ids unchanged (${now.size}) — rewriting is safe.`);
  }
}

mkdirSync(MODEL_DIR, { recursive: true });
writeFileSync(MODEL_PATH, JSON.stringify(model, null, 2) + "\n");

console.log(`\nWrote src/model/house.model.json`);
console.log(
  `  walls:    ${walls.length}  (L1 ${walls.filter((w) => w.level === "L1").length}, L2 ${walls.filter((w) => w.level === "L2").length})`,
);
console.log(
  `  openings: ${Object.keys(openings).length} types, ${walls.reduce((n, w) => n + w.openings.length, 0)} placed`,
);
console.log(`  rooms:    ${ROOMS.length} (polygons still to be authored)`);
console.log(`  railings: ${railings.length}   stairs: ${stairs.length} runs`);

/** The 3 in cells, on the slab's lattice, whose centres fall inside `outline`. */
function outlineCells(outline: [number, number][]): SlabRect[] {
  const C = 0.25;
  const xs = outline.map((p) => p[0]);
  const ys = outline.map((p) => p[1]);
  const inside = (x: number, y: number): boolean => {
    let hit = false;
    for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
      const [xi, yi] = outline[i]!;
      const [xj, yj] = outline[j]!;
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
    }
    return hit;
  };
  const out: SlabRect[] = [];
  for (let x = Math.floor(Math.min(...xs) / C) * C; x < Math.max(...xs); x += C) {
    for (let y = Math.floor(Math.min(...ys) / C) * C; y < Math.max(...ys); y += C) {
      if (inside(x + C / 2, y + C / 2)) out.push([x, y, C, C]);
    }
  }
  return remeshRects(out);
}
