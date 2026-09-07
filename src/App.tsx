import { Component, useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Analytics } from "@vercel/analytics/react";
import { loadModel } from "./model/loadModel";
import type { HouseModel } from "./model/schema";
import { Scene } from "./scene/Scene";
import { RoomList } from "./ui/RoomList";
import { PlanView } from "./plan/PlanView";
import { FinishPalette } from "./ui/FinishPalette";
import { FurniturePanel } from "./furniture/FurniturePanel";
import { FurnitureLayer } from "./furniture/FurnitureLayer";
import { CATALOGUE_BY_KIND } from "./furniture/catalogue";
import { loadScheme, saveScheme, shareLink, type Scheme } from "./state/scheme";
import {
  usePrefersReducedMotion,
  useWebGL2Support,
  useDebugFlag,
  useWalkSupported,
  usePresentMode,
} from "./ui/hooks";
import { CAMERA_PRESETS } from "./scene/cameraPresets";

/**
 * A malformed model must show its error, not a white screen. loadModel throws a
 * ModelError carrying the zod issues; render them as readable text.
 */
class ModelBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <main className="mx-auto max-w-3xl p-8">
          <h1 className="mb-2 text-xl font-semibold text-red-700">The house model is invalid</h1>
          <p className="mb-4 text-sm text-neutral-600">
            <code>src/model/house.model.json</code> failed validation. Nothing is rendered because a
            partial model would be misleading.
          </p>
          <pre className="overflow-x-auto whitespace-pre-wrap rounded border border-red-200 bg-red-50 p-4 text-xs text-red-900">
            {this.state.error.message}
          </pre>
        </main>
      );
    }
    return this.props.children;
  }
}

