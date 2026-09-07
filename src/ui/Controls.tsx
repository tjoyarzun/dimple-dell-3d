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
import { useCallback, type ReactNode } from "react";
import type { HouseModel } from "../model/schema";

export interface ControlsProps {
  model: HouseModel;
  open: boolean;
  onToggleOpen: () => void;

  visibleLevels: string[];
  onToggleLevel: (id: string) => void;

  showRoof: boolean;
  onToggleRoof: () => void;

  sunAzimuth: number;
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

  showRooms: boolean;
  onToggleRooms: () => void;

  onRecentre: () => void;
  onCopyLink: () => void;
  copied: string | null;
  onPresent: () => void;

  stats: { wallCount: number; meshCount: number };
  reducedMotion: boolean;
}

/** A small uppercase label for a group of controls. */
function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 items-center gap-1.5">
      <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
        {label}
      </span>
      {children}
    </div>
  );
}

/**
 * A segmented control: pills sharing one rounded track.
 *
 * Reads as one control with a choice in it rather than as loose buttons, which
 * is the main thing that made the old bar feel like a toolbar from 2004.
 */
function Segmented({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-center gap-0.5 rounded-full bg-neutral-500/10 p-0.5">{children}</div>
  );
}

function Pill({
  active,
  onClick,
  children,
  tone = "neutral",
  title,
}: {
  active?: boolean;
  onClick: () => void;
  children: ReactNode;
  tone?: "neutral" | "sky" | "emerald";
  title?: string;
}) {
  const on =
    tone === "sky"
      ? "bg-sky-700 text-white shadow-sm"
      : tone === "emerald"
        ? "bg-emerald-700 text-white shadow-sm"
        : "bg-neutral-900 text-white shadow-sm";
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      title={title}
      className={`rounded-full px-2.5 py-1 text-xs transition focus:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900 ${
        active ? on : "text-neutral-700 hover:bg-white/70"
      }`}
    >
      {children}
    </button>
  );
}

/** A standalone action, outside any segmented track. */
function Action({
  onClick,
  children,
  active,
  title,
}: {
  onClick: () => void;
  children: ReactNode;
  active?: boolean;
  title?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      title={title}
      className={`rounded-full px-3 py-1.5 text-xs transition focus:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900 ${
        active
          ? "bg-neutral-900 text-white shadow-sm"
          : "bg-neutral-500/10 text-neutral-700 hover:bg-neutral-500/20"
      }`}
    >
      {children}
    </button>
  );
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
    showRooms,
    onToggleRooms,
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
        {/* A sliders glyph, inline: one icon is not worth a dependency. */}
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden>
          <path
            d="M4 8h10M18 8h2M4 16h4M12 16h8"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <circle cx="16" cy="8" r="2.2" stroke="currentColor" strokeWidth="2" />
          <circle cx="10" cy="16" r="2.2" stroke="currentColor" strokeWidth="2" />
        </svg>
        Controls
      </button>
    );
  }

  return (
    <div className="absolute bottom-4 left-4 right-4 z-10 max-h-[52dvh] overflow-y-auto rounded-2xl border border-black/5 bg-white/80 shadow-xl backdrop-blur-md sm:right-auto sm:max-w-[46rem]">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5 px-4 py-3">
        <Group label="Levels">
          <Segmented>
            {model.levels.map((l) => (
              <Pill
                key={l.id}
                active={visibleLevels.includes(l.id)}
                onClick={() => onToggleLevel(l.id)}
              >
                {l.name.replace(" Level", "")}
              </Pill>
            ))}
          </Segmented>
        </Group>

        <Group label="Show">
          <Segmented>
            <Pill active={showRoof} onClick={onToggleRoof}>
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

        <Group label="Sun">
          <input
            type="range"
            min={0}
            max={360}
            value={sunAzimuth}
            onChange={(e) => onSunAzimuth(Number(e.target.value))}
            aria-label="Sun direction in degrees"
            className="h-1 w-24 accent-neutral-900"
          />
          <input
            type="range"
            min={5}
            max={85}
            value={sunElevation}
            onChange={(e) => onSunElevation(Number(e.target.value))}
            aria-label="Sun height above horizon in degrees"
            className="h-1 w-16 accent-neutral-900"
          />
        </Group>

        <div className="flex flex-wrap items-center gap-1.5">
          <Action active={showFinishes} onClick={onToggleFinishes}>
            Finishes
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
            {stats.wallCount} walls · {stats.meshCount} draw calls
            {reducedMotion && " · reduced motion"}
          </span>
          <button
            type="button"
            onClick={onToggleOpen}
            title="Hide the controls"
            className="rounded-full p-1.5 text-neutral-500 transition hover:bg-neutral-500/10 hover:text-neutral-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden>
              <path
                d="M6 9l6 6 6-6"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span className="sr-only">Hide controls</span>
          </button>
        </div>
      </div>
    </div>
  );
}
