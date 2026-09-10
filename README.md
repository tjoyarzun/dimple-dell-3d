# Dimple Dell Residence — interactive 3D viewer

A local-only web app for walking through a house that doesn't exist yet.

**Dimple Dell Residence** · 2113 Dimple Dell Rd, Sandy, UT 84092
Kellie Horrocks Architect · structural by Focus Engineering · Sandy City permit `RES08252025-037452`

Two ways to experience it:

- **Orbit** — spin the exterior massing, toggle the roof off, isolate a level for a dollhouse read,
  drag the sun across the sky. Controls live in a floating card that collapses to a single pill;
  there are no camera presets, because orbit reaches anywhere they could and `Recentre` covers
  getting back.
- **Walk** — first-person WASD + mouse-look through the interior. Click to look, `WASD` to move,
  `Shift` to run, `Esc` to exit. Walk a stair to move between levels.

## Run it

```bash
pnpm install
pnpm dev
```

That's the whole story — no backend, no API keys, no `.env`, no network calls. Add `?debug` to the
URL for the perf overlay (frame rate, draw calls, triangles).

| Script             | Does                                                           |
| ------------------ | -------------------------------------------------------------- |
| `pnpm dev`         | Vite dev server                                                |
| `pnpm build`       | Typecheck + production build                                   |
| `pnpm test`        | Vitest (model validation, area checks, collision)              |
| `pnpm typecheck`   | `tsc --noEmit`                                                 |
| `pnpm lint`        | ESLint                                                         |
| `pnpm dxf:convert` | DWG -> DXF (needs `brew install libredwg`)                     |
| `pnpm model:build` | Rebuild `house.model.json` from the DXF                        |
| `pnpm model:audit` | Measure the model's defects — voids, edge roughness, wall gaps |

### Exterior finishes and themes

54 wall finishes across nine families, plus eight roof coverings, drawn
procedurally at true scale — an 8" course is 8" on the building.

The roof has a control of its own rather than being a click target in the 3D
view: it is one merged mesh across all six planes and takes one covering, so
there is nothing to select. The list is standing seams and membranes and no
shingle, because five of the six planes fall at 1:12 and a shingle wants 4:12.

A wall is paintable when it has a face **outdoors**, which is tested against
the floor plate rather than taken from the wall's kind: four of the ADU's
outer walls are drawn `interior-2x4`, and going by kind left them white on the
outside of the building. True partitions stay white and out of the palette,
because both of their faces are room surfaces.

Six pre-set schemes paint the whole exterior in one click. A theme is six
finishes: five wall roles — `site`, `plinth`, `base`, `garage`, `accent` — plus
the roof covering, since a graphite facade under a light zinc roof is not a
scheme anyone chose. The roles come from the geometry (room regions, roof
heights, level) rather than a list of wall ids, which would go stale the moment
the extraction renumbers a wall. See [themes.ts](src/scene/themes.ts).

Five **wall** roles is the ceiling, and the reason is measured rather than
felt: there are about 534 ft of wall with a face outdoors, so five materials is
roughly 107 ft each. The garage earns a role at 117 ft — 42% of the main
storey, and an unconditioned volume. The next candidate, the ADU, is 100 ft but
reads as part of the walk-out level rather than as its own mass.

### The sun, and the compass

Two sliders: a bearing and a height. The bearing is **labelled** — `SSE 151°` — which the two
anonymous sliders that were here before were not, and which is the difference between placing the
sun and guessing at it. A compass at the top of the view turns as you orbit and carries the sun's
bearing on it, because the building sits about 70° off north (three blocks at 69.7°, 80° and
10.2°) and nobody can read that off the massing.

There was briefly a full solar study here — a date, a time, solstice presets, NOAA sun position,
daylight saving, and 23 tests against closed-form altitudes and published solar noons. It worked,
and it cost three rows of a control panel that floats over the model it exists to help you judge,
to answer a question this house's owners do not have. It is in commit `7d3ec48` if it is ever
wanted back; the tests are the valuable part.

Two things from it survive because they were not features:

- **The bug it uncovered.** `Lighting.tsx` documented "180 is due south" and placed azimuth 0 in
  the south: the Z term had the wrong sign. East-west was correct, so the sun still rose and set
  on the right sides and only the seasonal, north-south half of its motion was inverted — which
  is why it went unnoticed through every previous round. Fixed, and pinned by
  [lighting.test.ts](src/scene/lighting.test.ts).
