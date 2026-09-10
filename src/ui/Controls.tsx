/**
 * The floating control panel.
 *
 * Previously a full-width bar welded to the bottom of the window, which cost a
 * strip of the model at every screen size and could not be dismissed. This is a
 * card instead: it floats, it collapses to a single pill, and the model runs
 * behind it.
 *
 * The camera presets are gone. Six buttons for six fixed viewpoints is a lot of
 * chrome for something orbit already does better — you land on the overview and
 * drag from there. What survives is a single Recentre, which is a different
 * thing: a way back after you have orbited somewhere unhelpful.
 */
import { useCallback } from "react";
import { compassLabel } from "../scene/solar";
import type { HouseModel } from "../model/schema";
import {
  Panel,
  Group,
  Segmented,
  Pill,
  Action,
  IconButton,
  ChevronDown,
  SlidersIcon,
} from "./primitives";

export interface ControlsProps {
  model: HouseModel;
  open: boolean;
  onToggleOpen: () => void;

  visibleLevels: string[];
  onToggleLevel: (id: string) => void;

  showRoof: boolean;
  onToggleRoof: () => void;

  /** Sun bearing, degrees clockwise from plan north. */
  sunAzimuth: number;
  /** Sun height above the horizon, degrees. */
  sunElevation: number;
  onSunAzimuth: (v: number) => void;
  onSunElevation: (v: number) => void;

  planLevel: string | null;
  onPlanLevel: (id: string | null) => void;

  walkSupported: boolean;
  walkLevel: string | null;
  onWalkLevel: (id: string | null) => void;

  showFinishes: boolean;
  onToggleFinishes: () => void;

  showSaves: boolean;
  onToggleSaves: () => void;

  showRooms: boolean;
  onToggleRooms: () => void;

  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;

  onRecentre: () => void;
  onCopyLink: () => void;
  copied: string | null;
  onPresent: () => void;

  stats: { wallCount: number; meshCount: number };
  reducedMotion: boolean;
}

