/**
 * Pick a wall in the 3D view, then give it a finish.
 *
 * Which wall gets which material is NOT in the drawings. The elevation leader
 * notes name the materials — "MANUFACTURED ADHERED STONE VENEER SIDING",
 * "FIBER CEMENT HORIZONTAL SIDING - GRAY" — but never tag a wall with one, and
 * the `A-WALL-PATT` hatches carry Revit's generic `FP_1`/`FP_2` ids rather than
 * material names. So this is a decision to be made by hand, which is exactly
 * what the panel is for.
 */
import { FINISHES } from "../scene/textures";
import type { HouseModel } from "../model/schema";
import { formatFeetInches } from "../model/format";

export interface FinishPaletteProps {
  model: HouseModel;
  /** Wall currently selected in the 3D view, if any. */
  selectedWall: string | null;
  finishOf: Readonly<Record<string, string>>;
  onAssign: (wallId: string, finishId: string | null) => void;
  /** Apply to every wall of the selected wall's kind at once. */
  onAssignKind: (kind: string, finishId: string | null) => void;
  onClearAll: () => void;
  onClose: () => void;
}

export function FinishPalette({
  model,
  selectedWall,
  finishOf,
  onAssign,
  onAssignKind,
  onClearAll,
  onClose,
}: FinishPaletteProps) {
  const wall = model.walls.find((w) => w.id === selectedWall) ?? null;
  const current = wall ? (finishOf[wall.id] ?? null) : null;
  const painted = Object.keys(finishOf).length;

  const lengthFt = wall ? Math.hypot(wall.end[0] - wall.start[0], wall.end[1] - wall.start[1]) : 0;

  return (
    <div className="flex h-full w-full flex-col">
      <div className="flex items-center gap-2 border-b border-neutral-200 px-4 py-2">
        <span className="text-sm font-medium">Exterior finishes</span>
        <span className="text-xs text-neutral-500">
          {painted === 0
            ? "nothing painted yet"
            : `${painted} wall${painted === 1 ? "" : "s"} painted`}
        </span>
        <button
          type="button"
          onClick={onClose}
          className="ml-auto rounded px-2 py-1 text-xs text-neutral-600 hover:bg-neutral-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900"
        >
          Close
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {wall === null ? (
          <p className="rounded border border-dashed border-neutral-300 p-4 text-sm text-neutral-600">
            Click a wall in the 3D view to select it, then choose a finish.
            <span className="mt-2 block text-xs text-neutral-500">
              The drawings name the materials but never say which wall gets which — that part
              isn&rsquo;t in the CAD, so it&rsquo;s yours to decide.
            </span>
          </p>
        ) : (
          <>
            <div className="mb-3 rounded bg-neutral-100 px-3 py-2 text-xs text-neutral-700">
              <div className="font-medium text-neutral-900">{wall.id}</div>
              <div>
                {wall.kind.replace("-", " ")} · {formatFeetInches(lengthFt)} long ·{" "}
                {formatFeetInches(wall.thickness)} thick · {wall.level}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {FINISHES.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => onAssign(wall.id, f.id)}
                  aria-pressed={current === f.id}
                  className={`flex items-center gap-2 rounded border px-2 py-2 text-left text-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900 ${
                    current === f.id
                      ? "border-neutral-900 bg-neutral-900 text-white"
                      : "border-neutral-300 bg-white text-neutral-800 hover:border-neutral-500"
                  }`}
                >
                  <span
                    aria-hidden
                    className="h-7 w-7 shrink-0 rounded border border-black/20"
                    style={{ background: f.swatch }}
                  />
                  <span>
                    {f.label}
                    <span className="block text-[10px] opacity-60">
                      {/* Tile size in feet is the whole point: the pattern is
                          drawn at true scale, so 8" courses really are 8". */}
                      {formatFeetInches(f.tileFt[0])} × {formatFeetInches(f.tileFt[1])}
                    </span>
                  </span>
                </button>
              ))}
            </div>

            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={current === null}
                onClick={() => onAssign(wall.id, null)}
                className="rounded bg-neutral-200 px-3 py-1 text-xs text-neutral-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900 disabled:opacity-40"
              >
                Reset this wall
              </button>
              <button
                type="button"
                disabled={current === null}
                onClick={() => current && onAssignKind(wall.kind, current)}
                className="rounded bg-neutral-200 px-3 py-1 text-xs text-neutral-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900 disabled:opacity-40"
              >
                Apply to all {wall.kind.replace("-", " ")}
              </button>
            </div>
          </>
        )}

        {painted > 0 && (
          <button
            type="button"
            onClick={onClearAll}
            className="mt-4 rounded px-3 py-1 text-xs text-red-800 hover:bg-red-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-700"
          >
            Clear all finishes
          </button>
        )}
      </div>
    </div>
  );
}