- **The north evidence.** The compass points at the DRAWING's north, and says so on hover, because
  whether that is true north is not recorded anywhere in the plan set. Both north-arrow blocks on
  A002 are unrotated and the block's arrow runs +Y, so drawn north is plan +Y — but
  `$NORTHDIRECTION` is 0.0 on all ten sheets and so are `$LATITUDE` and `$LONGITUDE`, so the
  geolocation was never set and those zeros are defaults rather than assertions. A002 carries no
  surveyed bearings at all: 176 text entities, not one of the form `N 89°58' E`, and no degree
  glyph in the file. So it is one named constant with `NORTH_IS_MEASURED = false` beside it, and a
  test that fails if anyone claims otherwise without doing the survey.

### Looking at the render

```bash
tools/screenshot.sh out.png 1400 900     # headless Chromium, software GL
pnpm dev   # then open /?debug for window.__dd
```

Unit tests check the numbers going into the geometry; they cannot tell you that
something else is painting over the result, or that the camera is framed past
what you just added. Both have happened here — the backdrop was invisible for
three rounds because drei's `<Sky>` was drawing on top of it. `tools/screenshot.sh`
needs no display, and `?debug` publishes `window.__dd` with the scene, a camera
aim (`look(from, at)`), a mesh `inventory()`, and a raycast `pick(x, y)` for
asking what a pixel actually is.

**Every mesh carries a name**, and that is what makes `pick` worth having.
Names match the React key: `wall-<group>` or `wall-<level>:<group>`,
`painted-<finish>`, `floor-<level>`, `floorfinish-<level>-<material>`,
`deck-<level>`, `rail-<level>`, `step-<level>`, `frame-<level>`,
`glass-<level>`, `furniture-<kind>-<id>`, plus `roof`, `footings`, `grade`,
`driveway` and `backdrop`. `pick` returns every hit along the ray in order, so
`rail-L1` then `painted-panel-fibre-cement` then `step-L1` tells you the rail
is in front of a wall which is in front of a stair — a question about
occlusion that no unit test can answer and that reading a screenshot answers
wrongly. They were all `(unnamed)` until 2026-09-09, which cost a whole
diagnosis: with only a height to go on, the honest answer to "what is this
pixel" was a guess, and the guesses were wrong four times running.

## Privacy

**Keep this repository private.** The rendered app is public; the source material is not.

The source is a residential permit set: a home address, the permit number, complete interior floor
plans, and third-party contact details for the architect and city plan reviewers.

The **floor plan is published on purpose** — it is the entire app. What is deliberately _not_
published is the plan tied to a street address:

- `house.model.json` carries `project.name` only. The address and permit number are **not emitted**
  by `tools/10-dxf-model.ts`, because the model is bundled into the JS and is readable whether or
  not the UI renders it. `src/model/publish.test.ts` fails the build if either comes back.
- The header shows "Sandy, Utah", not the street address.
- Third-party contact details are not copied into this repo at all. The architect's name appears as
  attribution; their email and phone do not.

Enforced where possible:

- `.gitignore` blocks `*.pdf` and `tools/out/`.
- A `lefthook` pre-commit hook refuses a commit that stages either.

## Deploying

Vercel, from this repo. `vercel.json` sets the build; `vite.config.ts` sets `base: "./"` so the
bundle resolves from any path.

**Embedding.** `vercel.json` sends
`Content-Security-Policy: frame-ancestors 'self' https://oyarzun.com https://www.oyarzun.com`, which
permits that one site to frame the app and refuses everyone else. Note there is deliberately **no
`X-Frame-Options` header**: it takes no allowlist, so `SAMEORIGIN` would block the cross-origin
iframe and `DENY` would block every embed. `frame-ancestors` is the only header able to express
"this site, nobody else", and browsers ignore `X-Frame-Options` when it is present.

To embed, give the iframe a real height — the app fills its frame:

```html
<iframe
  src="https://<project>.vercel.app/"
  title="Dimple Dell Residence — interactive 3D"
  loading="lazy"
  style="width: 100%; height: 80vh; border: 0"
></iframe>
```

**Mobile.** Orbit works by touch (drag to rotate, pinch to zoom). The walkthrough does not, and is
hidden rather than shown broken — see Accessibility.

