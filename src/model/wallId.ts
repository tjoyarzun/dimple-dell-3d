/**
 * Wall ids that describe where the wall is, so a rebuild stops being destructive.
 *
 * ## Why this exists
 *
 * Ids used to be the wall's index in the emitted array:
 * `W-${level}-${String(i + 1).padStart(3, "0")}`. That made every id a function
 * of every wall detected before it, so any improvement to detection renumbered
 * the tail of the list. It had already cost real work — `tools/data/clerestory.ts`
 * records that "adding the glass wall in front of the kitchen renumbered the L2
 * walls and the transoms below lost theirs" — and it is why
 * `tools/10-dxf-model.ts` refuses to regenerate the model at all.
 *
 * Wall ids are also the keys that saved user schemes store finishes against
 * (`src/state/scheme.ts`), and a scheme whose ids all miss loads as an empty
 * house. So "the model cannot be regenerated" and "the model is wrong" were the
 * same problem wearing different clothes.
 *
 * ## The format
 *
 *     W-<level>-<X>x<Y>-<bearing>[-<suffix>]        e.g.  W-L2-549x301-070
 *
 * `X` and `Y` are the wall's PLAN-coordinate midpoint rounded to the foot, and
 * `bearing` is its direction in degrees, 0-179 (a wall has no front-to-back, so
 * 70 and 250 are the same wall). Plan coordinates rather than frame-local ones,
 * because the building is authored in three frames rotated from each other and
 * an id should not change when a wall is reassigned between them.
 *
 * ## What that buys
 *
 * The id is a *measurement*, so it is stable under every change that does not
 * move the wall — better detection, different ordering, a wall added earlier in
 * the list. And because it can be PARSED back to a position and a bearing, a
 * saved scheme carrying an id this model no longer has can be re-resolved to
 * the nearest wall running the same way, instead of being dropped in silence.
 *
 * ⚠️ It is a measurement, which means a wall whose midpoint sits within a
 * rounding step of a whole foot can flip its id when detection nudges it an
 * inch. That is not fixable by choosing a finer rounding — it just moves the
 * boundary — so the mitigation is elsewhere: `pnpm model:audit` prints an id
 * diff against the committed model, and the migration re-resolves by geometry
 * anyway. A one-foot grid is the coarsest that never collides on this building
 * (asserted in the test) and so the least sensitive available.
 */
import type { Point } from "./schema";

/** A frame's rotation and origin — the part of `Frame` this needs. */
export interface IdFrame {
  id: string;
  rotationDeg: number;
  /**
   * Optional because the extraction's own frame type does not carry one — the
   * origin is added when the model is emitted and is `[0, 0]` for all three
   * frames, so it contributes nothing to an id either way. Honoured when
   * present so a frame that ever moves off the origin still gets right ids.
   */
  origin?: readonly [number, number] | Point;
}

/** The part of a wall this needs. Deliberately not the whole `Wall`. */
export interface IdWall {
  level: string;
  frame: string;
  start: Point;
  end: Point;
}

/** Parsed back out of an id. */
export interface WallIdParts {
  level: string;
  /** Plan-coordinate midpoint, feet. X is negative — see `encodeX`. */
  x: number;
  y: number;
  /** 0-179. */
  bearingDeg: number;
  suffix: string | null;
}

/**
 * The whole building sits at negative plan X (roughly -583 to -509), so the
 * sign carries no information and a minus sign in an id is just noise in a URL.
 * Encoding the magnitude keeps ids short and readable; `assertPlanIsWest`
 * fails the build if that ever stops being true, rather than letting two walls
 * either side of the origin collide.
 */
const encodeX = (x: number): number => Math.round(Math.abs(x));

/** frame-local -> plan. Same maths as `geometry/coords.ts:frameToPage`. */
function toPlan(p: Point, frame: IdFrame): [number, number] {
  const t = (frame.rotationDeg * Math.PI) / 180;
  const c = Math.cos(t);
  const s = Math.sin(t);
  const ox = frame.origin?.[0] ?? 0;
  const oy = frame.origin?.[1] ?? 0;
  return [p[0] * c - p[1] * s + ox, p[0] * s + p[1] * c + oy];
}