function Viewer({ model }: { model: HouseModel }) {
  const reducedMotion = usePrefersReducedMotion();
  const webgl2 = useWebGL2Support();
  const debug = useDebugFlag();
  const walkSupported = useWalkSupported();
  const { present, toggle: togglePresent, exit: exitPresent } = usePresentMode();

  const allLevels = useMemo(() => model.levels.map((l) => l.id), [model]);
  const [visibleLevels, setVisibleLevels] = useState<string[]>(allLevels);
  // Lights the faces the default camera looks at; 145 put the sun behind it.
  const [sunAzimuth, setSunAzimuth] = useState(35);
  const [sunElevation, setSunElevation] = useState(46);
  const [stats, setStats] = useState({ wallCount: 0, meshCount: 0 });
  const [showRooms, setShowRooms] = useState(false);
  const [planLevel, setPlanLevel] = useState<string | null>(null);
  const [showPlanDims, setShowPlanDims] = useState(true);
  const [showDerived, setShowDerived] = useState(true);
  const [scheme, setScheme] = useState<Scheme>(() => loadScheme(model));
  const [showFinishes, setShowFinishes] = useState(false);
  const [selectedWall, setSelectedWall] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [selectedPiece, setSelectedPiece] = useState<string | null>(null);
  const [showClearance, setShowClearance] = useState(true);
  const [planWide, setPlanWide] = useState(false);
  const [showCatalogue, setShowCatalogue] = useState(false);

  /**
   * Bearings a piece can snap to: every direction a wall of this building runs.
   * Three blocks at 69.7, 80 and 10.2 degrees means no wall-parallel angle is a
   * round number, so snapping is the only practical way to line something up.
   */
  const snapAngles = useMemo(
    () => model.frames.flatMap((f) => [0, 90, 180, 270].map((q) => (f.rotationDeg + q) % 360)),
    [model.frames],
  );

  const addPiece = useCallback(
    (kind: string) => {
      const item = CATALOGUE_BY_KIND.get(kind);
      const level = planLevel ?? model.levels[0]!.id;
      if (!item) return;
      // Land it in the middle of this level's floor, where it is certainly
      // visible and easy to grab, rather than at the plan origin.
      const rects = model.levels.find((l) => l.id === level)?.slab ?? [];
      const at: [number, number] = rects.length
        ? [
            rects.reduce((s2, r) => s2 + r[0] + r[2] / 2, 0) / rects.length,
            rects.reduce((s2, r) => s2 + r[1] + r[3] / 2, 0) / rects.length,
          ]
        : [0, 0];
      const id = `${kind}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
      setScheme((s2) => ({
        ...s2,
        furniture: [
          ...s2.furniture,
          { id, kind, level, at, size: item.size, heightFt: item.heightFt, rotationDeg: 0 },
        ],
      }));
      setSelectedPiece(id);
    },
    [model.levels, planLevel],
  );

  const updatePiece = useCallback((id: string, patch: Partial<(typeof scheme)["furniture"][number]>) => {
    setScheme((s2) => ({
      ...s2,
      furniture: s2.furniture.map((p) => (p.id === id ? { ...p, ...patch } : p)),
    }));
  }, []);

  const rotatePiece = useCallback(
    (id: string, deg: number) => {
      setScheme((s2) => ({
        ...s2,
        furniture: s2.furniture.map((p) => (p.id === id ? { ...p, rotationDeg: deg } : p)),
      }));
    },
    [],
  );

  const removePiece = useCallback((id: string) => {
    setScheme((s2) => ({ ...s2, furniture: s2.furniture.filter((p) => p.id !== id) }));
    setSelectedPiece((cur) => (cur === id ? null : cur));
  }, []);

  // Autosave on every change: closing the tab should never lose an arrangement.
  useEffect(() => saveScheme(scheme), [scheme]);

  const onPickWall = useCallback((id: string | null) => {
    setSelectedWall(id);
    if (id) setShowFinishes(true);
  }, []);

  const assignFinish = useCallback((wallId: string, finishId: string | null) => {
    setScheme((s) => {
      const finishOf = { ...s.finishOf };
      if (finishId) finishOf[wallId] = finishId;
      else delete finishOf[wallId];
      return { ...s, finishOf };
    });
  }, []);

  const assignKind = useCallback(
    (kind: string, finishId: string | null) => {
      setScheme((s) => {
        const finishOf = { ...s.finishOf };
        for (const w of model.walls) {
          if (w.kind !== kind) continue;
          if (finishId) finishOf[w.id] = finishId;
          else delete finishOf[w.id];
        }
        return { ...s, finishOf };
      });
    },
    [model.walls],
  );

  const onCopyLink = useCallback(() => {
    const link = shareLink(scheme);
    if (!link) {
      setCopied("Too large to share as a link");
      return;
    }
    void navigator.clipboard
      .writeText(link)
      .then(() => setCopied("Link copied"))
      .catch(() => setCopied("Copy failed — check clipboard permission"));
  }, [scheme]);

  // Clear the toast a few seconds after it appears.
  useEffect(() => {
    if (copied === null) return;
    const t = setTimeout(() => setCopied(null), 2600);
    return () => clearTimeout(t);
  }, [copied]);
  const [walkLevel, setWalkLevel] = useState<string | null>(null);
  const [showRoof, setShowRoof] = useState(true);
  const [currentRoom, setCurrentRoom] = useState<string | null>(null);
  const [view, setView] = useState(
    () => new URLSearchParams(window.location.search).get("view") ?? "iso",
  );

  const onStats = useCallback((s: { wallCount: number; meshCount: number }) => setStats(s), []);
  const onExitWalk = useCallback(() => setWalkLevel(null), []);
  const onWalkLevelChange = useCallback((id: string) => setWalkLevel(id), []);
  const onRoomChange = useCallback((r: string | null) => setCurrentRoom(r), []);

  const toggleLevel = (id: string): void =>
    setVisibleLevels((cur) =>
      cur.includes(id)
        ? cur.filter((l) => l !== id)
        : [...allLevels].filter((l) => cur.includes(l) || l === id),
    );

  // Esc is the one key everyone tries. Pointer lock owns it in walk mode, so
  // this only acts when the walkthrough is not running.
  useEffect(() => {
    if (!present) return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape" && walkLevel === null) exitPresent();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [present, walkLevel, exitPresent]);

  if (webgl2 === false) {
    return (
      <main className="mx-auto max-w-3xl p-8">
        <h1 className="mb-2 text-xl font-semibold">3D is unavailable in this browser</h1>
        <p className="mb-6 text-sm text-neutral-600">
          This viewer needs WebGL2. The room schedule below is the same information in text form.
        </p>
        <RoomList model={model} />
      </main>
    );
  }

  return (
    <div className="relative h-dvh w-full overflow-hidden bg-neutral-200">
      {webgl2 === true && (
        <Scene
          model={model}
          visibleLevels={visibleLevels}
          sunAzimuth={sunAzimuth}
          sunElevation={sunElevation}
          reducedMotion={reducedMotion}
          debug={debug}
          view={view}
          showRoof={showRoof}
          finishOf={scheme.finishOf}
          onPickWall={onPickWall}
          furniture={scheme.furniture}
          selectedFurniture={selectedPiece}
          onSelectFurniture={setSelectedPiece}
          walkLevel={walkLevel}
          onExitWalk={onExitWalk}
          onWalkLevelChange={onWalkLevelChange}
          onRoomChange={onRoomChange}
          onStats={onStats}
        />
      )}

      {/* Title block */}
      {!present && (
      <header className="pointer-events-none absolute left-0 top-0 p-5">
        <h1 className="text-lg font-semibold tracking-tight text-neutral-900 drop-shadow-sm">
          {model.project.name}
        </h1>
        <p className="text-xs text-neutral-700 drop-shadow-sm">Sandy, Utah</p>
      </header>
      )}

      {/*
        Presentation mode: one small button, and it fades until hovered. On a
        television there is nothing to click with anyway, so the only job is to
        leave a way back on a laptop without putting furniture on the screen.
      */}
      {present && (
        <button
          type="button"
          onClick={exitPresent}
          className="absolute right-3 top-3 z-20 rounded bg-neutral-900/30 px-3 py-1.5 text-xs text-white/70 opacity-30 transition hover:bg-neutral-900/70 hover:opacity-100 focus:opacity-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
        >
          Exit &middot; Esc
        </button>
      )}

      {/* Controls */}
      {!present && (
      <div className="absolute inset-x-0 bottom-0 flex max-h-[45dvh] flex-wrap items-center gap-x-5 gap-y-2 overflow-y-auto bg-white/85 px-4 py-2 text-sm backdrop-blur sm:px-5 sm:py-3">
        <fieldset className="flex items-center gap-2">
          <legend className="sr-only">Visible levels</legend>
          <span className="text-xs font-medium uppercase tracking-wide text-neutral-500">
            Levels
          </span>
          {model.levels.map((l) => (
            <button
              key={l.id}
              type="button"
              onClick={() => toggleLevel(l.id)}
              aria-pressed={visibleLevels.includes(l.id)}
              className={`rounded px-3 py-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900 ${
                visibleLevels.includes(l.id)
                  ? "bg-neutral-900 text-white"
                  : "bg-neutral-200 text-neutral-700"
              }`}
            >
              {l.name}
            </button>
          ))}
        </fieldset>

        <fieldset className="flex items-center gap-1">
          <legend className="sr-only">Camera view</legend>
          <span className="text-xs font-medium uppercase tracking-wide text-neutral-500">View</span>
          {CAMERA_PRESETS.map((p, i) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setView(p.id)}
              aria-pressed={view === p.id}
              title={`Press ${i + 1}`}
              className={`rounded px-2 py-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900 ${
                view === p.id ? "bg-neutral-900 text-white" : "bg-neutral-200 text-neutral-700"
              }`}
            >
              {p.label}
            </button>
          ))}
        </fieldset>

        <label className="flex items-center gap-2">
          <span className="text-xs font-medium uppercase tracking-wide text-neutral-500">Sun</span>
          <input
            type="range"
            min={0}
            max={360}
            value={sunAzimuth}
            onChange={(e) => setSunAzimuth(Number(e.target.value))}
            aria-label="Sun direction in degrees"
            className="w-32"
          />
          <input
            type="range"
            min={5}
            max={85}
            value={sunElevation}
            onChange={(e) => setSunElevation(Number(e.target.value))}
            aria-label="Sun height above horizon in degrees"
            className="w-24"
          />
        </label>

        <button
          type="button"
          onClick={() => setShowRoof((v) => !v)}
          aria-pressed={showRoof}
          className={`rounded px-3 py-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900 ${
            showRoof ? "bg-neutral-900 text-white" : "bg-neutral-200 text-neutral-700"
          }`}
        >
          Roof
        </button>

        <fieldset className="flex items-center gap-1">
          <legend className="sr-only">Plan and measurements</legend>
          <span className="text-xs font-medium uppercase tracking-wide text-neutral-500">Plan</span>
          {model.levels.map((l) => (
            <button
              key={l.id}
              type="button"
              onClick={() => setPlanLevel((cur) => (cur === l.id ? null : l.id))}
              aria-pressed={planLevel === l.id}
              className={`rounded px-2 py-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900 ${
                planLevel === l.id ? "bg-sky-800 text-white" : "bg-neutral-200 text-neutral-700"
              }`}
            >
              {l.id}
            </button>
          ))}
        </fieldset>

        {walkSupported ? (
          <fieldset className="flex items-center gap-1">
            <legend className="sr-only">Walk through a level</legend>
            <span className="text-xs font-medium uppercase tracking-wide text-neutral-500">
              Walk
            </span>
            {model.levels.map((l) => (
              <button
                key={l.id}
                type="button"
                onClick={() => {
                  const next = walkLevel === l.id ? null : l.id;
                  setWalkLevel(next);
                  // Inside the house the roof only blocks the light.
                  if (next !== null) setShowRoof(false);
                }}
                aria-pressed={walkLevel === l.id}
                className={`rounded px-2 py-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900 ${
                  walkLevel === l.id
                    ? "bg-emerald-700 text-white"
                    : "bg-neutral-200 text-neutral-700"
                }`}
              >
                {l.id}
              </button>
            ))}
          </fieldset>
        ) : (
          /*
           * Say what is missing and why, rather than showing a button that does
           * nothing. Orbit still works here by touch, so this is a partial
           * experience, not a dead end.
           */
          <p className="text-xs text-neutral-600">
            <span className="font-medium text-neutral-800">Walkthrough needs a mouse.</span> Drag to
            orbit, pinch to zoom — open on a desktop to walk inside.
          </p>
        )}

        <button
          type="button"
          onClick={() => setShowFinishes((v) => !v)}
          aria-pressed={showFinishes}
          className={`rounded px-3 py-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900 ${
            showFinishes ? "bg-neutral-900 text-white" : "bg-neutral-200 text-neutral-700"
          }`}
        >
          Finishes
        </button>

        <button
          type="button"
          onClick={onCopyLink}
          className="rounded bg-neutral-200 px-3 py-1 text-neutral-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900"
        >
          {copied ?? "Copy link"}
        </button>

        <button
          type="button"
          onClick={() => setShowRooms((v) => !v)}
          aria-expanded={showRooms}
          className="rounded bg-neutral-200 px-3 py-1 text-neutral-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900"
        >
          {showRooms ? "Hide" : "Show"} room list
        </button>

        <button
          type="button"
          onClick={togglePresent}
          title="Full screen, no controls — for casting to a TV"
          className="rounded bg-neutral-200 px-3 py-1 text-neutral-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900"
        >
          Present
        </button>

        <span className="ml-auto text-xs text-neutral-500">
          {stats.wallCount} walls · {stats.meshCount} draw calls
          {reducedMotion && " · reduced motion"}
        </span>
      </div>
      )}

      {!present && walkLevel !== null && (
        <div className="pointer-events-none absolute inset-x-0 top-16 flex flex-col items-center gap-2">
          <div className="rounded bg-neutral-900/85 px-4 py-2 text-center text-sm text-white">
            <div className="font-medium">{currentRoom ?? "—"}</div>
            <div className="text-xs text-neutral-300">
              21 of 37 rooms have a traced area; elsewhere this is the nearest label
            </div>
          </div>
          <div className="rounded bg-white/85 px-3 py-1 text-xs text-neutral-700">
            Click to look · <kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> move ·{" "}
            <kbd>Shift</kbd> run · <kbd>Esc</kbd> exit · walk a stair to change level
          </div>
        </div>
      )}

      {!present && planLevel !== null && (
        <aside
          className={`absolute z-10 flex flex-col overflow-hidden rounded-t-lg border border-neutral-300 bg-white/95 shadow-2xl backdrop-blur sm:rounded-lg ${
            planWide
              ? "inset-x-0 bottom-0 top-14 sm:inset-x-4 sm:bottom-4 sm:top-4"
              : "inset-x-0 bottom-0 top-1/3 sm:inset-auto sm:bottom-16 sm:right-4 sm:h-[min(30rem,58dvh)] sm:w-[min(30rem,42vw)]"
          }`}
        >
          <div className="flex flex-wrap items-center gap-3 border-b border-neutral-200 px-4 py-2 text-sm">
            <span className="font-medium">
              {model.levels.find((l) => l.id === planLevel)?.name} &mdash; measurements
            </span>
            <label className="flex items-center gap-1.5 text-xs text-sky-900">
              <input
                type="checkbox"
                checked={showPlanDims}
                onChange={(e) => setShowPlanDims(e.target.checked)}
              />
              From the plans
            </label>
            <label className="flex items-center gap-1.5 text-xs text-neutral-600">
              <input
                type="checkbox"
                checked={showDerived}
                onChange={(e) => setShowDerived(e.target.checked)}
              />
              Derived (~)
            </label>
            <button
              type="button"
              onClick={() => setPlanWide((v) => !v)}
              aria-pressed={planWide}
              title={planWide ? "Shrink the plan" : "Expand the plan"}
              className="ml-auto rounded px-2 py-1 text-xs text-neutral-600 hover:bg-neutral-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900"
            >
              {planWide ? "Shrink" : "Expand"}
            </button>
            <button
              type="button"
              onClick={() => setPlanLevel(null)}
              className="rounded px-2 py-1 text-xs text-neutral-600 hover:bg-neutral-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900"
            >
              Close
            </button>
          </div>
          <div className="flex min-h-0 flex-1 flex-col">
            <PlanView
              model={model}
              level={planLevel}
              showPlanDimensions={showPlanDims}
              showDerived={showDerived}
              className="min-h-0 flex-1 bg-white p-2"
            >
              {(proj) => (
                <FurnitureLayer
                  pieces={scheme.furniture.filter((p) => p.level === planLevel)}
                  proj={proj}
                  selectedId={selectedPiece}
                  showClearance={showClearance}
                  snapAngles={snapAngles}
                  onSelect={setSelectedPiece}
                  onMove={(id, at) => updatePiece(id, { at })}
                  onRotate={rotatePiece}
                />
              )}
            </PlanView>

            {/* The catalogue is a drawer, not a permanent column: it is only
                needed for the moment you add something, and a fixed column made
                the panel wide enough to hide the model it is meant to help you
                judge. */}
            {showCatalogue && (
              <div className="max-h-[45%] shrink-0 overflow-y-auto border-t border-neutral-200">
                <FurniturePanel
                  level={planLevel}
                  levelName={model.levels.find((l) => l.id === planLevel)?.name ?? planLevel}
                  pieces={scheme.furniture}
                  selectedId={selectedPiece}
                  showClearance={showClearance}
                  onToggleClearance={setShowClearance}
                  onAdd={addPiece}
                  onUpdate={updatePiece}
                  onRemove={removePiece}
                  onClearLevel={() =>
                    setScheme((s2) => ({
                      ...s2,
                      furniture: s2.furniture.filter((p) => p.level !== planLevel),
                    }))
                  }
                />
              </div>
            )}

            <div className="flex shrink-0 items-center gap-2 border-t border-neutral-200 px-3 py-1.5 text-xs">
              <button
                type="button"
                onClick={() => setShowCatalogue((v) => !v)}
                aria-expanded={showCatalogue}
                className="rounded bg-neutral-900 px-2.5 py-1 text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900"
              >
                {showCatalogue ? "Hide furniture" : "Add furniture"}
              </button>
              {selectedPiece !== null && (
                <span className="text-neutral-500">
                  Drag to move &middot; drag the amber handle to rotate &mdash; it snaps to the
                  walls
                </span>
              )}
            </div>
          </div>
          <p className="border-t border-neutral-200 px-4 py-2 text-xs leading-relaxed text-neutral-500">
            <span className="font-medium text-sky-900">Blue</span> is the architect&rsquo;s own
            dimension &mdash; exact, and rounded to 1/8&quot; the way the sheet does.{" "}
            <span className="font-medium text-neutral-700">Grey ~</span> is computed from the
            extracted geometry and is only as good as it.
          </p>
        </aside>
      )}

      {!present && showFinishes && (
        <aside className="absolute inset-y-0 left-0 w-full border-r border-neutral-300 bg-white/95 backdrop-blur sm:w-80">
          <FinishPalette
            model={model}
            selectedWall={selectedWall}
            finishOf={scheme.finishOf}
            onAssign={assignFinish}
            onAssignKind={assignKind}
            onClearAll={() => setScheme((s) => ({ ...s, finishOf: {} }))}
            onClose={() => setShowFinishes(false)}
          />
        </aside>
      )}

      {!present && showRooms && (
        <aside className="absolute right-0 top-0 h-full w-80 overflow-y-auto border-l border-neutral-300 bg-white/95 p-5 backdrop-blur">
          <RoomList model={model} />
        </aside>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ModelBoundary>
      <Viewer model={loadModel()} />
      {/*
       * Vercel Web Analytics: how many people open the viewer, and from where.
       *
       * Sits OUTSIDE Viewer so a model that fails validation still counts as a
       * visit — otherwise the one failure worth knowing about is the one that
       * reports nothing.
       *
       * Cookieless and with no persistent identifier, which matters more than
       * usual here: the page is a floor plan of an occupied home, embedded on a
       * public site, so nothing about a visitor is stored or followed.
       *
       * It loads /_vercel/insights/script.js, an absolute path on the Vercel
       * origin. Unaffected by `base: "./"` in vite.config.ts, and unaffected by
       * being framed, because the iframe's own origin IS that deployment. In
       * local dev the script 404s and the component logs a debug notice; that is
       * expected and needs no guard.
       */}
      <Analytics />
    </ModelBoundary>
  );
}
