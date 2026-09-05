# Dimple Dell Residence — interactive 3D viewer

A local-only web app for walking through a house that doesn't exist yet.

**Dimple Dell Residence** · 2113 Dimple Dell Rd, Sandy, UT 84092
Kellie Horrocks Architect · structural by Focus Engineering · Sandy City permit `RES08252025-037452`

Two ways to experience it:

- **Orbit** — spin the exterior massing, toggle the roof off, isolate a level for a dollhouse read,
  drag the sun across the sky.
- **Walk** — first-person WASD + mouse-look through the interior. Click to look, `WASD` to move,
  `Shift` to run, `Esc` to exit. Stairs are not walkable yet, so pick the level from the Walk
  buttons.

## Run it

```bash
pnpm install
pnpm dev
```

That's the whole story — no backend, no API keys, no `.env`, no network calls. Add `?debug` to the
URL for the perf overlay (frame rate, draw calls, triangles).

| Script | Does |
|---|---|
| `pnpm dev` | Vite dev server |
| `pnpm build` | Typecheck + production build |
| `pnpm test` | Vitest (model validation, area checks, collision) |
| `pnpm typecheck` | `tsc --noEmit` |
| `pnpm lint` | ESLint |
| `pnpm dxf:convert` | DWG -> DXF (needs `brew install libredwg`) |
| `pnpm model:build` | Rebuild `house.model.json` from the DXF |

## Privacy

**Keep this repository private.**

The source material is a residential permit set. It contains a home address, the permit number,
complete interior floor plans, and third-party contact details for the architect and city plan
reviewers. `src/model/house.model.json` *is* the floor plan, and carries the address.

A public repo here would publish a searchable floor plan of an occupied home tied to its street
address. Don't.

Enforced where possible:

- `.gitignore` blocks `*.pdf` and `tools/out/`.
- A `lefthook` pre-commit hook refuses a commit that stages either.
- Third-party contact details from the plan set are not copied into this repo at all. The
  architect's name appears as attribution; their email and phone do not.

Neither the DWG set nor the PDF is in this repo. They live at:

```
~/Downloads/2113 Dimple Dell Residence - CAD Plans/          <- the source of truth
~/Downloads/37542 combined plans-Reviewed-Approved (1).pdf    <- the approved permit set
```

## How this works

The app never reads the CAD files. It renders from one hand-verified JSON file.

```
DWG ─(dxf:convert)─► DXF ─(model:build)─► draft walls ─(hand-correct)─► src/model/house.model.json
                                                                              │
                                                                    ┌─────────┴──────────┐
                                                              src/geometry/         src/scene/ + src/modes/
                                                          (procedural meshes)        (the R3F viewer)
```

`house.model.json` is small, readable, in **feet**, and keyed to the architect's own schedule marks
(`D110`, window `B`), so every number is checkable by eye against sheet A501. Why the split exists
and why the schema is the swap point for a future IFC/DWG: see
[agent-docs/adr-001-model-as-boundary.md](agent-docs/adr-001-model-as-boundary.md).

Extraction findings — stroke-width filtering, the two-rotated-blocks discovery, scale calibration —
are in [agent-docs/extraction.md](agent-docs/extraction.md).

## Sheet index

The pages of the permit set that matter, by PDF page number:

| Sheet | Page | Used for |
|---|---|---|
| A000 Cover | 5 | Front/back 3D views |
| A100 Site Plan | 7 | Grade, retaining walls, walk-out context |
| A101 First Level Plan | 9 | Lower level geometry — 1,755 SF conditioned, incl. ADU |
| A102 Second Level Plan | 10 | Main level geometry — 1,245 SF conditioned + 490 SF garage |
| A103 Roof Plan | 11 | Shed planes, overhangs, `57'-2 1/2"` roof frontage |
| A201–A202 Elevations | 12–13 | Heights — `T.O. ROOF 23'-8 7/8"` |
| A301–A303 Sections | 14–16 | Floor-to-floor and plate heights |
| A401–A402 Ceiling Plans | 18–19 | Ceiling heights and soffits |
| **A501 Schedules** | **20** | **40 rooms, 42 doors, 24 window types — the model's source of truth** |
| A601–A602 Interior Elevations | 21–22 | Reference only (interior is modeled empty) |
| A901 Interior 3D | 23 | Material reference |
| A902 Exterior 3D | 24 | Material + massing reference; source of the camera presets |

## Accessibility

The orbit view is fully keyboard-operable and honors `prefers-reduced-motion`. The **room list**
is the accessible equivalent of the walkthrough — all 40 rooms with number, name, level, and area
as semantic HTML.

Stated plainly: the first-person walkthrough itself is not usable without a mouse, and there is no
meaningful screen-reader experience for free-look 3D navigation. The room list is a mitigation, not
an equivalent.

## Stack

Vite 6 · React 18 · TypeScript strict · Tailwind 3 · three.js + react-three-fiber + drei · zod

No physics engine (collision is 2D, ~100 lines), no CSG (openings are extrusion holes), no texture
maps, no post-processing. See the ADR for why each of those was left out.
