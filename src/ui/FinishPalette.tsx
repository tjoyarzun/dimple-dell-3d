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
import { useMemo, useState } from "react";
import { FINISHES, ROOF_FINISHES, WALL_FINISHES, WALL_FINISH_FAMILIES } from "../scene/textures";
import { THEMES, UNPAINTED, isFixedScheme, shippedScheme, type SchemeChoice } from "../scene/themes";
import type { HouseModel } from "../model/schema";
import { formatFeetInches } from "../model/format";
import { Panel, PanelHeader, Action, IconButton, CloseIcon } from "./primitives";

export interface FinishPaletteProps {
  model: HouseModel;
  /** Wall currently selected in the 3D view, if any. */
  selectedWall: string | null;
  finishOf: Readonly<Record<string, string>>;
  onAssign: (wallId: string, finishId: string | null) => void;
  /** Apply to every wall of the selected wall's kind at once. */
  onAssignKind: (kind: string, finishId: string | null) => void;
  /** The chosen roof covering, or undefined for the default. */
  roofFinish?: string;
  onRoofFinish: (finishId: string | undefined) => void;
  onClearAll: () => void;
  /** Paint the whole exterior from a pre-set scheme, or strip it back. */
  onApplyTheme: (choice: SchemeChoice) => void;
  onClose: () => void;
}

/**
 * One swatch button's classes, shared by the wall grid and the roof grid so the
 * two cannot drift apart visually.
 */
function swatchClass(active: boolean): string {
  return (
    "flex items-center gap-2 rounded-xl border px-1.5 py-1.5 text-left text-xs transition " +
    "focus:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900 " +
    (active
      ? "border-neutral-900 bg-neutral-900 text-white shadow-sm"
      : "border-black/10 bg-white/70 text-neutral-800 hover:border-neutral-400 hover:bg-white")
  );
}

