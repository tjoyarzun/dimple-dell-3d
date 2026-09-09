/**
 * A date and a time, instead of two unlabelled sliders.
 *
 * The two sliders it replaces were azimuth 0-360 and elevation 5-85, with no
 * labels, no readout and no relation to a real sky. You could put the sun
 * anywhere, including where it never goes at this latitude — a winter sun 80°
 * overhead, or a northern sun at midday — so the shadows were decorative. The
 * question a family actually asks is "will the kitchen get morning sun", which
 * is a question about a date and a clock.
 *
 * The raw sliders survive behind a Manual toggle. They are genuinely useful
 * for finding a flattering angle, and that is a different job from asking what
 * the light will really do.
 */
import { Group, Segmented, Pill, Action } from "./primitives";
import { SOLAR_HOURS, SOLAR_PRESETS, compassLabel, type SunPosition } from "../scene/solar";

export interface SunState {
  month: number;
  day: number;
  hour: number;
  minute: number;
}

export interface SunControlProps {
  /** False when the raw azimuth/elevation sliders are driving the sun. */
  computed: boolean;
  onComputed: (v: boolean) => void;
  when: SunState;
  onWhen: (next: SunState) => void;
  /** Where the sun actually is, for the readout. Null in manual mode. */
  sun: SunPosition | null;
  manualAzimuth: number;
  manualElevation: number;
  onManualAzimuth: (v: number) => void;
  onManualElevation: (v: number) => void;
}

/** "13:45" from minutes since midnight, since that is what the slider holds. */
function clockLabel(hour: number, minute: number): string {
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${h12}:${String(minute).padStart(2, "0")}${hour < 12 ? "am" : "pm"}`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function SunControl({
  computed,
  onComputed,
  when,
  onWhen,
  sun,
  manualAzimuth,
  manualElevation,
  onManualAzimuth,
  onManualElevation,
}: SunControlProps) {
  const minutes = when.hour * 60 + when.minute;

  return (
    <Group label="Sun">
      {computed ? (
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5">
          <Segmented>
            {SOLAR_PRESETS.map((p) => (
              <Pill
                key={p.id}
                active={when.month === p.month && when.day === p.day}
                onClick={() => onWhen({ ...when, month: p.month, day: p.day })}
                title={p.note}
              >
                {p.label}
              </Pill>
            ))}
          </Segmented>

          <Segmented>
            {SOLAR_HOURS.map((h) => (
              <Pill
                key={h.id}
                active={when.hour === h.hour && when.minute === 0}
                onClick={() => onWhen({ ...when, hour: h.hour, minute: 0 })}
              >
                {h.label}
              </Pill>
            ))}
          </Segmented>

          {/* Fifteen-minute steps: finer is false precision given the north
              offset is assumed, and coarser misses the moment a shadow clears
              a window. */}
          <label className="flex items-center gap-1.5">
            <span className="sr-only">Time of day</span>
            <input
              type="range"
              min={0}
              max={24 * 60 - 15}
              step={15}
              value={minutes}
              onChange={(e) => {
                const m = Number(e.target.value);
                onWhen({ ...when, hour: Math.floor(m / 60), minute: m % 60 });
              }}
              className="h-1 w-28 accent-neutral-900"
            />
            <span className="w-14 shrink-0 text-xs tabular-nums text-neutral-700">
              {clockLabel(when.hour, when.minute)}
            </span>
          </label>

          {/*
            The readout, which is the whole point: a shadow you cannot name the
            direction of is a shadow you cannot check against the real lot.
          */}
          {sun && (
            <span className="shrink-0 text-[11px] tabular-nums text-neutral-600">
              {MONTHS[when.month - 1]} {when.day} &middot;{" "}
              {sun.altitudeDeg <= 0 ? (
                <span className="font-medium text-neutral-800">sun is down</span>
              ) : (
                <>
                  {compassLabel(sun.azimuthDeg)} {Math.round(sun.azimuthDeg)}&deg; &middot;{" "}
                  {Math.round(sun.altitudeDeg)}&deg; up
                </>
              )}
            </span>
          )}

          <Action onClick={() => onComputed(false)} title="Place the sun by hand instead">
            Manual
          </Action>
        </div>
      ) : (
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5">
          <label className="flex items-center gap-1.5">
            <span className="sr-only">Sun bearing in degrees clockwise from north</span>
            <input
              type="range"
              min={0}
              max={359}
              value={Math.round(manualAzimuth)}
              onChange={(e) => onManualAzimuth(Number(e.target.value))}
              className="h-1 w-24 accent-neutral-900"
            />
            <span className="w-16 shrink-0 text-xs tabular-nums text-neutral-700">
              {compassLabel(manualAzimuth)} {Math.round(manualAzimuth)}&deg;
            </span>
          </label>
          <label className="flex items-center gap-1.5">
            <span className="sr-only">Sun height above the horizon in degrees</span>
            <input
              type="range"
              min={1}
              max={89}
              value={Math.round(manualElevation)}
              onChange={(e) => onManualElevation(Number(e.target.value))}
              className="h-1 w-16 accent-neutral-900"
            />
            <span className="w-10 shrink-0 text-xs tabular-nums text-neutral-700">
              {Math.round(manualElevation)}&deg;
            </span>
          </label>
          <span className="shrink-0 text-[11px] text-neutral-500">free &mdash; not a real sky</span>
          <Action onClick={() => onComputed(true)} title="Back to a real date and time">
            Real sun
          </Action>
        </div>
      )}
    </Group>
  );
}