/** A wall's plan midpoint and bearing, which is everything the id encodes. */
export function wallPlacement(
  wall: IdWall,
  frames: readonly IdFrame[],
): { x: number; y: number; bearingDeg: number } | null {
  const frame = frames.find((f) => f.id === wall.frame);
  if (!frame) return null;
  const a = toPlan(wall.start, frame);
  const b = toPlan(wall.end, frame);
  const bearing = (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
  return {
    x: (a[0] + b[0]) / 2,
    y: (a[1] + b[1]) / 2,
    // ((v % 180) + 180) % 180 rather than v % 180: a negative bearing must fold
    // up into 0-179, not stay negative and print a minus sign into the id.
    bearingDeg: ((bearing % 180) + 180) % 180,
  };
}

/** The id a single wall wants, before collisions are resolved. */
export function baseWallId(wall: IdWall, frames: readonly IdFrame[]): string | null {
  const p = wallPlacement(wall, frames);
  if (!p) return null;
  const bearing = String(Math.round(p.bearingDeg) % 180).padStart(3, "0");
  return `W-${wall.level}-${encodeX(p.x)}x${Math.round(p.y)}-${bearing}`;
}

/**
 * Ids for a whole wall list, with collisions suffixed deterministically.
 *
 * Two walls can round to the same foot and bearing — short corner returns in
 * particular. The suffix is assigned by sorting the colliding walls on their
 * own coordinates, so it depends on nothing but geometry: adding an unrelated
 * wall elsewhere cannot reshuffle it, which is the entire point of the change.
 */
export function assignWallIds(
  walls: readonly IdWall[],
  frames: readonly IdFrame[],
): (string | null)[] {
  const groups = new Map<string, number[]>();
  const base: (string | null)[] = walls.map((w) => baseWallId(w, frames));
  base.forEach((id, i) => {
    if (id === null) return;
    const list = groups.get(id) ?? [];
    list.push(i);
    groups.set(id, list);
  });

  const out = [...base];
  for (const [id, idx] of groups) {
    if (idx.length === 1) continue;
    const key = (i: number): string => {
      const w = walls[i]!;
      return [w.start[0], w.start[1], w.end[0], w.end[1]]
        .map((n) => n.toFixed(4).padStart(14, "0"))
        .join(",");
    };
    const ordered = [...idx].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
    ordered.forEach((i, n) => {
      out[i] = `${id}-${String.fromCharCode(97 + n)}`;
    });
  }
  return out;
}

/** Read an id back. Returns null for anything not in this format. */
export function parseWallId(id: string): WallIdParts | null {
  const m = /^W-([A-Za-z0-9]+)-(\d+)x(-?\d+)-(\d{3})(?:-([a-z]))?$/.exec(id);
  if (!m) return null;
  const bearing = Number(m[4]);
  if (bearing >= 180) return null;
  return {
    level: m[1]!,
    // The sign `encodeX` dropped. Every wall in this building is at negative X.
    x: -Number(m[2]),
    y: Number(m[3]),
    bearingDeg: bearing,
    suffix: m[5] ?? null,
  };
}

/** Is this a legacy index-based id (`W-L1-003`) rather than a placed one? */
export function isLegacyWallId(id: string): boolean {
  return /^W-[A-Za-z0-9]+-\d{3}$/.test(id);
}

/**
 * How far apart two bearings are, folding 179 and 0 together.
 *
 * Without the fold a wall at 179.6 degrees rounds to 180 -> 000 and reads as 180
 * degrees away from itself.
 */
export function bearingGap(a: number, b: number): number {
  const d = Math.abs(a - b) % 180;
  return Math.min(d, 180 - d);
}

/**
 * The wall a stale id most likely meant, or null.
 *
 * This is what makes a rebuild non-destructive for saved schemes: an id that no
 * longer exists is matched to the nearest wall on the same level that runs the
 * same way. Both tolerances are deliberately tight — a finish on the wrong wall
 * is worse than a finish that quietly did not load, because the first is a lie
 * about the house and the second is visible.
 */
export function resolveWallId(
  id: string,
  walls: readonly (IdWall & { id: string })[],
  frames: readonly IdFrame[],
  withinFt = 2,
  bearingWithinDeg = 15,
): string | null {
  /*
   * An exact match wins outright, and has to be checked first. Two walls can
   * legitimately share a rounded position and bearing — that is what the
   * suffix is for — and geometry alone cannot then tell `-a` from `-b`, so
   * without this the two swap ids on every load.
   */
  if (walls.some((w) => w.id === id)) return id;

  const want = parseWallId(id);
  if (!want) return null;

  /*
   * Bearing agreement outranks proximity, and it has to: this building has two
   * walls at the same rounded foot 12 degrees apart, and picking the nearer one
   * put a finish on the wall running the wrong way. Which way a wall runs is a
   * stronger statement of identity than where its midpoint rounds to, so
   * candidates are ordered by bearing first (to the degree) and distance only
   * as the tie-break.
   */
  let best: { id: string; bearing: number; d: number } | null = null;
  for (const w of walls) {
    if (w.level !== want.level) continue;
    const p = wallPlacement(w, frames);
    if (!p) continue;
    const bearing = bearingGap(p.bearingDeg, want.bearingDeg);
    if (bearing > bearingWithinDeg) continue;
    const d = Math.hypot(p.x - want.x, p.y - want.y);
    if (d > withinFt) continue;
    const rounded = Math.round(bearing);
    if (
      !best ||
      rounded < Math.round(best.bearing) ||
      (rounded === Math.round(best.bearing) && d < best.d)
    ) {
      best = { id: w.id, bearing, d };
    }
  }
  return best?.id ?? null;
}

/**
 * Fails when any wall midpoint is at positive plan X, which would make
 * `encodeX` ambiguous. Called by the build and asserted in the test.
 */
export function assertPlanIsWest(walls: readonly IdWall[], frames: readonly IdFrame[]): void {
  for (const w of walls) {
    const p = wallPlacement(w, frames);
    if (p && p.x > 0) {
      throw new Error(
        `Wall midpoint at positive plan X (${p.x.toFixed(1)}): wall ids drop the sign of X, ` +
          `so this would collide with its mirror. See src/model/wallId.ts.`,
      );
    }
  }
}
