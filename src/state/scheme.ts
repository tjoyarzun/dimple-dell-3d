/**
 * The viewer's own edits: which wall got which finish, and where the furniture
 * went. Everything the model itself does not know.
 *
 * Three places, each doing a different job:
 *
 *   the autosave   one slot in localStorage, rewritten on every change, so
 *                  closing the tab loses nothing.
 *   named saves    a library in localStorage the viewer names, reloads and
 *                  deletes by hand. This is what a scheme too large for a link
 *                  gets saved as, and it is the only one of the three that can
 *                  hold more than one arrangement at a time.
 *   the URL        a "copy link" that opens this arrangement on someone else's
 *                  screen. There is no backend, so the link IS the transfer
 *                  format — which puts a hard ceiling on size, see `encode`.
 *                  Past that ceiling, a named save exported to a file is the
 *                  way to move a scheme between machines.
 *
 * The URL wins on load. Opening a shared link must show what the sender saw,
 * not silently merge it into whatever the recipient had lying around.
 */
import type { HouseModel } from "../model/schema";
import { isLegacyWallId, resolveWallId, type IdFrame, type IdWall } from "../model/wallId";
import { LEGACY_WALL_IDS, MOVED_WALL_IDS } from "../model/wallIdMigration";
import { ROOF_FINISH_IDS } from "../scene/textures";
import DEFAULT_SCHEME_WIRE from "./defaultScheme.json";

export interface FurniturePiece {
  /** Stable id, unique within a scheme. */
  id: string;
  /** Catalogue entry it came from. */
  kind: string;
  level: string;
  /** Centre, in PLAN coordinates (feet). */
  at: [number, number];
  /** Footprint in feet: along its own X and Y before rotation. */
  size: [number, number];
  /** Height in feet — matters for sightlines, not for the plan. */
  heightFt: number;
  /** Clockwise from plan north, degrees. */
  rotationDeg: number;
  /** Set when the viewer renamed it. */
  label?: string;
}

export interface Scheme {
  /** Wall id -> finish id. Absent means the wall keeps its default group. */
  finishOf: Record<string, string>;
  furniture: FurniturePiece[];
  /**
   * The roof covering, or absent for the model's default light zinc.
   *
   * One value, not a map: the roof is a single merged mesh across all six
   * planes, and there is no drawing that says any plane is covered differently
   * from the others — A103's notes call for standing seam throughout. Offering
   * a finish per plane would invent a distinction the building does not have.
   */
  roofFinish?: string;
}

export const EMPTY_SCHEME: Scheme = { finishOf: {}, furniture: [] };

const STORAGE_KEY = "dimple-dell.scheme.v1";
const LIBRARY_KEY = "dimple-dell.saved.v1";
const URL_PARAM = "s";

/**
 * How many named saves to keep.
 *
 * Not a technical limit — a scheme is a few KB against localStorage's several
 * MB. It is a limit on failing confusingly: past some number of saves the quota
 * becomes reachable, and "storage is full" arriving mid-save is a much worse
 * message than "you have 50 saves, delete one".
 */
const MAX_SAVES = 50;

/** Marker on an exported file, so an unrelated .json is refused by name. */
const FILE_KIND = "dimple-dell-3d.scheme";

/**
 * A URL is not unbounded. Browsers and, more restrictively, chat and mail
 * clients start truncating links well before the theoretical limit, and a
 * truncated scheme is worse than none because it decodes to a plausible-looking
 * partial arrangement. Refuse to build one instead.
 */
const MAX_URL_PAYLOAD = 6000;

/**
 * Compact wire form. Short keys and positional rows, because this goes in a URL
 * and every byte competes with the link surviving a paste into a chat client.
 */
type PieceRow = [
  id: string,
  kind: string,
  level: string,
  x: number,
  y: number,
  w: number,
  h: number,
  tall: number,
  rot: number,
  label?: string,
];

interface Wire {
  /**
   * Finishes INVERTED: finish id -> the walls carrying it.
   *
   * The obvious shape is wall -> finish, and that was the original. But a
   * scheme paints 122 walls from a handful of finishes, so the finish id gets
   * repeated a hundred times and the map alone is 4.1 KB of a 6 KB link
   * budget — painting the house left no room for the furniture. Inverted, each
   * finish id is written once: the same scheme is 1.4 KB.
   */
  fi?: Record<string, string[]>;
  /** Legacy wall -> finish map. Still read, no longer written. */
  f?: Record<string, string>;
  p?: PieceRow[];
  /** Roof finish id. Absent means the default. */
  rf?: string;
}