**Casting to a TV.** `?present` opens straight into presentation mode: the model full screen with
no controls at all. That query string is the point — a cast target opens a URL and cannot click
anything. The `Present` button does the same thing from a laptop, and also requests browser
fullscreen (requested, never assumed: it needs a gesture and can be refused). `Esc`, the browser's
own chrome, or the small fading corner button all leave it.

**Analytics.** Vercel Web Analytics, via `<Analytics />` in `App.tsx`. Cookieless, no persistent
identifier — worth stating given the page is a floor plan of an occupied home on a public site.

Two things to know:

- It must be **enabled in the Vercel dashboard** (Project → Analytics). The component alone does
  nothing; `/_vercel/insights/script.js` only exists once the project has it switched on.
- It reports **nothing in local dev** — that path 404s off Vercel and the component logs a debug
  notice. Expected; verify on the deployment, not on `pnpm dev`.

Because the app is framed, the recorded path is the iframe's own (`/`), not the parent page on
oyarzun.com; the parent shows up as the referrer.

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

## Measuring, materials and furniture

Three tools layered on the model, all sharing one save.

**Measurements** — `Plan L1 / L2`. **Off by default**: 178 dimension strings are right when you are
checking a span and wrong when you are placing a sofa, which is what the plan is open for most of
the time. Room _names_ stay on regardless — those are labels, not measurements. Two sources,
deliberately styled apart:

|             | Source                                                  | Shown as                             |
| ----------- | ------------------------------------------------------- | ------------------------------------ |
| **Plan**    | The architect's 178 `DIMENSION` entities from A101/A102 | Blue, with extension lines and ticks |
| **Derived** | Computed from the extracted geometry (room areas)       | Grey, prefixed `~`                   |

Plan dimensions carry the measured value _and_ the two points spanned, so they are drawn where the
sheet draws them. Labels round to **1/8"** because that is what the architect's dimension style
does — the DXF stores one run as `649.9375"` while the sheet prints `54'-2"`. Derived numbers are
only as good as the extraction, hence the `~`.

**Finishes** — click a wall in 3D, pick a material. **54 wall finishes across nine families**, plus
**eight roof coverings** on a control of their own, weighted to
Scandinavian contemporary: charred and whitewashed timber, natural larch, an open batten screen,
white lime render, large-format fibre cement, pale limestone, light zinc, and painted timber in
off-white, chalk, sage, olive, slate, charcoal, soft black, Falu red and clay.

Textures are drawn to a canvas at real-world scale rather than bundled as photographs: the question
is whether 8" lap siding looks right, which is a question about scale, and a photo has its scale
baked in. `ExtrudeGeometry` already emits UVs in feet, so `repeat = 1/tileFt` lands the pattern at
true size. All 26 cost about 20 KB gzipped, because they are code rather than images.

> Which wall gets which material is **not in the drawings**. The elevations name the materials in
> leader notes but never tag a wall, and the `A-WALL-PATT` hatches carry Revit's generic `FP_1` /
> `FP_2` ids. That is why this is assigned by hand rather than extracted.

