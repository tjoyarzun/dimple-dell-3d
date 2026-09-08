/**
 * The shared UI language: one floating card, one kind of button.
 *
 * Extracted rather than copied. The control panel, the plan and the finish
 * picker are three surfaces that must look like one system, and three
 * hand-matched sets of Tailwind classes drift apart the first time one of them
 * is touched. Everything visual lives here; the panels supply only content.
 *
 * The card is translucent with a blur on purpose — these float over the model,
 * and the model staying faintly visible behind them is what keeps the app
 * feeling like a viewer rather than a form.
 */
import type { ReactNode } from "react";

/** A floating translucent card. `className` places and sizes it. */
export function Panel({ className = "", children }: { className?: string; children: ReactNode }) {
  return (
    <div
      className={`absolute z-10 flex flex-col overflow-hidden rounded-2xl border border-black/5 bg-white/80 shadow-xl backdrop-blur-md ${className}`}
    >
      {children}
    </div>
  );
}

/** A card's title row, with its actions on the right. */
export function PanelHeader({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-black/5 px-4 py-2.5">
      <span className="text-sm font-medium text-neutral-900">{title}</span>
      {subtitle !== undefined && <span className="text-xs text-neutral-500">{subtitle}</span>}
      <div className="ml-auto flex items-center gap-1">{children}</div>
    </div>
  );
}

/** A small uppercase label for a group of controls. */
export function Group({ label, children }: { label: string; children: ReactNode }) {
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
 * is most of what separates this from a toolbar.
 */
export function Segmented({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-center gap-0.5 rounded-full bg-neutral-500/10 p-0.5">{children}</div>
  );
}

export type Tone = "neutral" | "sky" | "emerald";

const TONE_ON: Record<Tone, string> = {
  neutral: "bg-neutral-900 text-white shadow-sm",
  sky: "bg-sky-700 text-white shadow-sm",
  emerald: "bg-emerald-700 text-white shadow-sm",
};

/** A pill inside a `Segmented` track. */
export function Pill({
  active,
  onClick,
  children,
  tone = "neutral",
  title,
  disabled,
}: {
  active?: boolean;
  onClick: () => void;
  children: ReactNode;
  tone?: Tone;
  title?: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      title={title}
      disabled={disabled}
      className={`rounded-full px-2.5 py-1 text-xs transition focus:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900 disabled:opacity-40 ${
        active ? TONE_ON[tone] : "text-neutral-700 hover:bg-white/70"
      }`}
    >
      {children}
    </button>
  );
}

/** A standalone action, outside any segmented track. */
export function Action({
  onClick,
  children,
  active,
  title,
  disabled,
  tone = "neutral",
}: {
  onClick: () => void;
  children: ReactNode;
  active?: boolean;
  title?: string;
  disabled?: boolean;
  tone?: Tone | "danger";
}) {
  const off =
    tone === "danger"
      ? "bg-red-500/10 text-red-800 hover:bg-red-500/20"
      : "bg-neutral-500/10 text-neutral-700 hover:bg-neutral-500/20";
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      title={title}
      disabled={disabled}
      className={`rounded-full px-3 py-1.5 text-xs transition focus:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900 disabled:opacity-40 ${
        active ? TONE_ON[tone === "danger" ? "neutral" : tone] : off
      }`}
    >
      {children}
    </button>
  );
}

/** A round icon-only button, for close and collapse. */
export function IconButton({
  onClick,
  title,
  children,
  active,
}: {
  onClick: () => void;
  title: string;
  children: ReactNode;
  active?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-pressed={active}
      className="rounded-full p-1.5 text-neutral-500 transition hover:bg-neutral-500/10 hover:text-neutral-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900"
    >
      {children}
      <span className="sr-only">{title}</span>
    </button>
  );
}

/* Inline glyphs. One icon set is not worth a dependency. */

export function ChevronDown() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path
        d="M6 9l6 6 6-6"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function DownloadIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path
        d="M12 3v11m0 0l-4-4m4 4l4-4M4 19h16"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function CloseIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

export function ExpandIcon({ collapsed }: { collapsed: boolean }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden>
      {collapsed ? (
        <path
          d="M4 9V4h5M20 15v5h-5M20 9V4h-5M4 15v5h5"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ) : (
        <path
          d="M9 4H4v5M15 20h5v-5M15 4h5v5M9 20H4v-5"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
    </svg>
  );
}

export function SlidersIcon() {
  return (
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
  );
}