/** Sub-inch precision is wasted bytes in a shared link. */
const r2 = (n: number): number => Math.round(n * 100) / 100;

function toWire(s: Scheme): Wire {
  const w: Wire = {};
  const walls = Object.entries(s.finishOf);
  if (walls.length > 0) {
    const byFinish: Record<string, string[]> = {};
    for (const [wallId, finish] of walls) (byFinish[finish] ??= []).push(wallId);
    w.fi = byFinish;
  }
  if (s.furniture.length > 0) {
    w.p = s.furniture.map((p): PieceRow => {
      const row: PieceRow = [
        p.id,
        p.kind,
        p.level,
        r2(p.at[0]),
        r2(p.at[1]),
        r2(p.size[0]),
        r2(p.size[1]),
        r2(p.heightFt),
        Math.round(p.rotationDeg),
      ];
      if (p.label) row.push(p.label);
      return row;
    });
  }
  if (s.roofFinish) w.rf = s.roofFinish;
  return w;
}

/** Base64url so the payload survives a URL without percent-encoding bloat. */
function b64urlEncode(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function b64urlDecode(text: string): string {
  const pad = text.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(pad + "=".repeat((4 - (pad.length % 4)) % 4));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

/** Null when the scheme is too large to survive being pasted somewhere. */
export function encode(scheme: Scheme): string | null {
  const payload = b64urlEncode(JSON.stringify(toWire(scheme)));
  return payload.length > MAX_URL_PAYLOAD ? null : payload;
}

/** Parse a base64url payload — a URL or the autosave — back into a scheme. */
export function decode(payload: string, model: HouseModel): Scheme {
  try {
    return fromWire(JSON.parse(b64urlDecode(payload)), model);
  } catch {
    return EMPTY_SCHEME;
  }
}

/**
 * Validate a parsed wire object against the model.
 *
 * Shared by every way a scheme can arrive — a URL, the autosave, a named save,
 * an imported file — because all four are equally untrustworthy: truncated,
 * stale, or hand-edited. An unknown wall id or level is DROPPED rather than
 * carried, so a scheme referring to geometry that no longer exists degrades
 * quietly instead of throwing the viewer away.
 */
/** What happened to the wall ids a scheme arrived with. */
export interface WallIdReport {
  /** Matched the model exactly. */
  exact: number;
  /** Recovered — through the legacy map or by measurement. */
  remapped: number;
  /** Could not be placed, and were dropped. */
  dropped: number;
}

/**
 * The wall a saved finish meant, in this model.
 *
 * Wall ids changed shape once: they used to be array indices and are now
 * measurements of where the wall is (see `src/model/wallId.ts`). A saved scheme
 * can therefore arrive with an id in either form, from a model older than this
 * one, and a scheme whose ids all miss loads as an unpainted house — which is
 * how someone loses an afternoon's work without being told.
 *
 * Four steps, most trustworthy first:
 *
 *   1. an exact match, which is the overwhelmingly common case;
 *   2. the legacy map, for ids from before the change — the only record of
 *      what an index-based id meant, captured by `tools/12-idmap.ts`;
 *      likewise the moved map, for walls that changed level, which the
 *      measurement below never crosses;
 *   3. measurement, for an id whose wall has since moved slightly — the whole
 *      reason the new form encodes position and bearing;
 *   4. give up, and be counted rather than swallowed.
 *
 * Step 3 is deliberately narrow (2 ft, 15 degrees, same level). A finish on the
 * WRONG wall is worse than a finish that did not load: the first is a lie about
 * the house and the second is visible the moment you look.
 */
function resolveFinishWall(
  wallId: string,
  model: HouseModel,
  known: Set<string>,
): { id: string; exact: boolean } | null {
  if (known.has(wallId)) return { id: wallId, exact: true };

  /*
   * An index-based id carries no geometry, so the map is the only way in. But
   * what the map yields is a PLACED id, which does carry geometry — so if that
   * wall has since moved, measurement can still find it. Returning null here
   * dropped a finish whose wall had shifted one foot, which is exactly the case
   * the placed form exists to survive.
   */
  const placed = isLegacyWallId(wallId) ? LEGACY_WALL_IDS[wallId] : wallId;
  if (placed === undefined) return null;
  const start = MOVED_WALL_IDS[placed] ?? placed;
  if (known.has(start)) return { id: start, exact: false };

  const geometric = resolveWallId(
    start,
    model.walls as unknown as (IdWall & { id: string })[],
    model.frames as unknown as IdFrame[],
  );
  return geometric !== null && known.has(geometric) ? { id: geometric, exact: false } : null;
}

export function fromWire(parsed: unknown, model: HouseModel, report?: WallIdReport): Scheme {
  // JSON.parse happily returns a number, a string or an array. Each field has
  // to be shape-checked on its own before it is walked, or `{"p":3}` throws on
  // the for-of below.
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return EMPTY_SCHEME;
  const wire = parsed as Wire;

  const wallIds = new Set(model.walls.map((w) => w.id));
  const levelIds = new Set(model.levels.map((l) => l.id));

  const finishOf: Record<string, string> = {};
  const tally: WallIdReport = { exact: 0, remapped: 0, dropped: 0 };
  const paint = (wallId: unknown, finish: unknown): void => {
    if (typeof wallId !== "string" || typeof finish !== "string") return;
    const hit = resolveFinishWall(wallId, model, wallIds);
    if (!hit) {
      tally.dropped++;
      return;
    }
    if (hit.exact) tally.exact++;
    else tally.remapped++;
    finishOf[hit.id] = finish;
  };

  // Legacy shape first, so a link made before the inversion still opens.
  const legacy = wire.f;
  if (typeof legacy === "object" && legacy !== null && !Array.isArray(legacy)) {
    for (const [wallId, finish] of Object.entries(legacy)) paint(wallId, finish);
  }
  const inverted = wire.fi;
  if (typeof inverted === "object" && inverted !== null && !Array.isArray(inverted)) {
    for (const [finish, list] of Object.entries(inverted)) {
      if (!Array.isArray(list)) continue;
      for (const wallId of list) paint(wallId, finish);
    }
  }
  /*
   * Validated against the finish list, like every other id that arrives from
   * outside. An unknown roof finish falls back to the default rather than
   * leaving the roof with no material at all.
   */
  const roofFinish =
    typeof wire.rf === "string" && ROOF_FINISH_IDS.has(wire.rf) ? wire.rf : undefined;

  if (report) {
    report.exact = tally.exact;
    report.remapped = tally.remapped;
    report.dropped = tally.dropped;
  }

  const furniture: FurniturePiece[] = [];
  const seen = new Set<string>();
  for (const row of Array.isArray(wire.p) ? wire.p : []) {
    if (!Array.isArray(row) || row.length < 9) continue;
    const [id, kind, level, x, y, w, h, tall, rot, label] = row as PieceRow;
    if (typeof id !== "string" || typeof kind !== "string") continue;
    if (!levelIds.has(level)) continue;
    if (![x, y, w, h, tall, rot].every((n) => typeof n === "number" && Number.isFinite(n)))
      continue;
    // A non-positive footprint renders as nothing and cannot be grabbed to fix.
    if (w <= 0 || h <= 0 || tall <= 0) continue;
    // Duplicate ids would make selection ambiguous and React keys collide.
    if (seen.has(id)) continue;
    seen.add(id);
    furniture.push({
      id,
      kind,
      level,
      at: [x, y],
      size: [w, h],
      heightFt: tall,
      rotationDeg: ((rot % 360) + 360) % 360,
      ...(typeof label === "string" && label ? { label } : {}),
    });
  }

  return roofFinish ? { finishOf, furniture, roofFinish } : { finishOf, furniture };
}

/** The URL's scheme if it carries one, else whatever this browser saved. */
export function loadScheme(model: HouseModel): Scheme {
  if (typeof window === "undefined") return EMPTY_SCHEME;

  const fromUrl = new URLSearchParams(window.location.search).get(URL_PARAM);
  // A shared link must show the sender's arrangement, not the recipient's.
  if (fromUrl) return decode(fromUrl, model);

  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    /*
     * Any autosave wins, INCLUDING an empty one.
     *
     * The presence of the key is what says "this viewer has been here and this
     * is their state". Someone who cleared every finish and reloaded must get
     * their empty house back, not the shipped scheme reappearing as though the
     * clear had not worked.
     */
    if (saved !== null) return decode(saved, model);
  } catch {
    // Private windows and blocked site data both throw here. Not an error.
  }
  return defaultScheme(model);
}

/**
 * What a first-time visitor sees: a real arrangement (Julia's, since 2026-11-15), not a bare shell.
 *
 * An unpainted house with no furniture is the worst possible first frame — it
 * shows none of what the app does, and the finishes and the furniture are most
 * of the point. So the default is a real scheme, exported from the Saves panel
 * and committed as `defaultScheme.json`.
 *
 * It goes through `fromWire` like every other route in, so it is validated
 * against the model rather than trusted. If a future rebuild moves a wall the
 * default names, that finish is re-resolved or dropped exactly as a viewer's
 * own save would be — the default cannot be the one path that breaks the app.
 */
export function defaultScheme(model: HouseModel): Scheme {
  return fromWire(DEFAULT_SCHEME_WIRE, model);
}

/**
 * This scheme with its furniture swapped for the default's (Julia's layout),
 * finishes and roof untouched — the "Default furniture" button. Furniture
 * only, because that is the request; someone who has repainted the house
 * should not lose their walls to get her sofas.
 */
export function withDefaultFurniture(scheme: Scheme, model: HouseModel): Scheme {
  return { ...scheme, furniture: defaultScheme(model).furniture };
}

export function saveScheme(scheme: Scheme): void {
  if (typeof window === "undefined") return;
  try {
    const payload = b64urlEncode(JSON.stringify(toWire(scheme)));
    window.localStorage.setItem(STORAGE_KEY, payload);
  } catch {
    // Quota or blocked storage. Losing the autosave is survivable; throwing
    // in the middle of a drag is not.
  }
}

// ── Named saves ──────────────────────────────────────────────────────────────

/**
 * What the list of saves shows, without decoding any of them.
 *
 * The counts are recorded AT SAVE TIME rather than derived on read. They are a
 * description of what was saved, and if a later model drops a wall the count
 * should still say what the viewer put there — the load itself is where the
 * scheme gets reconciled with the model.
 */
export interface SavedMeta {
  id: string;
  name: string;
  /** ISO 8601, in the saver's own clock. */
  savedAt: string;
  pieces: number;
  painted: number;
}

interface StoredScheme extends SavedMeta {
  w: Wire;
}

/** Anything the browser hands back that is not a list of saves is discarded. */
function readLibrary(): StoredScheme[] {
  if (typeof window === "undefined") return [];
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(LIBRARY_KEY);
  } catch {
    // Private windows and blocked site data both throw. Not an error.
    return [];
  }
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (r): r is StoredScheme =>
        typeof r === "object" &&
        r !== null &&
        typeof (r as StoredScheme).id === "string" &&
        typeof (r as StoredScheme).name === "string" &&
        typeof (r as StoredScheme).w === "object" &&
        (r as StoredScheme).w !== null,
    );
  } catch {
    return [];
  }
}