**Furniture** — the plan panel is a split editor: drag in the plan, watch the 3D. Placement happens
in plan because that is where it is accurate — no foreshortening, and the gap to a wall is a real
distance. **Scroll to zoom** (up to 10×, about the cursor) and drag the background to pan: at 1×,
one pixel is roughly two inches of building, which is not enough to set a nightstand against a
wall. Zoom works through the SVG `viewBox`, so the drag maths — which converts pointers with
`getScreenCTM` — keeps working at any zoom without changes, and annotation divides by the zoom to
hold a constant size on screen. **74 pieces in 9 categories** at US standard sizes (king 76×80", 84" sofa, 36" fridge), every
dimension editable because the sofa you own is not a catalogue sofa. Rugs are in there too, at real
carpet sizes — a rug is how a seating zone gets defined, and whether an 8×10 still leaves a walkway
is exactly this app's question. **Vehicles** are in there at published dimensions — Tesla Model Y,
'08 Honda Pilot, '18 Toyota 4Runner, plus a generic sedan and a full-size pickup — so "does the
garage take both cars" is answerable. Those widths are BODY; mirror-to-mirror is 8–9" wider a side
and is what actually binds when parking two abreast.

Toggle the 3'-0" clearance ring: a bed that fits but leaves 14" to the wall does not really fit, and
a car needs about 30" to open a door. Drag the amber handle to rotate; it snaps to the bearings the
building's own walls run at.

**Undo** — `⌘Z` / `Ctrl+Z`, `⇧⌘Z` or `Ctrl+Y` to redo, and a visible pair in the controls. Depth 30
over whole-scheme snapshots, which is affordable because the entire arrangement is one object a few
KB in size.

A drag is **one** entry, not sixty: `onMove` fires on every pointer move, so a commit can name the
gesture that produced it and consecutive commits sharing that name replace each other rather than
stacking. Loading a save, opening a file or arriving by shared link **clears** the stack — undoing
across a deliberate switch would offer to take you back to a scheme you had just chosen to replace.
Skipped while typing, so `⌘Z` in the save-name box is still the browser's own text undo, and skipped
in walk mode, where the keyboard is driving the walkthrough. See
[history.ts](src/state/history.ts).

**Saving — four mechanisms, because one was not enough.**

|                 | What it is for                                                                                                      | Limit                     |
| --------------- | ------------------------------------------------------------------------------------------------------------------- | ------------------------- |
| Autosave        | Closing the tab loses nothing. One slot, rewritten on every change.                                                 | this browser              |
| **Saves** panel | Name an arrangement, reload it, delete it. Several at once.                                                         | this browser, 50 saves    |
| Download file   | The durable copy: survives clearing site data, moves between machines, can be sent to someone. Plain readable JSON. | none worth worrying about |
| Copy link       | Opens the arrangement on someone else's screen. No backend, so the link _is_ the transfer format.                   | ~6 KB payload             |

A shared link wins over local state on load, so the recipient sees what the sender saw — and
loading one of your own saves therefore strips the `?s=` payload from the address bar, or the link
would come back on the next reload and the save would look like it had reverted.

Links above ~6 KB are **refused** rather than truncated, because a truncated scheme decodes to a
plausible-looking partial layout. That ceiling used to arrive absurdly early: finishes were stored
as a wall→finish map, so painting 122 walls from four materials wrote those four names 122 times and
spent 5.4 KB of the budget before any furniture. Inverted to finish→walls it is 1.8 KB, and a fully
painted house plus 30 pieces now fits in a link. Past that, download the file — a scheme has no size
limit, only a URL does.

## The backdrop

The horizon behind the model is **painted, not photographed** — a watercolour panorama drawn to a
canvas at run time, from a palette sampled off a construction photo taken from the lot.

The photograph stays outside the repository. It is a picture of the land with GPS in its EXIF, and
this repo is a searchable floor plan of an occupied home already; `.gitignore` blocks raster
formats outright, and the app ships no image assets at all, so nothing is lost by it. What crossed
into the code is twelve hex values and a description of the skyline.

It is **equirectangular**, which is the point: such an image is addressed by direction with
`u = atan2(z, x) / 2π + 0.5`, so the middle of it is +X, and +X is east here because
`planToWorldXZ` maps plan north to −Z. The Wasatch front is east of Dimple Dell, so painting the
massif at the middle of the canvas puts it east of the house — and it stays there as you orbit. A
flat backdrop would swing around with the camera and read as wallpaper.

The panorama is rendered into a **cube** at mount before being used, because three only skyboxes a
cube texture. Handed an equirectangular one, it falls through to drawing a flat screen-space quad —
no direction sampling, the whole 360° squashed across the viewport — and it does that _quietly_,
with a stretched picture and no error. Setting `mapping = EquirectangularReflectionMapping` and
expecting a skybox does not work.

Everything in it is sized in **degrees of elevation**, not fractions of the canvas. An
equirectangular image maps its vertical axis linearly to latitude, so 1° is 1/180 of the height —
and authoring by eye instead painted the Wasatch **28.8° tall**, nearly three times the 10.4° it
actually subtends from this lot (Lone Peak at 11,253 ft, the valley at ~4,500, seven miles out),
with scrub oak as tall as the whole mountain front. Nothing looked wrong in isolation; the
proportions were simply never checked against the place.

The middle ground is painted **below** the horizon, because the house looks downhill over Dimple
Dell. With it all crammed above the skyline, the default view showed a third of the frame as bare
tan between the ground pad's far edge and the horizon — which is exactly the band the gully fills.

The **overview camera** was lowered to suit it (`0.55` → `0.38` of the plan's extent). At 0.55 the
view pitched 19° down and left 3.4° of sky — 7% of the screen — which was fine against flat grey
and useless against a landscape. At 0.38 the pitch is 11°, a quarter of the frame is sky, and the
range fits inside it.

Two things it deliberately is not. The warm glow sits in the west, where the sun was in the
photograph, and does **not** follow the sun slider: the texture is baked once, and redrawing a
2048×1024 canvas per frame to chase a slider is not worth it. And it is set as `scene.background`
only, never `scene.environment` — lighting the model from a painting would take the sun away from
the viewer, who is meant to be driving it.

## Materials

Finishes are **drawn procedurally at real-world scale**, not photographed. The question a mockup
has to answer is "does 8" lap siding look right on this wall", and that is a question about scale:
a photograph has its scale baked in and has to be fought, while a drawn pattern is specified in
feet. `ExtrudeGeometry` gives a wall UVs in feet along its length and up its height, so
`repeat = 1 / tileFt` lands an 8" course at exactly 8" with no per-wall UV work.

Each finish is three maps, not one:

| Map           | From                  | Why                                                                            |
| ------------- | --------------------- | ------------------------------------------------------------------------------ |
| colour        | the finish's `draw`   | the material's own hue and pattern                                             |
| **normal**    | a height field, Sobel | so the surface answers the SUN rather than carrying a painted-on shadow        |
| **roughness** | the same height field | recesses are rougher than faces — mortar against stone, the gap between boards |

The height field is usually the colour map's own luminance, because a drawn joint line is dark
_because_ it is recessed. Three finishes draw their own instead: stone veneer and brick vary in
tone at a constant plane, so luminance would dent every dark unit and bulge every pale one — a
wall of pillows — and the standing seam's sheen gradient is not depth either. Roughness is
normalised over the tile, so soft black paint is not treated as rougher than off-white.

The roof carries the standing-seam relief too, which needed its UVs rewritten in feet along the
building's own axes: `BoxGeometry` UVs run 0..1 per face, and the house sits ~70° off north, so
without that the seams would smear and run diagonally across the slope instead of up it.

## Sheet index

The pages of the permit set that matter, by PDF page number:

| Sheet                         | Page   | Used for                                                              |
| ----------------------------- | ------ | --------------------------------------------------------------------- |
| A000 Cover                    | 5      | Front/back 3D views                                                   |
| A100 Site Plan                | 7      | Grade, retaining walls, walk-out context                              |
| A101 First Level Plan         | 9      | Lower level geometry — 1,755 SF conditioned, incl. ADU                |
| A102 Second Level Plan        | 10     | Main level geometry — 1,245 SF conditioned + 490 SF garage            |
| A103 Roof Plan                | 11     | Shed planes, overhangs, `57'-2 1/2"` roof frontage                    |
| A201–A202 Elevations          | 12–13  | Heights — `T.O. ROOF 23'-8 7/8"`                                      |
| A301–A303 Sections            | 14–16  | Floor-to-floor and plate heights                                      |
| A401–A402 Ceiling Plans       | 18–19  | Ceiling heights (11'-0" on the main level)                            |
| A002 Site Plan                | 6      | Retaining-wall heights (36"/42" min) and the driveway                 |
| **A501 Schedules**            | **20** | **40 rooms, 42 doors, 24 window types — the model's source of truth** |
| A601–A602 Interior Elevations | 21–22  | Reference only (interior is modeled empty)                            |
| A901 Interior 3D              | 23     | Material reference                                                    |
| A902 Exterior 3D              | 24     | Material + massing reference; source of the camera presets            |

## Accessibility

The **room list** is the accessible equivalent of the walkthrough — all 40 rooms as semantic HTML,
with number, name, level, floor finish, ceiling height, and traced area where there is one. It
honors `prefers-reduced-motion`, which disables orbit damping.

Two things it does not do, stated because they were once claimed here. The orbit view is **not**
keyboard-operable: drei's `OrbitControls` has `keyEvents` unset and the canvas takes no focus, so
the 3D view is mouse and touch only. And 25 of the 40 rooms have a traced area — the rest say
"not traced" rather than showing a number, because a plausible wrong area is worse than none.

Stated plainly: the first-person walkthrough itself is not usable without a mouse, and there is no
meaningful screen-reader experience for free-look 3D navigation. The room list is a mitigation, not
an equivalent.

## Stack

Vite 6 · React 18 · TypeScript strict · Tailwind 3 · three.js + react-three-fiber + drei · zod

No physics engine (collision is 2D, ~100 lines), no CSG (openings are extrusion holes), no texture
maps, no post-processing. See the ADR for why each of those was left out.
