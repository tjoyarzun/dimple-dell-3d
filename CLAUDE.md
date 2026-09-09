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

Two traps, both already hit:

- **`pdftotext` is useless on the plan sheets.** The CAD text is flattened to vector outlines. It
  recovers almost no dimension strings. Don't build on it.
- **The drawings are rotated on the sheet, and the building is two rectilinear blocks rotated ~14°
  from each other.** Nothing is axis-aligned to the page. See `agent-docs/extraction.md`.

## Validation is not optional

`pnpm test` must pass before any commit (lefthook enforces it). The load-bearing assertions are the
area checks in `src/model/schema.test.ts` — slab area must match the sheets' stated **1,755 SF (L1)**
and **1,245 SF (L2)** within ±3%. A mis-calibrated scale cannot pass them. If you change geometry
and one fails, the geometry is wrong; do not widen the tolerance.

(There is no `areas.test.ts`, whatever this file and `agent-docs/adr-001` used to say. The
assertions were written into `schema.test.ts` and the separate file was never created.)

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
| Interior | Shell, openings, stairs — **no casework and no fixtures.** Furniture IS in scope, but as a placement tool, not as modelled joinery: 74 catalogue pieces at real sizes, placed by you in the plan and drawn as blocks. Nothing about furniture comes from the drawings, and nothing in the furniture layer may claim to. |
| Site | House + decks + stairs + railings on a stepped ground pad. No topography, no landscaping. |
| Physics | None. Collision is 2D circle-vs-segment per level. No rigid-body engine. |
| Openings | Extrusion holes via `THREE.Shape` + `THREE.Path`. **No CSG library.** |
| Backend | None, ever. No API, no network calls, no `.env`. |
| Brand | This is a **personal** project. The Domo design playbook does not apply here. |

## `tools/` is offline

Everything in `tools/` runs by hand and is never bundled or imported by `src/`. It exists to
bootstrap the model from the PDF once. If a better source (IFC/DWG) ever arrives, a new tool
regenerates `house.model.json` and nothing in `src/` changes — that's the point of the boundary.