function writeLibrary(list: StoredScheme[]): { ok: true } | { ok: false; reason: string } {
  if (typeof window === "undefined") return { ok: false, reason: "no browser storage" };
  try {
    window.localStorage.setItem(LIBRARY_KEY, JSON.stringify(list));
    return { ok: true };
  } catch {
    /*
     * Unlike the autosave, a named save must NOT fail silently.
     *
     * The autosave can swallow a quota error because it will try again on the
     * next change. Someone who typed a name and pressed Save is being told
     * their work is kept, and if it is not they have to hear it — losing an
     * arrangement is exactly the thing this feature exists to prevent.
     */
    return {
      ok: false,
      reason:
        "This browser refused to store it — private windows and blocked site data both do that. " +
        "Download the file instead.",
    };
  }
}

/** Newest first, which is the order they are useful in. */
export function listSaved(): SavedMeta[] {
  return readLibrary()
    .map(({ id, name, savedAt, pieces, painted }) => ({ id, name, savedAt, pieces, painted }))
    .sort((a, b) => (a.savedAt < b.savedAt ? 1 : -1));
}

/**
 * Save under a name, replacing any save with the same name.
 *
 * Replacing by name is deliberate: "Save" pressed twice with the same name is
 * someone updating their scheme, and silently accumulating "Kitchen v1..v9"
 * would bury the one they mean. The caller is expected to have confirmed.
 */
