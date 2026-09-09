/**
 * Add a piece, then adjust the one that's selected.
 *
 * Sizes are editable because a catalogue is a starting point, not a claim: the
 * sofa you own is not an 84" catalogue sofa. Both fields read and write in
 * inches, which is how furniture is actually specified and measured — feet with
 * a decimal ("6.33 ft") is a unit nobody uses with a tape measure.
 */
import { useState } from "react";
import { CATALOGUE, CATEGORIES, CATALOGUE_BY_KIND } from "./catalogue";
import type { FurniturePiece } from "../state/scheme";
import { formatFeetInches } from "../model/format";

export interface FurniturePanelProps {
  level: string;
  levelName: string;
  pieces: FurniturePiece[];
  selectedId: string | null;
  showClearance: boolean;
  onToggleClearance: (v: boolean) => void;
  onAdd: (kind: string) => void;
  onUpdate: (id: string, patch: Partial<FurniturePiece>) => void;
  onRemove: (id: string) => void;
  onClearLevel: () => void;
}

/** Feet <-> inches at the panel boundary; the model stays in feet throughout. */
const toIn = (ft: number): number => Math.round(ft * 12);
const fromIn = (inches: number): number => inches / 12;

export function FurniturePanel({
  level,
  levelName,
  pieces,
  selectedId,
  showClearance,
  onToggleClearance,
  onAdd,
  onUpdate,
  onRemove,
  onClearLevel,
}: FurniturePanelProps) {
  const onLevel = pieces.filter((p) => p.level === level);
  const selected = onLevel.find((p) => p.id === selectedId) ?? null;

  /*
   * Which level's clear-all is armed, rather than a bare boolean.
   *
   * Storing the level makes the arming self-invalidating: switch the plan to
   * the other floor and the half-pressed button disarms on its own, with no
   * effect to keep in sync. Undo covers this action now, but a click that
   * removes every piece on a floor is still worth a second one — the damage is
   * invisible until you look for something that is gone.
   */
  const [armed, setArmed] = useState<string | null>(null);
  const isArmed = armed === level;

  return (
    <div className="flex h-full flex-col text-sm">
      <div className="border-b border-neutral-200 px-4 py-2">
        <div className="flex items-center gap-2">
          <span className="font-medium">Furniture</span>
          <span className="text-xs text-neutral-500">
            {onLevel.length} on {levelName}
          </span>
        </div>
        <label className="mt-1 flex items-center gap-1.5 text-xs text-neutral-600">
          <input
            type="checkbox"
            checked={showClearance}
            onChange={(e) => onToggleClearance(e.target.checked)}
          />
          Show 3&#39;-0&quot; clearance around the selected piece
        </label>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {selected && (
          <div className="border-b border-neutral-200 bg-amber-50/60 px-4 py-3">
            <div className="mb-2 font-medium">
              {selected.label ?? CATALOGUE_BY_KIND.get(selected.kind)?.label ?? selected.kind}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <label className="text-xs text-neutral-600">
                Width (in)
                <input
                  type="number"
                  min={1}
                  value={toIn(selected.size[0])}
                  onChange={(e) =>
                    onUpdate(selected.id, {
                      size: [Math.max(fromIn(1), fromIn(Number(e.target.value))), selected.size[1]],
                    })
                  }
                  className="mt-0.5 w-full rounded border border-neutral-300 px-2 py-1 text-sm"
                />
              </label>
              <label className="text-xs text-neutral-600">
                Depth (in)
                <input
                  type="number"
                  min={1}
                  value={toIn(selected.size[1])}
                  onChange={(e) =>
                    onUpdate(selected.id, {
                      size: [selected.size[0], Math.max(fromIn(1), fromIn(Number(e.target.value)))],
                    })
                  }
                  className="mt-0.5 w-full rounded border border-neutral-300 px-2 py-1 text-sm"
                />
              </label>
              <label className="text-xs text-neutral-600">
                Height (in)
                <input
                  type="number"
                  min={1}
                  value={toIn(selected.heightFt)}
                  onChange={(e) =>
                    onUpdate(selected.id, {
                      heightFt: Math.max(fromIn(1), fromIn(Number(e.target.value))),
                    })
                  }
                  className="mt-0.5 w-full rounded border border-neutral-300 px-2 py-1 text-sm"
                />
              </label>
              <label className="text-xs text-neutral-600">
                Rotation
                <input
                  type="number"
                  step={15}
                  value={Math.round(selected.rotationDeg)}
                  onChange={(e) =>
                    onUpdate(selected.id, {
                      rotationDeg: ((Number(e.target.value) % 360) + 360) % 360,
                    })
                  }
                  className="mt-0.5 w-full rounded border border-neutral-300 px-2 py-1 text-sm"
                />
              </label>
            </div>

            <div className="mt-2 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() =>
                  onUpdate(selected.id, { rotationDeg: (selected.rotationDeg + 90) % 360 })
                }
                className="rounded bg-neutral-200 px-2 py-1 text-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900"
              >
                Rotate 90&deg;
              </button>
              <button
                type="button"
                onClick={() => onRemove(selected.id)}
                className="rounded bg-red-100 px-2 py-1 text-xs text-red-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-700"
              >
                Delete
              </button>
              <span className="self-center text-xs text-neutral-500">
                {formatFeetInches(selected.size[0])} &times; {formatFeetInches(selected.size[1])}
              </span>
            </div>
          </div>
        )}

        <div className="px-4 py-3">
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
        </div>

        {onLevel.length > 0 && (
          <div className="flex items-center gap-2 px-4 pb-4">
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
                ? `Remove ${onLevel.length} piece${onLevel.length === 1 ? "" : "s"}?`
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

      <p className="border-t border-neutral-200 px-4 py-2 text-xs text-neutral-500">
        Added pieces land in the middle of the plan &mdash; drag them where you want. Sizes are the
        real standard ones and every field is editable.
      </p>
    </div>
  );
}
