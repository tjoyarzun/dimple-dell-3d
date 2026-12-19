import {
  Component,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Analytics } from "@vercel/analytics/react";
import { loadModel } from "./model/loadModel";
import type { HouseModel } from "./model/schema";
import { Scene } from "./scene/Scene";
import { RoomList } from "./ui/RoomList";
import type { RoomFocus } from "./scene/Scene";
import { planOffset, planToWorldXZ } from "./geometry/coords";
import { areaCoverage, roomSummaries, type RoomSummary } from "./rooms/summary";
import { Controls } from "./ui/Controls";
import {
  Panel,
  PanelHeader,
  Group,
  Segmented,
  Pill,
  Action,
  IconButton,
  CloseIcon,
} from "./ui/primitives";
import { FurnitureCatalogue, SelectedPiece } from "./furniture/FurniturePanel";
import { CATALOGUE_BY_KIND } from "./furniture/catalogue";
import { FinishPalette } from "./ui/FinishPalette";
import { isFixedScheme, themeFinishes, type SchemeChoice } from "./scene/themes";
import { SchemeLibrary } from "./ui/SchemeLibrary";
import { NorthIndicator } from "./ui/NorthIndicator";
import { NORTH_IS_MEASURED } from "./scene/solar";
import {
  loadScheme,
  saveScheme,
  shareLink,
  listSaved,
  saveNamed,
  loadSaved,
  deleteSaved,
  toFile,
  fromFile,
  clearUrlScheme,
  withDefaultFurniture,
  type Scheme,
  type SavedMeta,
} from "./state/scheme";
import {
  initHistory,
  commit,
  endGesture,
  undo,
  redo,
  canUndo,
  canRedo,
  reset,
  type History,
} from "./state/history";
import {
  usePrefersReducedMotion,
  useWebGL2Support,
  useDebugFlag,
  useWalkSupported,
  useEmbedded,
  usePresentMode,
} from "./ui/hooks";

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
  const embedded = useEmbedded();
  const { present, toggle: togglePresent, exit: exitPresent } = usePresentMode();

  const allLevels = useMemo(() => model.levels.map((l) => l.id), [model]);
  const [visibleLevels, setVisibleLevels] = useState<string[]>(allLevels);

  /*
   * The sun: a bearing and a height, and nothing else.
   *
   * There WAS a solar study here — a date, a time, solstice and equinox
   * presets, and a computed position from `scene/solar.ts`. It worked, and it
   * is gone because it cost three rows of the control panel to answer a
   * question Tommy does not have. The panel is the scarce thing: it floats
   * over the model it exists to help you judge.
   *
   * What is kept from that work is the part that was a BUG rather than a
   * feature. `Lighting.tsx` had the north-south axis mirrored against its own
   * doc comment, so these bearings now mean what they say. The full solar
   * model, its tests and the north-arrow evidence are in commit 7d3ec48 if the
   * question ever comes up.
   *
   * The defaults are the equinox-noon light that study computed — bearing 151,
   * 46 degrees up — because that is very close to the light this app has
   * always shipped and there is no reason to reshuffle how the house looks.
   */
  const [sunAzimuth, setSunAzimuth] = useState(151);
  const [sunElevation, setSunElevation] = useState(46);

  /*
   * The compass dial's SVG group, turned from inside the Canvas.
   *
   * A ref rather than state: the camera's bearing changes every frame of an
   * orbit, and reporting it up would re-render the whole viewer sixty times a
   * second to move a needle. See `scene/CameraBearing.ts`.
   */
  const compassDial = useRef<SVGGElement>(null);
  const [stats, setStats] = useState({ wallCount: 0, meshCount: 0 });
  const [showRooms, setShowRooms] = useState(false);
  /*
   * The floor whose furniture is being edited, or null.
   *
   * This replaced the L1/L2 plan panels: a separate 2D drawing with every
   * dimension on the sheet, when all anyone did there was add, move and size
   * furniture. Editing now happens in the 3D view itself, looking straight
   * down at one floor — see `startEdit`.
   */
  const [editLevel, setEditLevel] = useState<string | null>(null);
  /** Asks the scene where the camera is looking, so a new piece lands in view. */
  const viewCentre = useRef<(() => [number, number] | null) | null>(null);
  /*
   * The scheme, with its history.
   *
   * `scheme` is `hist.present` — every read is unchanged from when this was a
   * plain `useState`. Writes go through `editScheme`, which snapshots the
   * previous value, or `replaceScheme`, which throws the history away because
   * loading a save is a deliberate switch and not something to undo across.
   */
  const [hist, setHist] = useState<History<Scheme>>(() => initHistory(loadScheme(model)));
  const scheme = hist.present;

  /**
   * Change the scheme, recording an undo step.
   *
   * `key` names a continuous gesture so a drag becomes one entry instead of
   * sixty — see `src/state/history.ts`. Omit it for a discrete action like
   * painting a wall.
   */
  const editScheme = useCallback((next: (s: Scheme) => Scheme, key?: string) => {
    setHist((h) => commit(h, next(h.present), { key, now: Date.now() }));
  }, []);

  /** Switch to a different arrangement outright, discarding the history. */
  const replaceScheme = useCallback((next: Scheme) => setHist(reset(next, Date.now())), []);

  /** Pointer-up: end the run of commits so the next edit is its own entry. */
  const endSchemeGesture = useCallback(() => setHist(endGesture), []);
  const [showFinishes, setShowFinishes] = useState(false);
  const [selectedWall, setSelectedWall] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [selectedPiece, setSelectedPiece] = useState<string | null>(null);
  const [showClearance, setShowClearance] = useState(true);
  const [showCatalogue, setShowCatalogue] = useState(false);
  // Collapsed inside the oyarzun.com iframe: a visitor should land on the
  // house, not on a card of switches sitting over it. One click reopens it.
  const [controlsOpen, setControlsOpen] = useState(!embedded);
  const [showSaves, setShowSaves] = useState(false);
  const [saves, setSaves] = useState<SavedMeta[]>(() => listSaved());
  /*
   * The name is session state, not persisted.
   *
   * It only prefills the save box. Showing "editing: Kitchen v2" after a reload
   * would be a lie — the autosave that reload restores is a SEPARATE slot from
   * the named save, and by then it usually holds later edits.
   */
  const [schemeName, setSchemeName] = useState("");
  const [saveNotice, setSaveNotice] = useState<{ ok: boolean; text: string } | null>(null);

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
      const level = editLevel ?? model.levels[0]!.id;
      if (!item) return;
      // Land it in the middle of the view, where you are looking and can grab
      // it; failing that, the middle of the floor rather than the plan origin.
      const rects = model.levels.find((l) => l.id === level)?.slab ?? [];
      const at: [number, number] =
        viewCentre.current?.() ??
        (rects.length
          ? [
              rects.reduce((s2, r) => s2 + r[0] + r[2] / 2, 0) / rects.length,
              rects.reduce((s2, r) => s2 + r[1] + r[3] / 2, 0) / rects.length,
            ]
          : [0, 0]);
      const id = `${kind}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
      editScheme((s2) => ({
        ...s2,
        furniture: [
          ...s2.furniture,
          { id, kind, level, at, size: item.size, heightFt: item.heightFt, rotationDeg: 0 },
        ],
      }));
      setSelectedPiece(id);
    },
    [model.levels, editLevel, editScheme],
  );

  const updatePiece = useCallback(
    (id: string, patch: Partial<(typeof scheme)["furniture"][number]>) => {
      /*
       * Keyed by piece AND by which fields changed, which is what separates a
       * drag from typing in the size boxes without either knowing about the
       * other: a drag only ever patches `at`, so it coalesces into one entry,
       * while a size edit keyed `size` stays a separate step from the move
       * that preceded it.
       */
      editScheme(
        (s2) => ({
          ...s2,
          furniture: s2.furniture.map((p) => (p.id === id ? { ...p, ...patch } : p)),
        }),
        `edit:${id}:${Object.keys(patch).sort().join(",")}`,
      );
    },
    [editScheme],
  );

  const rotatePiece = useCallback(
    (id: string, deg: number) => {
      editScheme(
        (s2) => ({
          ...s2,
          furniture: s2.furniture.map((p) => (p.id === id ? { ...p, rotationDeg: deg } : p)),
        }),
        `rotate:${id}`,
      );
    },
    [editScheme],
  );

  const removePiece = useCallback(
    (id: string) => {
      editScheme((s2) => ({ ...s2, furniture: s2.furniture.filter((p) => p.id !== id) }));
      setSelectedPiece((cur) => (cur === id ? null : cur));
    },
    [editScheme],
  );

  // Autosave on every change: closing the tab should never lose an arrangement.
  useEffect(() => saveScheme(scheme), [scheme]);

  const onPickWall = useCallback((id: string | null) => {
    setSelectedWall(id);
    if (id) setShowFinishes(true);
  }, []);

  const assignFinish = useCallback(
    (wallId: string, finishId: string | null) => {
      editScheme((s) => {
        const finishOf = { ...s.finishOf };
        if (finishId) finishOf[wallId] = finishId;
        else delete finishOf[wallId];
        return { ...s, finishOf };
      });
    },
    [editScheme],
  );

  /*
   * A theme REPLACES the exterior rather than merging into it.
   *
   * Merging would leave whatever was painted before showing through wherever
   * the theme has nothing to say, which is the one outcome nobody asks for
   * when they click a named scheme. Furniture and everything else in the
   * scheme is untouched.
   */
  const applyTheme = useCallback(
    (choice: SchemeChoice) => {
      editScheme((s) => {
        /*
         * A fixed scheme replays finishes, and takes the ROOF with it.
         *
         * Leaving the roof behind would make the two entries meant to restore
         * a known state the only ones that do not: pick a theme, pick
         * "Our Picks", and the building would wear its own finishes under
         * whatever roof the theme brought. "Unpainted" carries no finishes at
         * all, so for it the whole of this is a delete.
         */
        if (isFixedScheme(choice)) {
          const next = { ...s, finishOf: { ...choice.finishOf } };
          if (choice.roofFinish === undefined) delete next.roofFinish;
          else next.roofFinish = choice.roofFinish;
          return next;
        }
        // The roof comes with the theme, like every wall finish does.
        return { ...s, finishOf: themeFinishes(model, choice), roofFinish: choice.roof };
      });
    },
    [model, editScheme],
  );

  const assignKind = useCallback(
    (kind: string, finishId: string | null) => {
      editScheme((s) => {
        const finishOf = { ...s.finishOf };
        for (const w of model.walls) {
          if (w.kind !== kind) continue;
          if (finishId) finishOf[w.id] = finishId;
          else delete finishOf[w.id];
        }
        return { ...s, finishOf };
      });
    },
    [model.walls, editScheme],
  );

  /*
   * Saving, loading and deleting a named scheme.
   *
   * Every one of these reports back through `saveNotice`, including success.
   * A save that silently did nothing is the failure mode this whole panel
   * exists to fix, so "saved" and "this browser refused to store it" are both
   * said out loud.
   */
  const doSave = useCallback(
    (name: string) => {
      const result = saveNamed(name, scheme);
      if (result.ok) {
        setSaves(listSaved());
        setSchemeName(result.saved.name);
        setSaveNotice({ ok: true, text: `Saved as “${result.saved.name}”.` });
      } else {
        setSaveNotice({ ok: false, text: result.reason });
      }
    },
    [scheme],
  );

  const doLoad = useCallback(
    (id: string) => {
      const loaded = loadSaved(id, model);
      if (!loaded) {
        setSaves(listSaved());
        setSaveNotice({ ok: false, text: "That save is gone — another tab may have deleted it." });
        return;
      }
      replaceScheme(loaded);
      setSelectedPiece(null);
      setSelectedWall(null);
      // Otherwise a viewer who arrived by shared link gets the LINK back on
      // their next reload, and their save looks like it silently reverted.
      clearUrlScheme();
      const meta = saves.find((s2) => s2.id === id);
      if (meta) setSchemeName(meta.name);
      setSaveNotice({ ok: true, text: `Loaded “${meta?.name ?? "scheme"}”.` });
    },
    [model, saves, replaceScheme],
  );

  const doDelete = useCallback((id: string) => {
    deleteSaved(id);
    setSaves(listSaved());
    setSaveNotice(null);
  }, []);

  /**
   * Hand the file to the browser.
   *
   * A blob URL and a synthetic click is the only way to save a file with no
   * server. The URL is revoked immediately — the download has already been
   * handed off by then, and leaving it live pins the blob in memory.
   */
  /** Hand a scheme to the browser as a file. Shared by both download paths. */
  const writeFile = useCallback((name: string, from: Scheme, savedAt?: string) => {
    const label = name.trim() || "scheme";
    const url = URL.createObjectURL(
      new Blob([toFile(label, from, savedAt)], { type: "application/json" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = `dimple-dell-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setSaveNotice({ ok: true, text: `Downloaded ${a.download}.` });
  }, []);

  /** Whatever is on screen now. */
  const doDownload = useCallback((name: string) => writeFile(name, scheme), [scheme, writeFile]);

  /*
   * One named save, without loading it first.
   *
   * Downloading meant Load, then Download, then Load back whatever you had
   * been looking at — three steps, and the middle one replaces what is on
   * screen. Reads the save and writes the file; it does not touch the stored
   * library, and it does not change the current arrangement.
   */
  const doDownloadSaved = useCallback(
    (id: string) => {
      const meta = saves.find((s) => s.id === id);
      const stored = loadSaved(id, model);
      if (!meta || !stored) {
        setSaveNotice({ ok: false, text: "That save is no longer in this browser." });
        return;
      }
      writeFile(meta.name, stored, meta.savedAt);
    },
    [saves, model, writeFile],
  );

  const applyImported = useCallback(
    (text: string) => {
      const read = fromFile(text, model);
      if (!read) {
        setSaveNotice({ ok: false, text: "That is not a scheme file or a share link." });
        return;
      }
      const { name, scheme: next } = read;
      replaceScheme(next);
      setSelectedPiece(null);
      setSelectedWall(null);
      clearUrlScheme();
      if (name) setSchemeName(name);
      const pieces = next.furniture.length;
      const painted = Object.keys(next.finishOf).length;
      setSaveNotice(
        pieces || painted
          ? { ok: true, text: `Loaded ${pieces} pieces and ${painted} painted walls.` }
          : {
              /*
               * A valid file can still land empty: every wall id and level in it
               * is checked against the model, and a scheme saved against an
               * older extraction can lose all of them. Silence here reads as a
               * load that worked.
               */
              ok: false,
              text: "Read it, but nothing in it matches this model — it may predate a rebuild.",
            },
      );
    },
    [model, replaceScheme],
  );

  const doImportFile = useCallback(
    (file: File) => {
      void file
        .text()
        .then(applyImported)
        .catch(() => setSaveNotice({ ok: false, text: "Could not read that file." }));
    },
    [applyImported],
  );

  const onCopyLink = useCallback(() => {
    const link = shareLink(scheme);
    if (!link) {
      // Say where to go, not just that it failed. This is the exact point at
      // which a scheme has outgrown a link and needs a file.
      setCopied("Too large for a link — use Saves");
      setShowSaves(true);
      setShowFinishes(false);
      setSaveNotice({
        ok: false,
        text: "This arrangement is past what a link can carry. Save it here, or download the file.",
      });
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

  /*
   * The save notice lingers far longer than the copy toast, and a failure does
   * not clear at all. "Storage refused this" is something to read and act on,
   * not a flash of colour at the edge of a 3D view.
   */
  useEffect(() => {
    if (saveNotice === null || !saveNotice.ok) return;
    const t = setTimeout(() => setSaveNotice(null), 6000);
    return () => clearTimeout(t);
  }, [saveNotice]);
  const [walkLevel, setWalkLevel] = useState<string | null>(null);
  const [showRoof, setShowRoof] = useState(true);
  /*
   * Inside the house the roof only blocks the light, so walk mode hides it —
   * but as an OVERRIDE on what is rendered, not by writing to `showRoof`.
   *
   * Entering walk used to call `setShowRoof(false)` and nothing ever put it
   * back, so one walkthrough silently turned the roof off for the rest of the
   * session and the orbit view came back missing it. A preference the app
   * quietly edits is a preference it will forget to restore; this way there is
   * nothing to restore.
   */
  const roofVisible = showRoof && walkLevel === null;
  const [currentRoom, setCurrentRoom] = useState<string | null>(null);
  // Stated from the model rather than written into the copy.
  const roomCoverage = useMemo(() => areaCoverage(roomSummaries(model)), [model]);
  const [view, setView] = useState(
    () => new URLSearchParams(window.location.search).get("view") ?? "iso",
  );

  /*
   * Recentre replaces the six camera-preset buttons.
   *
   * Orbit reaches anywhere a fixed viewpoint could and more, so the presets
   * were a lot of chrome for very little. What was actually missing was a way
   * BACK after orbiting somewhere unhelpful — and that has to work while
   * already on the default view, which is the usual case.
   */
  const [recentreNonce, setRecentreNonce] = useState(0);
  const recentre = useCallback(() => {
    setView("iso");
    setRecentreNonce((n) => n + 1);
  }, []);

  /*
   * The roof takes one covering for the whole mesh, so this is a single value
   * rather than an entry in `finishOf`. Undefined means the model's default.
   */
  const setRoofFinish = useCallback(
    (finishId: string | undefined) =>
      editScheme((s) => {
        const next = { ...s };
        if (finishId === undefined) delete next.roofFinish;
        else next.roofFinish = finishId;
        return next;
      }),
    [editScheme],
  );

  const onStats = useCallback((s: { wallCount: number; meshCount: number }) => setStats(s), []);
  const onExitWalk = useCallback(() => setWalkLevel(null), []);
  const onRoomChange = useCallback((r: string | null) => setCurrentRoom(r), []);

  /**
   * Make a level visible, keeping the model's own order.
   *
   * You could walk a level that was hidden: entering the walkthrough never
   * looked at `visibleLevels`, and climbing a stair to a hidden level put you
   * inside geometry that was not being drawn — you were in the house, and the
   * house was not there.
   */
  const revealLevel = useCallback(
    (id: string) =>
      setVisibleLevels((cur) =>
        cur.includes(id) ? cur : allLevels.filter((l) => cur.includes(l) || l === id),
      ),
    [allLevels],
  );

  const startWalk = useCallback(
    (id: string | null) => {
      setWalkLevel(id);
      if (id !== null) revealLevel(id);
    },
    [revealLevel],
  );

  /*
   * Framing one room from the room list.
   *
   * The list held every number the house knows and did nothing when clicked,
   * which made it a table beside the model rather than a way into it. Framing
   * also isolates the room's level and drops the roof, because a room framed
   * under a roof and a floor above it is a picture of a roof.
   */
  const [focus, setFocus] = useState<RoomFocus | null>(null);
  const focusRoom = useCallback(
    (room: RoomSummary) => {
      if (!room.labelAt) return; // no anchor: nothing to aim at
      const level = model.levels.find((l) => l.id === room.level);
      if (!level) return;
      const off = planOffset(model);
      const [x, z] = planToWorldXZ([room.labelAt[0], room.labelAt[1]], off);
      // Eye height above the room's own floor, so the target is in the room
      // rather than on the slab under it.
      const y = level.elevation + off.y + 5;
      setVisibleLevels([room.level]);
      setShowRoof(false);
      setFocus((cur) => ({ at: [x, y, z], nonce: (cur?.nonce ?? 0) + 1 }));
    },
    [model],
  );

  /** Start a walk standing in a particular room, rather than mid-floor. */
  const [walkSpawn, setWalkSpawn] = useState<readonly [number, number] | null>(null);
  const walkFromRoom = useCallback(
    (room: RoomSummary) => {
      if (!room.labelAt) return;
      setWalkSpawn(room.labelAt);
      setWalkLevel(room.level);
      revealLevel(room.level);
    },
    [revealLevel],
  );

  /** A stair walked to another level. Reveal it, for the same reason. */
  const onWalkLevelChange = useCallback(
    (id: string) => {
      setWalkLevel(id);
      revealLevel(id);
    },
    [revealLevel],
  );

  /*
   * Editing furniture: one floor on its own, roof off, camera straight down.
   *
   * What it changes is remembered on the way in and put back by Done, so a
   * round trip leaves the levels and roof as you had them. The camera does
   * the same inside the scene (CameraRig).
   */
  const beforeEdit = useRef<{ levels: string[]; roof: boolean } | null>(null);
  const lastEditLevel = useRef<string | null>(null);
  const startEdit = useCallback(() => {
    const level = lastEditLevel.current ?? (allLevels.includes("L2") ? "L2" : allLevels[0]!);
    beforeEdit.current = { levels: visibleLevels, roof: showRoof };
    setEditLevel(level);
    setVisibleLevels([level]);
    setShowRoof(false);
    setSelectedWall(null);
    setShowFinishes(false);
    setShowSaves(false);
  }, [allLevels, visibleLevels, showRoof]);

  const switchEditLevel = useCallback((level: string) => {
    setEditLevel(level);
    setVisibleLevels([level]);
    setSelectedPiece(null);
  }, []);

  const doneEditing = useCallback(() => {
    const before = beforeEdit.current;
    if (before) {
      setVisibleLevels(before.levels);
      setShowRoof(before.roof);
    }
    beforeEdit.current = null;
    lastEditLevel.current = editLevel;
    setEditLevel(null);
    setShowCatalogue(false);
    setSelectedPiece(null);
    setArmDefault(false);
  }, [editLevel]);

  /*
   * Default furniture: every piece on both floors replaced by the shipped
   * default's (Julia's layout). Armed by a first click, like "Remove all",
   * because it throws away a whole arrangement — but it is one undo step, so
   * the second click is a speed bump rather than a point of no return.
   */
  const [armDefault, setArmDefault] = useState(false);
  const applyDefaultFurniture = useCallback(() => {
    editScheme((s) => withDefaultFurniture(s, model));
    setSelectedPiece(null);
    setArmDefault(false);
  }, [editScheme, model]);

  const selectedPieceData = scheme.furniture.find((p) => p.id === selectedPiece) ?? null;

  const doUndo = useCallback(() => setHist(undo), []);
  const doRedo = useCallback(() => setHist(redo), []);

  /*
   * Drop a selection whose piece has gone.
   *
   * Undoing an *add* removes the piece the furniture panel is showing size
   * boxes for. Derived from the scheme rather than cleared inside the undo
   * handler, because it is true of any route by which a piece disappears — and
   * because a `setState` inside another updater is a side effect in a function
   * React is free to call twice.
   *
   * Only when the piece is actually gone: undoing a *move* should leave the
   * sofa selected so you can carry on nudging it.
   */
  useEffect(() => {
    setSelectedPiece((cur) =>
      cur !== null && !scheme.furniture.some((p) => p.id === cur) ? null : cur,
    );
  }, [scheme.furniture]);

  /*
   * Cmd/Ctrl+Z, and Shift for redo — plus Ctrl+Y, which is what Windows hands
   * reach for. Skipped while typing, so undo in the save-name box stays the
   * browser's own text undo rather than reverting the whole arrangement, and
   * skipped in walk mode, where the keyboard is driving the walkthrough.
   */
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (!(e.metaKey || e.ctrlKey) || walkLevel !== null) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;

      const key = e.key.toLowerCase();
      if (key === "z") {
        e.preventDefault();
        if (e.shiftKey) doRedo();
        else doUndo();
      } else if (key === "y") {
        e.preventDefault();
        doRedo();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [doUndo, doRedo, walkLevel]);

  /*
   * While editing: Delete or Backspace removes the selected piece, Esc lets go
   * of it, and a second Esc finishes editing. Not while typing in a box, where
   * Backspace is deleting a digit.
   */
  useEffect(() => {
    if (editLevel === null) return;
    const onKey = (e: KeyboardEvent): void => {
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      if ((e.key === "Delete" || e.key === "Backspace") && selectedPiece !== null) {
        e.preventDefault();
        removePiece(selectedPiece);
      } else if (e.key === "Escape") {
        if (selectedPiece !== null) setSelectedPiece(null);
        else doneEditing();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [editLevel, selectedPiece, removePiece, doneEditing]);

  /*
   * At least one level stays visible.
   *
   * Both pills could be switched off, which left an empty grey window with no
   * message and nothing to click but the pills themselves — indistinguishable
   * from a crash. Turning off the only visible level now does nothing, and the
   * pill is disabled so it does not look broken either.
   */
  const toggleLevel = (id: string): void =>
    setVisibleLevels((cur) => {
      if (!cur.includes(id)) return allLevels.filter((l) => cur.includes(l) || l === id);
      return cur.length === 1 ? cur : cur.filter((l) => l !== id);
    });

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
        <RoomList model={model} onFocus={focusRoom} onWalk={walkFromRoom} />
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
          showRoof={roofVisible}
          finishOf={scheme.finishOf}
          roofFinish={scheme.roofFinish}
          onPickWall={onPickWall}
          recentreNonce={recentreNonce}
          focus={focus}
          walkSpawn={walkSpawn}
          furniture={scheme.furniture}
          selectedFurniture={selectedPiece}
          onSelectFurniture={setSelectedPiece}
          editLevel={editLevel}
          snapAngles={snapAngles}
          showClearance={showClearance}
          onMoveFurniture={(id, at) => updatePiece(id, { at })}
          onResizeFurniture={updatePiece}
          onRotateFurniture={rotatePiece}
          onFurnitureGestureEnd={endSchemeGesture}
          viewCentre={viewCentre}
          walkLevel={walkLevel}
          onExitWalk={onExitWalk}
          onWalkLevelChange={onWalkLevelChange}
          onRoomChange={onRoomChange}
          onStats={onStats}
          compassDial={compassDial}
        />
      )}

      {/*
        The compass. Hidden in the walkthrough, where the HUD owns the top of
        the screen and you are looking along the ground rather than at a plan.
      */}
      {webgl2 === true && walkLevel === null && (
        <NorthIndicator
          dialRef={compassDial}
          sunBearingDeg={sunAzimuth}
          northAssumed={!NORTH_IS_MEASURED}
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

      {!present && editLevel === null && (
        <Controls
          model={model}
          open={controlsOpen}
          onToggleOpen={() => setControlsOpen((v) => !v)}
          visibleLevels={visibleLevels}
          onToggleLevel={toggleLevel}
          showRoof={roofVisible}
          onToggleRoof={() => setShowRoof((v) => !v)}
          sunAzimuth={sunAzimuth}
          sunElevation={sunElevation}
          onSunAzimuth={setSunAzimuth}
          onSunElevation={setSunElevation}
          onEditFurniture={startEdit}
          walkSupported={walkSupported}
          walkLevel={walkLevel}
          onWalkLevel={startWalk}
          showFinishes={showFinishes}
          onToggleFinishes={() => {
            setShowFinishes((v) => !v);
            setShowSaves(false);
          }}
          showSaves={showSaves}
          onToggleSaves={() => {
            setShowSaves((v) => {
              // Re-listed on open: another tab may have saved or deleted one.
              if (!v) setSaves(listSaved());
              return !v;
            });
            setShowFinishes(false);
          }}
          showRooms={showRooms}
          onToggleRooms={() => setShowRooms((v) => !v)}
          canUndo={canUndo(hist)}
          canRedo={canRedo(hist)}
          onUndo={doUndo}
          onRedo={doRedo}
          onRecentre={recentre}
          onCopyLink={onCopyLink}
          copied={copied}
          onPresent={togglePresent}
          stats={stats}
          reducedMotion={reducedMotion}
        />
      )}

      {!present && walkLevel !== null && (
        <div className="pointer-events-none absolute inset-x-0 top-16 flex flex-col items-center gap-2">
          <div className="rounded bg-neutral-900/85 px-4 py-2 text-center text-sm text-white">
            <div className="font-medium">{currentRoom ?? "—"}</div>
            <div className="text-xs text-neutral-300">
              {/* Derived. Hardcoded, this read "21 of 37" and was wrong twice over. */}
              {roomCoverage.traced} of {roomCoverage.total} rooms have a traced area; elsewhere this
              is the nearest label
            </div>
          </div>
          <div className="rounded bg-white/85 px-3 py-1 text-xs text-neutral-700">
            Click to look · <kbd>W</kbd>
            <kbd>A</kbd>
            <kbd>S</kbd>
            <kbd>D</kbd> move · <kbd>Shift</kbd> run · <kbd>Esc</kbd> exit · walk a stair to change
            level
          </div>
        </div>
      )}

      {!present && editLevel !== null && (
        <Panel className="bottom-4 left-4 right-4 max-h-[70dvh] sm:right-auto sm:max-w-[52rem]">
          {/* The catalogue is a drawer: only needed for the moment you add something. */}
          {showCatalogue && (
            <div className="min-h-0 flex-1 overflow-y-auto border-b border-black/5">
              <FurnitureCatalogue
                level={editLevel}
                levelName={model.levels.find((l) => l.id === editLevel)?.name ?? editLevel}
                onLevel={scheme.furniture.filter((p) => p.level === editLevel).length}
                onAdd={addPiece}
                onClearLevel={() =>
                  editScheme((s2) => ({
                    ...s2,
                    furniture: s2.furniture.filter((p) => p.level !== editLevel),
                  }))
                }
              />
            </div>
          )}
          <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2.5 px-4 py-3">
            <span className="text-sm font-medium text-neutral-900">Furniture</span>
            <Group label="Floor">
              <Segmented>
                {model.levels.map((l) => (
                  <Pill
                    key={l.id}
                    tone="sky"
                    active={editLevel === l.id}
                    onClick={() => switchEditLevel(l.id)}
                  >
                    {l.name.replace(" Level", "")}
                  </Pill>
                ))}
              </Segmented>
            </Group>
            <Action active={showCatalogue} onClick={() => setShowCatalogue((v) => !v)}>
              {showCatalogue ? "Close catalog" : "Add furniture"}
            </Action>
            {armDefault ? (
              <>
                <Action
                  tone="danger"
                  onClick={applyDefaultFurniture}
                  title="Undo brings yours back"
                >
                  Replace all {scheme.furniture.length} pieces?
                </Action>
                <Action onClick={() => setArmDefault(false)}>Keep mine</Action>
              </>
            ) : (
              <Action
                onClick={() => setArmDefault(true)}
                title="Replace every piece on both floors with Julia's layout — wall and roof finishes stay"
              >
                Default furniture
              </Action>
            )}
            <Segmented>
              <Pill onClick={doUndo} disabled={!canUndo(hist)} title="Undo — ⌘Z / Ctrl+Z">
                Undo
              </Pill>
              <Pill onClick={doRedo} disabled={!canRedo(hist)} title="Redo — ⇧⌘Z / Ctrl+Y">
                Redo
              </Pill>
            </Segmented>
            <div className="ml-auto">
              <Action active onClick={doneEditing} title="Back to the 3D view — Esc">
                Done
              </Action>
            </div>
          </div>
          <p className="shrink-0 border-t border-black/5 px-4 py-2 text-[11px] leading-relaxed text-neutral-500">
            Drag a piece to move it &middot; the dark squares resize it &middot; the orange knob
            turns it and snaps to the walls &middot; drag the floor to pan, scroll or pinch to zoom
          </p>
        </Panel>
      )}

      {!present && editLevel !== null && selectedPieceData && (
        <Panel className="right-4 top-4 w-[min(18rem,calc(100vw-2rem))]">
          <SelectedPiece
            piece={selectedPieceData}
            showClearance={showClearance}
            onToggleClearance={setShowClearance}
            onUpdate={updatePiece}
            onRemove={removePiece}
          />
        </Panel>
      )}

      {/*
        Saves and Finishes share the top-left slot, so opening one closes the
        other. Two cards stacked in the same place looked like a bug.
      */}
      {!present && showSaves && (
        <SchemeLibrary
          /*
           * Remounted when the scheme's name changes, which is the only way the
           * name box picks up a name that came from a LOAD rather than from
           * typing. Saving or loading is also exactly when a half-armed Delete
           * or an open paste box should reset.
           */
          key={schemeName}
          scheme={scheme}
          saves={saves}
          currentName={schemeName}
          onSave={doSave}
          onLoad={doLoad}
          onDelete={doDelete}
          onDownload={doDownload}
          onDownloadSaved={doDownloadSaved}
          onImportFile={doImportFile}
          onImportText={applyImported}
          onClose={() => setShowSaves(false)}
          notice={saveNotice}
        />
      )}

      {!present && showFinishes && (
        <FinishPalette
          model={model}
          selectedWall={selectedWall}
          finishOf={scheme.finishOf}
          onAssign={assignFinish}
          onAssignKind={assignKind}
          onClearAll={() => editScheme((s) => ({ ...s, finishOf: {} }))}
          onApplyTheme={applyTheme}
          roofFinish={scheme.roofFinish}
          onRoofFinish={setRoofFinish}
          onClose={() => setShowFinishes(false)}
        />
      )}

      {/* Converted to a card as well: one edge-docked white aside among three
          floating panels looked like a different app. */}
      {!present && showRooms && (
        <Panel className="bottom-4 right-4 top-4 w-[min(20rem,86vw)]">
          <PanelHeader title="Rooms" subtitle={`${model.rooms.length} from A501`}>
            <IconButton onClick={() => setShowRooms(false)} title="Close the room list">
              <CloseIcon />
            </IconButton>
          </PanelHeader>
          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
            <RoomList model={model} heading={false} onFocus={focusRoom} onWalk={walkFromRoom} />
          </div>
        </Panel>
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