export function FinishPalette({
  model,
  selectedWall,
  finishOf,
  onAssign,
  onAssignKind,
  roofFinish,
  onRoofFinish,
  onClearAll,
  onApplyTheme,
  onClose,
}: FinishPaletteProps) {
  // Resolved against the model, so it costs one pass rather than one per render.
  const shipped = useMemo(() => shippedScheme(model), [model]);
  const wall = model.walls.find((w) => w.id === selectedWall) ?? null;
  const current = wall ? (finishOf[wall.id] ?? null) : null;
  const painted = Object.keys(finishOf).length;
  // One click used to unpaint every wall in the house with nothing to stop it
  // and no way back. Undo covers it now; the second click is still cheaper
  // than repainting 88 walls.
  const [armed, setArmed] = useState(false);

  const lengthFt = wall ? Math.hypot(wall.end[0] - wall.start[0], wall.end[1] - wall.start[1]) : 0;

  return (
    /*
     * Floats top-left, clear of the controls at bottom-left and the plan card
     * on the right. Capped in height so it never reaches the controls: three
     * cards that can overlap are worse than one panel that was too wide.
     */
    <Panel className="left-4 top-4 max-h-[calc(100dvh-11rem)] w-[min(21rem,86vw)]">
      <PanelHeader
        title="Exterior finishes"
        subtitle={
          painted === 0
            ? "nothing painted yet"
            : `${painted} wall${painted === 1 ? "" : "s"} painted`
        }
      >
        <IconButton onClick={onClose} title="Close finishes">
          <CloseIcon />
        </IconButton>
      </PanelHeader>

      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {/* Themes first, and always visible.
            Painting 93 walls one at a time is a poor way to START, so the
            panel opens on something you can click. Each one paints the whole
            exterior; every wall stays individually paintable afterwards. */}
        <div className="mb-3">
          <div className="mb-1 text-[10px] font-medium uppercase tracking-wide text-neutral-500">
            Start from a scheme
          </div>
          <div className="grid gap-1.5">
            {/* The unpainted building leads the list. It is the state the
                viewer opens in, so it needs a way back that is as easy to
                find as the way out — and it clears rather than paints, which
                is why it carries its own swatches. See `DEFAULT_SCHEME`. */}
            {[shipped, UNPAINTED, ...THEMES].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => onApplyTheme(t)}
                title={
                  isFixedScheme(t)
                    ? t.finishOf === UNPAINTED.finishOf
                      ? "Strips every wall and roof finish back to the bare model"
                      : "Restores the wall and roof finishes this model opens with; furniture is left alone"
                    : "Paints every exterior wall; each stays paintable afterwards"
                }
                className="flex items-center gap-2 rounded-xl border border-black/10 bg-white/70 px-2 py-1.5 text-left transition hover:border-neutral-400 hover:bg-white focus:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900"
              >
                <span
                  aria-hidden
                  className="flex shrink-0 overflow-hidden rounded-lg border border-black/20"
                >
                  {(isFixedScheme(t)
                    ? t.swatches
                    : [t.site, t.plinth, t.base, t.garage, t.accent].map(
                        (id) => FINISHES.find((f) => f.id === id)?.swatch ?? "#ccc",
                      )
                  ).map((swatch, i) => (
                    <span key={i} className="h-6 w-2" style={{ background: swatch }} />
                  ))}
                </span>
                <span className="leading-tight">
                  <span className="block text-xs font-medium text-neutral-900">{t.label}</span>
                  <span className="block text-[10px] text-neutral-500">{t.note}</span>
                </span>
              </button>
            ))}
          </div>
        </div>

        {/*
          The roof, which needs no wall selected.
          
          Its own control rather than a click target in the 3D view: the roof is
          one merged mesh across all six planes and takes one covering, so there
          is nothing to select. A103 calls for standing seam throughout, and
          five of the six planes fall at 1:12 — which is why the list is seams
          and membranes, and no shingle.
        */}
        <div className="mb-3">
          <div className="mb-1 text-[10px] font-medium uppercase tracking-wide text-neutral-500">
            Roof
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => onRoofFinish(undefined)}
              aria-pressed={roofFinish === undefined}
              className={swatchClass(roofFinish === undefined)}
            >
              <span
                aria-hidden
                className="h-4 w-4 shrink-0 rounded border border-black/10"
                style={{ background: "#8f979b" }}
              />
              <span className="truncate">Light zinc (default)</span>
            </button>
            {ROOF_FINISHES.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => onRoofFinish(f.id)}
                aria-pressed={roofFinish === f.id}
                className={swatchClass(roofFinish === f.id)}
              >
                <span
                  aria-hidden
                  className="h-4 w-4 shrink-0 rounded border border-black/10"
                  style={{ background: f.swatch }}
                />
                <span className="truncate">{f.label.replace("Standing seam, ", "Seam · ")}</span>
              </button>
            ))}
          </div>
        </div>

        {wall === null ? (
          <p className="rounded-xl border border-dashed border-neutral-300 p-3 text-sm text-neutral-600">
            Or click a wall in the 3D view to select it, then choose a finish.
            <span className="mt-2 block text-xs text-neutral-500">
              The drawings name the materials but never say which wall gets which — that part
              isn&rsquo;t in the CAD, so it&rsquo;s yours to decide.
            </span>
          </p>
        ) : (
          <>
            <div className="mb-3 rounded-xl bg-neutral-500/10 px-3 py-2 text-xs text-neutral-700">
              <div className="font-medium text-neutral-900">{wall.id}</div>
              <div>
                {wall.kind.replace("-", " ")} · {formatFeetInches(lengthFt)} long ·{" "}
                {formatFeetInches(wall.thickness)} thick · {wall.level}
              </div>
            </div>

            {/* Grouped by family. Fifty-four swatches in one grid is a wall of
                colour with no way in; by family you scan to Painted timber or
                Render and compare within it. Roofing is excluded — it has its
                own control above, because a standing seam is not a wall
                finish and the wall finishes would not shed water. */}
            {WALL_FINISH_FAMILIES.map((family) => (
              <div key={family} className="mb-3">
                <div className="mb-1 text-[10px] font-medium uppercase tracking-wide text-neutral-500">
                  {family}
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {WALL_FINISHES.filter((f) => f.family === family).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => onAssign(wall.id, f.id)}
                      aria-pressed={current === f.id}
                      title={`${formatFeetInches(f.tileFt[0])} × ${formatFeetInches(f.tileFt[1])} tile, drawn at true scale`}
                      className={swatchClass(current === f.id)}
                    >
                      <span
                        aria-hidden
                        className="h-6 w-6 shrink-0 rounded-lg border border-black/20"
                        style={{ background: f.swatch }}
                      />
                      <span className="leading-tight">{f.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            ))}

            <div className="mt-3 flex flex-wrap gap-1.5">
              <Action disabled={current === null} onClick={() => onAssign(wall.id, null)}>
                Reset this wall
              </Action>
              <Action
                disabled={current === null}
                onClick={() => current && onAssignKind(wall.kind, current)}
              >
                Apply to all {wall.kind.replace("-", " ")}
              </Action>
            </div>
          </>
        )}

        {painted > 0 && (
          <div className="mt-4 flex flex-wrap items-center gap-1.5">
            {armed ? (
              <>
                <Action
                  tone="danger"
                  onClick={() => {
                    onClearAll();
                    setArmed(false);
                  }}
                >
                  Unpaint all {painted}?
                </Action>
                <Action onClick={() => setArmed(false)}>Keep them</Action>
              </>
            ) : (
              <Action tone="danger" onClick={() => setArmed(true)}>
                Clear all wall finishes
              </Action>
            )}
          </div>
        )}
      </div>
    </Panel>
  );
}
