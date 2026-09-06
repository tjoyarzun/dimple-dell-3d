/**
 * The viewer's own edits: which wall got which finish, and where the furniture
 * went. Everything the model itself does not know.
 *
 * Two places at once, on purpose:
 *
 *   localStorage  survives a reload on this machine, and is written on every
 *                 change so nothing is lost by closing the tab.
 *   the URL       a "copy link" that opens exactly this arrangement on someone
 *                 else's screen. There is no backend, so the link IS the save
 *                 file. That puts a real ceiling on size — see `encode`.
 *
 * The URL wins on load. Opening a shared link must show what the sender saw,
 * not silently merge it into whatever the recipient had lying around.
 */
import type { HouseModel } from "../model/schema";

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
}

export const EMPTY_SCHEME: Scheme = { finishOf: {}, furniture: [] };

const STORAGE_KEY = "dimple-dell.scheme.v1";
const URL_PARAM = "s";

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
  f?: Record<string, string>;
  p?: PieceRow[];
}

/** Sub-inch precision is wasted bytes in a shared link. */
const r2 = (n: number): number => Math.round(n * 100) / 100;

function toWire(s: Scheme): Wire {
  const w: Wire = {};
  if (Object.keys(s.finishOf).length > 0) w.f = s.finishOf;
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

/**
 * Parse a payload back into a scheme.
 *
 * Every field is checked against the model, because this string came off a URL
 * and may be truncated, stale, or hand-edited. An unknown wall id or level is
 * dropped rather than carried — a scheme referring to geometry that no longer
 * exists should degrade quietly, not throw the viewer away.
 */
export function decode(payload: string, model: HouseModel): Scheme {
  let parsed: unknown;
  try {
    parsed = JSON.parse(b64urlDecode(payload));
  } catch {
    return EMPTY_SCHEME;
  }
  // JSON.parse happily returns a number, a string or an array. Each field has
  // to be shape-checked on its own before it is walked, or `{"p":3}` throws on
  // the for-of below.
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return EMPTY_SCHEME;
  const wire = parsed as Wire;

  const wallIds = new Set(model.walls.map((w) => w.id));
  const levelIds = new Set(model.levels.map((l) => l.id));

  const finishOf: Record<string, string> = {};
  const rawFinishes = wire.f;
  if (typeof rawFinishes === "object" && rawFinishes !== null && !Array.isArray(rawFinishes)) {
    for (const [wallId, finish] of Object.entries(rawFinishes)) {
      if (wallIds.has(wallId) && typeof finish === "string") finishOf[wallId] = finish;
    }
  }

  const furniture: FurniturePiece[] = [];
  const seen = new Set<string>();
  for (const row of Array.isArray(wire.p) ? wire.p : []) {
    if (!Array.isArray(row) || row.length < 9) continue;
    const [id, kind, level, x, y, w, h, tall, rot, label] = row as PieceRow;
    if (typeof id !== "string" || typeof kind !== "string") continue;
    if (!levelIds.has(level)) continue;
    if (![x, y, w, h, tall, rot].every((n) => typeof n === "number" && Number.isFinite(n))) continue;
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

  return { finishOf, furniture };
}

/** The URL's scheme if it carries one, else whatever this browser saved. */
export function loadScheme(model: HouseModel): Scheme {
  if (typeof window === "undefined") return EMPTY_SCHEME;

  const fromUrl = new URLSearchParams(window.location.search).get(URL_PARAM);
  // A shared link must show the sender's arrangement, not the recipient's.
  if (fromUrl) return decode(fromUrl, model);

  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved) return decode(saved, model);
  } catch {
    // Private windows and blocked site data both throw here. Not an error.
  }
  return EMPTY_SCHEME;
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

/** A link that reopens this arrangement, or null if it will not fit in one. */
export function shareLink(scheme: Scheme): string | null {
  if (typeof window === "undefined") return null;
  const payload = encode(scheme);
  if (payload === null) return null;
  const url = new URL(window.location.href);
  url.searchParams.set(URL_PARAM, payload);
  return url.toString();
}
