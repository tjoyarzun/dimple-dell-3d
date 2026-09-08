/**
 * Save an arrangement under a name, reload it, or write it to a file.
 *
 * "Copy link" was the only way to keep a scheme, and a link has a hard size
 * ceiling — past about 6 KB of payload it stops surviving a paste into a chat
 * client, so `encode` refuses to build one rather than hand over a link that
 * will arrive truncated. A scheme with a full house of furniture and a painted
 * elevation passes that ceiling easily, at which point there was nothing to do
 * with it but leave the tab open.
 *
 * So: named saves in this browser, and a file for everything a browser cannot
 * promise. The file is the one that survives clearing site data, moving
 * machines, and being sent to someone — it is the real save format, and the
 * named list is the convenient one.
 */
import { useRef, useState } from "react";
import type { Scheme, SavedMeta } from "../state/scheme";
import { Panel, PanelHeader, Action, IconButton, CloseIcon, DownloadIcon } from "./primitives";

export interface SchemeLibraryProps {
  /** What is on screen now, and what Save will write. */
  scheme: Scheme;
  saves: SavedMeta[];
  /** Name of the save this session started from, to prefill the box. */
  currentName: string;
  onSave: (name: string) => void;
  onLoad: (id: string) => void;
  onDelete: (id: string) => void;
  onDownload: (name: string) => void;
  /** Download one named save as a file, without loading it first. */
  onDownloadSaved: (id: string) => void;
  onImportFile: (file: File) => void;
  onImportText: (text: string) => void;
  onClose: () => void;
  /** Result of the last action, shown inline. */
  notice: { ok: boolean; text: string } | null;
}

/** "3 Sept, 14:02" — enough to tell two saves apart, no more. */
function when(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString(undefined, {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function SchemeLibrary({
  scheme,
  saves,
  currentName,
  onSave,
  onLoad,
  onDelete,
  onDownload,
  onDownloadSaved,
  onImportFile,
  onImportText,
  onClose,
  notice,
}: SchemeLibraryProps) {
  const [name, setName] = useState(currentName);
  const [pasting, setPasting] = useState(false);
  const [pasted, setPasted] = useState("");
  /*
   * Two confirmations, both by id/name rather than a modal.
   *
   * Overwriting a save and deleting one are the two irreversible things here,
   * and a browser `confirm()` over a 3D canvas is jarring. Arming the button
   * in place keeps the target visible while you decide.
   */
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const pieces = scheme.furniture.length;
  const painted = Object.keys(scheme.finishOf).length;
  const clash = saves.find((s) => s.name.toLowerCase() === name.trim().toLowerCase()) ?? null;

  return (
    <Panel className="left-4 top-4 max-h-[calc(100dvh-11rem)] w-[min(25rem,86vw)]">
      <PanelHeader
        title="Saved schemes"
        subtitle={`${pieces} piece${pieces === 1 ? "" : "s"} · ${painted} wall${
          painted === 1 ? "" : "s"
        } painted`}
      >
        <IconButton onClick={onClose} title="Close saved schemes">
          <CloseIcon />
        </IconButton>
      </PanelHeader>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="flex flex-wrap items-center gap-1.5 px-4 py-3">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && name.trim() && !clash) onSave(name);
            }}
            placeholder="Name this arrangement"
            aria-label="Name for this arrangement"
            maxLength={60}
            className="min-w-0 flex-1 rounded-full border border-black/10 bg-white/70 px-3 py-1.5 text-xs text-neutral-900 placeholder:text-neutral-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900"
          />
          <Action onClick={() => onSave(name)} disabled={!name.trim()}>
            {clash ? "Replace" : "Save"}
          </Action>
        </div>

        {clash !== null && (
          <p className="px-4 pb-2 text-[11px] text-amber-800">
            &ldquo;{clash.name}&rdquo; already exists, saved {when(clash.savedAt)}. Saving replaces
            it.
          </p>
        )}

        {notice !== null && (
          <p className={`px-4 pb-2 text-[11px] ${notice.ok ? "text-emerald-800" : "text-red-800"}`}>
            {notice.text}
          </p>
        )}

        {saves.length === 0 ? (
          <p className="px-4 pb-3 text-[11px] leading-relaxed text-neutral-500">
            Nothing saved yet. Saves live in this browser only — download one for anything you want
            to keep, move to another machine, or send to someone.
          </p>
        ) : (
          <ul className="border-t border-black/5">
            {saves.map((s) => (
              <li
                key={s.id}
                className="flex items-center gap-2 border-b border-black/5 px-4 py-2 last:border-b-0"
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate text-xs font-medium text-neutral-900">{s.name}</div>
                  <div className="truncate text-[10px] text-neutral-500">
                    {when(s.savedAt)} · {s.pieces} piece{s.pieces === 1 ? "" : "s"} · {s.painted}{" "}
                    painted
                  </div>
                </div>
                {/* An icon, so three actions still fit a 23rem row and the
                    names stay scannable. Titled, because a bare arrow is only
                    obvious once you already know what it does. */}
                <IconButton
                  onClick={() => onDownloadSaved(s.id)}
                  title={`Download "${s.name}" as a file`}
                >
                  <DownloadIcon />
                </IconButton>
                <Action onClick={() => onLoad(s.id)} title="Replace what is on screen with this">
                  Load
                </Action>
                {confirmDelete === s.id ? (
                  <Action
                    tone="danger"
                    onClick={() => {
                      onDelete(s.id);
                      setConfirmDelete(null);
                    }}
                    title="This cannot be undone"
                  >
                    Sure?
                  </Action>
                ) : (
                  <Action tone="danger" onClick={() => setConfirmDelete(s.id)}>
                    Delete
                  </Action>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-t border-black/5 px-4 py-2.5">
        <Action onClick={() => onDownload(name)} disabled={!pieces && !painted}>
          Download current
        </Action>
        <Action onClick={() => fileInput.current?.click()}>Open file</Action>
        <Action active={pasting} onClick={() => setPasting((v) => !v)} title="Paste a share link">
          Paste link
        </Action>
        <input
          ref={fileInput}
          type="file"
          accept=".json,application/json,text/plain"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) onImportFile(f);
            // Cleared so choosing the same file twice fires again.
            e.target.value = "";
          }}
        />
      </div>

      {pasting && (
        <div className="flex shrink-0 items-center gap-1.5 border-t border-black/5 px-4 py-2.5">
          <input
            value={pasted}
            onChange={(e) => setPasted(e.target.value)}
            placeholder="Paste a share link"
            aria-label="Share link to load"
            className="min-w-0 flex-1 rounded-full border border-black/10 bg-white/70 px-3 py-1.5 text-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900"
          />
          <Action
            onClick={() => {
              onImportText(pasted);
              setPasted("");
            }}
            disabled={!pasted.trim()}
          >
            Load
          </Action>
        </div>
      )}
    </Panel>
  );
}