export function saveNamed(
  name: string,
  scheme: Scheme,
): { ok: true; saved: SavedMeta } | { ok: false; reason: string } {
  const trimmed = name.trim();
  if (!trimmed) return { ok: false, reason: "Give it a name first." };

  const list = readLibrary();
  const existing = list.findIndex((r) => r.name.toLowerCase() === trimmed.toLowerCase());
  if (existing < 0 && list.length >= MAX_SAVES) {
    return { ok: false, reason: `${MAX_SAVES} saves is the limit — delete one first.` };
  }

  const record: StoredScheme = {
    /*
     * Random suffix, not the timestamp alone. Two saves made in the same
     * millisecond took the same id, and deleting one then deleted both — which
     * a test found before anyone lost a scheme to it.
     */
    id:
      existing >= 0
        ? list[existing]!.id
        : `s-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    name: trimmed,
    savedAt: new Date().toISOString(),
    pieces: scheme.furniture.length,
    painted: Object.keys(scheme.finishOf).length,
    w: toWire(scheme),
  };
  const next = [...list];
  if (existing >= 0) next[existing] = record;
  else next.push(record);

  const wrote = writeLibrary(next);
  if (!wrote.ok) return wrote;
  const { w: _w, ...meta } = record;
  return { ok: true, saved: meta };
}

/** Null when no save has that id — a stale button, or another tab deleted it. */
export function loadSaved(id: string, model: HouseModel): Scheme | null {
  const found = readLibrary().find((r) => r.id === id);
  return found ? fromWire(found.w, model) : null;
}

export function deleteSaved(id: string): void {
  const list = readLibrary();
  const next = list.filter((r) => r.id !== id);
  if (next.length !== list.length) writeLibrary(next);
}

// ── Files ────────────────────────────────────────────────────────────────────

/**
 * A scheme as a file: readable JSON, not the base64 the URL uses.
 *
 * This is the answer to a scheme outgrowing a link. A file has no size limit
 * worth worrying about, it survives clearing site data, and it can be mailed to
 * someone or kept next to the drawings. It is plain and indented on purpose —
 * the whole point of the model being hand-verifiable is lost if the scheme laid
 * over it is an opaque blob.
 */
export function toFile(name: string, scheme: Scheme, savedAt?: string): string {
  return `${JSON.stringify(
    {
      kind: FILE_KIND,
      version: 1,
      name: name.trim() || "Untitled",
      /*
       * When the SCHEME was made, not when the file was written.
       *
       * Downloading a named save should hand over that save, timestamp
       * included — otherwise five files exported in one sitting all claim the
       * same moment and the one thing distinguishing them is lost. Defaults to
       * now, which is right for exporting whatever is currently on screen.
       */
      savedAt: savedAt ?? new Date().toISOString(),
      scheme: toWire(scheme),
    },
    null,
    2,
  )}\n`;
}

/**
 * Read a file back, or a pasted payload.
 *
 * Three accepted shapes, because all three are things someone will actually
 * hand this: a file written by `toFile`, a bare wire object (hand-edited, or
 * pulled out of an older file), and the base64 payload from a `?s=` link, which
 * is what you get by pasting a share link that turned out to be too long.
 */
export function fromFile(
  text: string,
  model: HouseModel,
): { name: string | null; scheme: Scheme } | null {
  const trimmed = text.trim();
  if (!trimmed) return null;

  let parsed: unknown = null;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    // Not JSON. A pasted link or payload is the other thing it might be.
    const payload = trimmed.includes(`${URL_PARAM}=`)
      ? (/[?&]s=([A-Za-z0-9\-_]+)/.exec(trimmed)?.[1] ?? null)
      : trimmed;
    if (!payload) return null;
    const scheme = decode(payload, model);
    return scheme.furniture.length || Object.keys(scheme.finishOf).length
      ? { name: null, scheme }
      : null;
  }

  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
  const outer = parsed as { kind?: unknown; name?: unknown; scheme?: unknown };
  // A file that names itself something else is refused rather than coerced —
  // reading an unrelated .json as a scheme yields an empty one, and "loaded
  // successfully, and it was empty" is a confusing lie.
  if (typeof outer.kind === "string" && outer.kind !== FILE_KIND) return null;

  const wire = outer.scheme !== undefined ? outer.scheme : parsed;
  return {
    name: typeof outer.name === "string" && outer.name.trim() ? outer.name.trim() : null,
    scheme: fromWire(wire, model),
  };
}

/**
 * Drop the `?s=` payload from the address bar.
 *
 * Called after loading a saved scheme. Without it, a viewer who arrived by
 * shared link, then loaded one of their own saves, would get the LINK back on
 * the next reload — because the URL deliberately wins on load. Their save
 * would look like it had silently reverted.
 */
export function clearUrlScheme(): void {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  if (!url.searchParams.has(URL_PARAM)) return;
  url.searchParams.delete(URL_PARAM);
  window.history.replaceState(null, "", url.toString());
}

/** A link that reopens this arrangement, or null if it will not fit in one. */
export function shareLink(scheme: Scheme): string | null {
  if (typeof window === "undefined") return null;
  const payload = encode(scheme);
  if (payload === null) return null;
  const url = new URL(window.location.href);
  url.searchParams.set(URL_PARAM, payload);
  return url.toString();
}