export function Controls(props: ControlsProps) {
  const {
    model,
    open,
    onToggleOpen,
    visibleLevels,
    onToggleLevel,
    showRoof,
    onToggleRoof,
    sunAzimuth,
    sunElevation,
    onSunAzimuth,
    onSunElevation,
    planLevel,
    onPlanLevel,
    walkSupported,
    walkLevel,
    onWalkLevel,
    showFinishes,
    onToggleFinishes,
    showSaves,
    onToggleSaves,
    showRooms,
    onToggleRooms,
    canUndo,
    canRedo,
    onUndo,
    onRedo,
    onRecentre,
    onCopyLink,
    copied,
    onPresent,
    stats,
    reducedMotion,
  } = props;

  const startWalk = useCallback(
    (id: string) => onWalkLevel(walkLevel === id ? null : id),
    [onWalkLevel, walkLevel],
  );

  if (!open) {
    return (
      <button
        type="button"
        onClick={onToggleOpen}
        className="absolute bottom-4 left-4 z-10 flex items-center gap-2 rounded-full border border-black/5 bg-white/80 px-4 py-2 text-xs font-medium text-neutral-800 shadow-lg backdrop-blur-md transition hover:bg-white focus:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900"
      >
        <SlidersIcon />
        Controls
      </button>
    );
  }

  return (
    <Panel className="bottom-4 left-4 right-4 max-h-[52dvh] overflow-y-auto sm:right-auto sm:max-w-[46rem]">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5 px-4 py-3">
        <Group label="Levels">
          <Segmented>
            {model.levels.map((l) => {
              const on = visibleLevels.includes(l.id);
              // The last visible level cannot be switched off — an empty scene
              // is indistinguishable from a crash.
              const only = on && visibleLevels.length === 1;
              return (
                <Pill
                  key={l.id}
                  active={on}
                  disabled={only}
                  onClick={() => onToggleLevel(l.id)}
                  title={only ? "One level has to stay visible" : undefined}
                >
                  {l.name.replace(" Level", "")}
                </Pill>
              );
            })}
          </Segmented>
        </Group>

        <Group label="Show">
          <Segmented>
            <Pill
              active={showRoof}
              onClick={onToggleRoof}
              disabled={walkLevel !== null}
              title={walkLevel !== null ? "Hidden while you are inside" : undefined}
            >
              Roof
            </Pill>
            <Pill active={showRooms} onClick={onToggleRooms}>
              Rooms
            </Pill>
          </Segmented>
        </Group>

        <Group label="Plan">
          <Segmented>
            {model.levels.map((l) => (
              <Pill
                key={l.id}
                tone="sky"
                active={planLevel === l.id}
                onClick={() => onPlanLevel(planLevel === l.id ? null : l.id)}
                title="Measurements and furniture"
              >
                {l.id}
              </Pill>
            ))}
          </Segmented>
        </Group>

        {walkSupported ? (
          <Group label="Walk">
            <Segmented>
              {model.levels.map((l) => (
                <Pill
                  key={l.id}
                  tone="emerald"
                  active={walkLevel === l.id}
                  onClick={() => startWalk(l.id)}
                >
                  {l.id}
                </Pill>
              ))}
            </Segmented>
          </Group>
        ) : (
          /*
           * Say what is missing and why, rather than showing a button that does
           * nothing. Orbit still works by touch, so this is a partial
           * experience, not a dead end.
           */
          <p className="text-xs text-neutral-600">
            <span className="font-medium text-neutral-800">Walkthrough needs a mouse.</span> Drag to
            orbit, pinch to zoom.
          </p>
        )}

        {/*
          Two sliders and a bearing, in one row.
          
          This replaced a solar study — date, time, solstice presets, a degree
          readout — which worked and cost three rows of a panel that floats
          over the model it exists to help you judge. What survives from it is
          the fix underneath: Lighting.tsx had north and south swapped against
          its own doc comment, so 180 now really is a southern sun.
          
          The bearing IS labelled, unlike the two anonymous sliders that were
          here before: "SSE 151" is the difference between placing the sun and
          guessing. The height needs no label; you can see it.
        */}
        <Group label="Sun">
          <input
            type="range"
            min={0}
            max={359}
            value={Math.round(sunAzimuth)}
            onChange={(e) => onSunAzimuth(Number(e.target.value))}
            aria-label="Sun bearing in degrees clockwise from north"
            className="h-1 w-24 accent-neutral-900"
          />
          <span className="w-14 shrink-0 tabular-nums text-[11px] text-neutral-600">
            {compassLabel(sunAzimuth)} {Math.round(sunAzimuth)}&deg;
          </span>
          <input
            type="range"
            min={1}
            max={89}
            value={Math.round(sunElevation)}
            onChange={(e) => onSunElevation(Number(e.target.value))}
            aria-label="Sun height above the horizon in degrees"
            className="h-1 w-16 accent-neutral-900"
          />
        </Group>

        {/*
          Undo sits with the actions rather than in a corner of its own,
          because it belongs to the same set of things you do to an
          arrangement. Both stay VISIBLE and go disabled at the ends of the
          stack — a control that appears only when it will work leaves you
          hunting for it, and the greyed pair is also how you learn the app has
          an undo at all.
        */}
        <Group label="Edit">
          <Segmented>
            <Pill onClick={onUndo} disabled={!canUndo} title="Undo — ⌘Z / Ctrl+Z">
              Undo
            </Pill>
            <Pill onClick={onRedo} disabled={!canRedo} title="Redo — ⇧⌘Z / Ctrl+Y">
              Redo
            </Pill>
          </Segmented>
        </Group>

        <div className="flex flex-wrap items-center gap-1.5">
          <Action active={showFinishes} onClick={onToggleFinishes}>
            Finishes
          </Action>
          <Action
            active={showSaves}
            onClick={onToggleSaves}
            title="Name and reload an arrangement, or save it to a file"
          >
            Saves
          </Action>
          <Action onClick={onRecentre} title="Back to the overview">
            Recentre
          </Action>
          <Action onClick={onCopyLink}>{copied ?? "Copy link"}</Action>
          <Action onClick={onPresent} title="Full screen, no controls — for casting to a TV">
            Present
          </Action>
        </div>

        <div className="ml-auto flex items-center gap-3">
          <span className="hidden text-[10px] text-neutral-400 sm:inline">
            {/*
              MESHES, not draw calls. The tally is House's own mesh count; the
              renderer reports about three times as many calls because the
              shadow pass draws the scene again, and the backdrop and furniture
              are outside this count. Labelling it "draw calls" made a real
              number describe the wrong thing.
            */}
            {stats.wallCount} walls · {stats.meshCount} meshes
            {reducedMotion && " · reduced motion"}
          </span>
          <IconButton onClick={onToggleOpen} title="Hide the controls">
            <ChevronDown />
          </IconButton>
        </div>
      </div>
    </Panel>
  );
}
