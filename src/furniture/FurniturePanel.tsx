/**
 * The two cards of furniture editing: the catalogue you add from, and the
 * exact size of the piece that's selected.
 *
 * Sizes are editable because a catalogue is a starting point, not a claim: the
 * sofa you own is not an 84" catalogue sofa. Both fields read and write in
 * inches, which is how furniture is actually specified and measured — feet with
 * a decimal ("6.33 ft") is a unit nobody uses with a tape measure. The handles
 * in the 3D view do the rough sizing; these boxes are for the exact number.
 */
import { useState } from "react";
import { CATALOGUE, CATEGORIES, CATALOGUE_BY_KIND } from "./catalogue";
import type { FurniturePiece } from "../state/scheme";
import { formatFeetInches } from "../model/format";

/** Feet <-> inches at the panel boundary; the model stays in feet throughout. */
const toIn = (ft: number): number => Math.round(ft * 12);
const fromIn = (inches: number): number => inches / 12;

const INPUT = "mt-0.5 w-full rounded border border-neutral-300 px-2 py-1 text-sm";

export interface SelectedPieceProps {
  piece: FurniturePiece;
  showClearance: boolean;
  onToggleClearance: (v: boolean) => void;
  onUpdate: (id: string, patch: Partial<FurniturePiece>) => void;
  onRemove: (id: string) => void;
}

export function SelectedPiece({
  piece,
  showClearance,
  onToggleClearance,
  onUpdate,
  onRemove,
}: SelectedPieceProps) {
  const size = (axis: 0 | 1, inches: number): [number, number] => {
    const next: [number, number] = [piece.size[0], piece.size[1]];
    next[axis] = Math.max(fromIn(1), fromIn(inches));
    return next;
  };
  return (
    <div className="px-4 py-3 text-sm">
      <div className="mb-2 font-medium">
        {piece.label ?? CATALOGUE_BY_KIND.get(piece.kind)?.label ?? piece.kind}
      </div>

      <div className="grid grid-cols-2 gap-2">
        <label className="text-xs text-neutral-600">
          Width (in)
          <input
            type="number"
            min={1}
            value={toIn(piece.size[0])}
            onChange={(e) => onUpdate(piece.id, { size: size(0, Number(e.target.value)) })}
            className={INPUT}
          />
        </label>
        <label className="text-xs text-neutral-600">
          Depth (in)
          <input
            type="number"
            min={1}
            value={toIn(piece.size[1])}
            onChange={(e) => onUpdate(piece.id, { size: size(1, Number(e.target.value)) })}
            className={INPUT}
          />
        </label>
        <label className="text-xs text-neutral-600">
          Height (in)
          <input
            type="number"
            min={1}
            value={toIn(piece.heightFt)}
            onChange={(e) =>
              onUpdate(piece.id, { heightFt: Math.max(fromIn(1), fromIn(Number(e.target.value))) })
            }
            className={INPUT}
          />
        </label>
        <label className="text-xs text-neutral-600">
          Rotation
          <input
            type="number"
            step={15}
            value={Math.round(piece.rotationDeg)}
            onChange={(e) =>
              onUpdate(piece.id, { rotationDeg: ((Number(e.target.value) % 360) + 360) % 360 })
            }
            className={INPUT}
          />
        </label>
      </div>

      <div className="mt-2 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => onUpdate(piece.id, { rotationDeg: (piece.rotationDeg + 90) % 360 })}
          className="rounded bg-neutral-200 px-2 py-1 text-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900"
        >
          Rotate 90&deg;
        </button>
        <button
          type="button"
          onClick={() => onRemove(piece.id)}
          title="Delete — or press Delete"
          className="rounded bg-red-100 px-2 py-1 text-xs text-red-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-700"
        >
          Delete
        </button>
        <span className="self-center text-xs text-neutral-500">
          {formatFeetInches(piece.size[0])} &times; {formatFeetInches(piece.size[1])}
        </span>
      </div>

      <label className="mt-2 flex items-center gap-1.5 text-xs text-neutral-600">
        <input
          type="checkbox"
          checked={showClearance}
          onChange={(e) => onToggleClearance(e.target.checked)}
        />
        Show 3&#39;-0&quot; clearance
      </label>
    </div>
  );
}

export interface FurnitureCatalogueProps {
  level: string;
  levelName: string;
  /** Pieces on this level, for the remove-all count. */
  onLevel: number;
  onAdd: (kind: string) => void;
  onClearLevel: () => void;
}

export function FurnitureCatalogue({
  level,
  levelName,
  onLevel,
  onAdd,
  onClearLevel,
}: FurnitureCatalogueProps) {
  /*
   * Which level's clear-all is armed, rather than a bare boolean.
   *
   * Storing the level makes the arming self-invalidating: switch to the other
   * floor and the half-pressed button disarms on its own, with no effect to
   * keep in sync. Undo covers this action now, but a click that removes every
   * piece on a floor is still worth a second one — the damage is invisible
   * until you look for something that is gone.
   */
  const [armed, setArmed] = useState<string | null>(null);
  const isArmed = armed === level;

  return (
    <div className="px-4 py-3 text-sm">
      <p className="mb-2 text-xs text-neutral-500">
        A new piece lands in the middle of the view. Sizes are real standard ones and every one is
        editable.
      </p>
      {CATEGORIES.map((cat) => (
        <div key={cat} className="mb-3">
          <div className="mb-1 text-xs font-medium uppercase tracking-wide text-neutral-500">
            {cat}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {CATALOGUE.filter((c) => c.category === cat).map((c) => (
              <button
                key={c.kind}
                type="button"
                onClick={() => onAdd(c.kind)}
                title={`${formatFeetInches(c.size[0])} × ${formatFeetInches(c.size[1])}`}
                className="flex items-center gap-1.5 rounded border border-neutral-300 bg-white px-2 py-1 text-xs hover:border-neutral-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900"
              >
                <span
                  aria-hidden
                  className="h-3 w-3 rounded-sm border border-black/20"
                  style={{ background: c.color }}
                />
                {c.label}
              </button>
            ))}
          </div>
        </div>
      ))}

      {onLevel > 0 && (
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              if (isArmed) {
                onClearLevel();
                setArmed(null);
              } else {
                setArmed(level);
              }
            }}
            className={`rounded px-2 py-1 text-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-red-700 ${
              isArmed ? "bg-red-600 text-white" : "text-red-800 hover:bg-red-50"
            }`}
          >
            {isArmed
              ? `Remove ${onLevel} piece${onLevel === 1 ? "" : "s"}?`
              : `Remove all on ${levelName}`}
          </button>
          {isArmed && (
            <button
              type="button"
              onClick={() => setArmed(null)}
              className="rounded px-2 py-1 text-xs text-neutral-600 hover:bg-neutral-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900"
            >
              Keep them
            </button>
          )}
        </div>
      )}
    </div>
  );
}
