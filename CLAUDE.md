# Agent context — Dimple Dell Residence 3D viewer

Orientation is in [README.md](README.md). This file is behavior rules.

## The one rule that matters

**`src/model/house.model.json` is the single source of truth for geometry. Never hardcode a
dimension anywhere else.**

If a wall is in the wrong place, fix the model, not the mesh builder. If a builder needs a number
the model doesn't carry, add it to the schema — don't inline a literal. The whole architecture
exists so that geometry is auditable in one readable file instead of scattered through render code.

## Never guess a dimension

Every number in the model comes from a specific sheet of the permit set. If you don't know a value,
it is `null` in the model and the work is blocked until it's read off the drawing — it is **not** a
plausible-looking number.

**The DWG set is the source of truth**: `~/Downloads/2113 Dimple Dell Residence - CAD Plans/`
(AutoCAD 2018). Units are INCHES (`$INSUNITS = 1`) and geometry is layer-classified — `A-WALL`,
`I-WALL`, `S-FNDN`, `A-DOOR`, `A-GLAZ`, `S-STRS`. Never infer a wall from lineweight; select it by
layer.

The approved permit PDF (`~/Downloads/37542 combined plans-Reviewed-Approved (1).pdf`) remains the
reference for anything not in model space — level datums, ceiling tags, the A501 schedules. The
sheet index in the README maps what lives on which page. Neither is in this repo (README > Privacy).

To read a sheet:

```bash
pdftoppm -r 200 -f <page> -l <page> -png "<pdf>" /tmp/sheet   # then Read the PNG
```

The model is regenerated from the DWG, not hand-edited: `pnpm dxf:convert` writes every sheet
to `tools/out/*.dxf`, and `pnpm model:build` writes `src/model/house.model.json`. A rebuild must
be **byte-identical** — if it isn't, something changed that you didn't intend. Read sheets in
model space from `tools/out/*.dxf` (`tools/lib/dxf.ts`); elevations and sections are
self-calibrating against their datum labels, which is how most heights here were read.

Two traps, both already hit:

- **`pdftotext` is useless on the plan sheets.** The CAD text is flattened to vector outlines. It
  recovers almost no dimension strings. Don't build on it.
- **The drawings are rotated on the sheet, and the building is two rectilinear blocks rotated ~14°
  from each other.** Nothing is axis-aligned to the page. See `agent-docs/extraction.md`.

## When the plan reading is wrong, state the fact in `tools/data/`

The plan extraction cannot see heights, and some sheets say what the plans can't. The fix is
never an edit to `house.model.json` or a special case in a builder — it is an entry in
`tools/data/` that records the measurement and the sheet in its `because`, then a rebuild:

| File | Holds |
|---|---|
| `stair-facts.ts` | What a section or elevation states about a stair. **On this set every drawn stair line is a RISER** (A303 Section 5 for S1, A301 Section 1 for S2). Stairs with no fact keep the plain reading; don't change it globally. |
| `landing-pads.ts` | Landings between the floors, at their stated height (the one outside D101A, −4.2865 ft re L2). |
| `deck-clearings.ts` | Deck the raster read where the drawing has none — usually between a site stair's own walls. |
| `as-built.ts` | **Changes the contractor made after the set was issued, on Tommy's word with site photos.** They override the drawings. Each wall match must hit exactly one wall or the build throws. It can remove, move and add walls, remove and add railings, and rebuild a stair from riser lines with a half-turn landing pad (the main stair is Rev C this way). |

Apply what a sheet states, measured, and print the crop beside the number before quoting it.
Ask Tommy only when two readings of his own description lead to different geometry.

## Wall ids key the saved schemes

Ids are measurements (`W-<level>-<X>x<Y>-<bearing>`). `pnpm model:build` prints the id diff
and refuses without `--force`; read it first. A wall that moves under 2 ft / 15° on its own
level keeps its saved finish by measurement. A wall that changes **level** or is **joined**
needs an entry in `MOVED_WALL_IDS` (`src/model/wallIdMigration.ts`). Update
`src/state/defaultScheme.json` (Julia's design, which every first-time visitor sees) when ids change.

## Validation is not optional

`pnpm test` must pass before any commit (lefthook enforces it). The load-bearing assertions are the
area checks in `src/model/schema.test.ts` — slab area must match the sheets' stated **1,755 SF (L1)**
and **1,245 SF (L2)** within ±3%. A mis-calibrated scale cannot pass them. If you change geometry
and one fails, the geometry is wrong; do not widen the tolerance.

(There is no `areas.test.ts`, whatever this file and `agent-docs/adr-001` used to say. The
assertions were written into `schema.test.ts` and the separate file was never created.)

A new test proves nothing until you have seen it fail: revert the change it guards and watch it
go red, then restore and confirm the rebuild is byte-identical. Pre-commit runs lint, typecheck
and tests but **not** `tsc -b` or Prettier — run `pnpm build` before pushing. The 3D is checked
over CDP against headless Chrome: `?debug` exposes `window.__dd.look(from, at)` and `pick(x, y)`.
A push to `main` deploys to Vercel (iframed into oyarzun.com); confirm by polling the live bundle.

`loadModel.ts` fails fast and loud. No defaults, no optional chaining around missing geometry, no
partial model. A malformed model stops the app with the zod error visible.

## Privacy

Read README > Privacy before touching anything that writes a file. Short version: never commit the
PDF or `tools/out/`, never copy the architect's or plan reviewers' contact details into the repo,
and keep the remote private.

## Scope boundaries — decided, don't relitigate

| Decision | Choice |
|---|---|
| Fidelity | Clean whitebox + flat materials. **Not** photoreal — no PBR maps, no HDRI, no post-processing. |
| Interior | Shell, openings, stairs — **no casework and no fixtures.** Furniture IS in scope, but as a placement tool, not as modelled joinery: catalogue pieces at real sizes (kitchen cabinetry included), placed by you in the 3D view's top-down edit mode and drawn as blocks. Nothing about furniture comes from the drawings, and nothing in the furniture layer may claim to. |
| Site | House + decks + stairs + railings on a stepped ground pad. No topography, no landscaping. |
| Physics | None. Collision is 2D circle-vs-segment per level. No rigid-body engine. |
| Openings | Extrusion holes via `THREE.Shape` + `THREE.Path`. **No CSG library.** |
| Backend | None, ever. No API, no network calls, no `.env`. |
| Brand | This is a **personal** project. The Domo design playbook does not apply here. |

## `tools/` is offline

Everything in `tools/` runs by hand and is never bundled or imported by `src/`. It regenerates
`house.model.json` from the DWG; rerun it after any change to `tools/data/`. Nothing in `src/`
reads the drawings — that's the point of the boundary.
