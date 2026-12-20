# Building a 3D walkthrough from a house's plans

How the Dimple Dell model was made from an architect's CAD files and permit set, and what you
need to build an equally accurate one for a different house.

- **Part 1** (below) is for people: what you need, how it works, what to expect.
- **[Part 2](#part-2-instructions-for-an-ai-coding-agent)** is a complete brief for an AI coding
  agent (such as Claude Code) to build the whole thing: languages, libraries, layout, data
  format, build order, rules and checks. It ends with a [kickoff prompt](#kickoff-prompt) to
  paste in.

# Part 1: How it works

## What you end up with

A web app that shows the house in 3D before it exists:

- walls, windows and doors, stairs, decks, railings, the roof and a simple stepped site, all at
  the sizes on the drawings;
- an orbit view, a walkthrough at eye height, and a top-down mode for placing furniture;
- exterior finishes you can try per wall, and furniture at real catalog sizes;
- saves in the browser, in a downloadable file, or in a share link. There is no server.

It is a clean "whitebox" model with flat materials, not a photoreal rendering. That's a
deliberate choice: the goal is to judge space, light, sizes and finishes, not to make marketing
images.

## Can it be replicated?

**Yes, with a caveat.**

| Part | Reuse on another house |
|---|---|
| The 3D viewer, finishes, furniture, saves, walkthrough | **As is.** It renders whatever model file you give it. |
| The model file format (schema) and its validation | **As is.** |
| The extraction tools (CAD → model) | **Partly.** The core steps are general, but much of the builder handles quirks of this one plan set. Expect to adapt it. |
| The "facts" files that correct or complete the drawings | **Start empty.** These are specific to every house. |
| Checking every number against the sheets | **Every time.** This is where the accuracy comes from. |

**The deciding factor is whether you can get the CAD files.** With DWG files from the architect,
a new house is very doable. With only a PDF of the plans, it's possible but much slower. This
project began from the PDF and switched to the DWG files as soon as they were available,
because the DWG is better in every way that matters (see "PDF only?" below).

## What you need

### 1. The drawings

| Source | Needed for | How important |
|---|---|---|
| **DWG (CAD) files**, one per sheet, with layers | Exact geometry: walls, doors, windows, stairs, all in inches and in one shared coordinate space | **Essential** for accuracy |
| **Floor plan for each level** | Walls, rooms, openings, stairs | Essential |
| **Door and window schedules** | Every opening's width, height and sill, keyed by the architect's mark (D110, window B) | Essential |
| **Building sections** | Floor-to-floor heights, level datums, how stairs actually rise | Essential |
| **Exterior elevations** | Window sills and heads, roof heights | Very helpful |
| **Reflected ceiling plans (RCPs)** | Ceiling heights, which often vary room by room | Very helpful |
| **Roof plan** | Roof planes, slopes, overhangs | Needed for the roof |
| **Site plan** | Retaining walls, driveway, decks, grade steps | Needed for the site |
| **The approved permit PDF** | Anything not in the CAD model space: schedules, datums, notes | Reference |
| **Stated floor areas per level** (from the plans) | The main accuracy test (see Validation) | Strongly recommended |

**What to ask the architect for:**
- the DWG files for every sheet, saved as AutoCAD 2018 or earlier if possible (newer formats
  convert less reliably with free tools);
- a list or description of their layer names;
- the schedules as a spreadsheet, if they have one;
- an IFC or Revit export, if they're willing. That would replace most of the extraction work.

### 2. Knowledge from the site

The drawings show the design, not what got built. Changes made on site (a wall moved, steps
removed, a retaining wall dropped) need the owner's word and photos. These are recorded as
"as-built" facts so a rebuild doesn't quietly undo them.

### 3. Tools

- **Node.js (current LTS) and pnpm** to run the tools and the app.
- **LibreDWG** (`dwg2dxf`) to convert DWG to DXF. The free **ODA File Converter** handles newer
  AutoCAD versions better if LibreDWG comes up short.
- **Poppler** (`pdftoppm`) to render PDF sheets as images for reading heights and notes.
- **Headless Chrome** to check the 3D view automatically (screenshots, picking what's under a
  point).
- **An AI coding agent such as Claude Code** is how this model was built. It did the extraction
  code, the cross-checking, and the debugging against the sheets. A person still supplies the
  judgment: confirming what was built, and which reading of an ambiguous drawing is right.
- Optional: **Vercel** (or any static host) to publish the app.

## The one idea that makes it work

**The tools write a single model file, and the app draws only that file.** They never talk
directly.

```
DWG files ──convert──► DXF ──extract──► draft model ──check and correct──► house.model.json
                                                                              │
                                                                      the 3D viewer
```

`house.model.json` is the contract between the two halves:

- **In feet**, so any number can be compared to a sheet without arithmetic.
- **Openings keyed by the architect's own schedule marks** (D110, window B), so each size lives
  in exactly one place and matches one row of the schedule.
- **Walls drawn in their own building block's coordinates.** Most houses are one or more
  rectangular blocks, sometimes rotated relative to each other. Each wall records which block
  it belongs to.
- **Unknown values are `null`, never a guess.** The app refuses to load a model with missing
  geometry, which forces the gap to be filled from a drawing.

This split is what makes the result trustworthy. If a wall is in the wrong place, there is one
readable file to check, not a chain of parsers and renderers.

## The pipeline, step by step

1. **Convert DWG to DXF.** One DXF per sheet. Then check the entity counts the build prints
   against the drawing, because free converters can silently drop entities on newer AutoCAD
   files.
2. **Find the building's blocks (frames).** Measure the angle of every wall segment. The
   dominant angles are the rectangular blocks; this house has three, at about 70°, 80° and 10°.
   Detect them once, across all levels together, or the floors won't stack exactly.
3. **Extract walls from the wall layers.** Typical layer names are `A-WALL`, `I-WALL` and
   `S-FNDN`.
   - Pair the two drawn faces of each wall into a centerline with a thickness.
   - Join corners, and close small gaps and jogs.
   - Classify each wall as exterior, interior or foundation, by thickness and by whether it sits
     on the building's outer edge.
4. **Place doors and windows.** The door and window blocks (`A-DOOR`, `A-GLAZ`) carry position,
   rotation and usually the size in the block name. Match each one to a schedule row, then take
   sills from the schedule or, where it says "varies", from the elevations.
5. **Set levels and heights.**
   - Level elevations and floor-to-floor heights come from the sections, read against their
     printed datums.
   - Ceiling heights come from the reflected ceiling plans, registered onto the floor plans.
6. **Build floors and rooms.**
   - Floor slabs are a set of rectangles per level.
   - Room areas come from flooding outward from each room label.
   - Decks and paving come from the site and floor plans.
7. **Build the stairs.** Treat this as its own job. Read a section that cuts each stair to know
   whether the drawn lines are risers or treads, how many risers there are, and where the
   landings sit. On this set every drawn stair line is a riser, and the first reading undercounted
   the main stair's risers.
8. **Build the roof** from the roof plan and the heights on the elevations.
9. **Build the site:** retaining walls at their stated heights, plus the driveway and the ground
   pad.
10. **Record facts where the drawings are silent or wrong.** Each fact is a short entry with
    the measurement and the sheet it came from, never a quiet edit to the model. This house
    needed facts for:
    - stairs, read from sections;
    - landings between floors;
    - deck areas the plan didn't draw;
    - doors and clerestory windows missing from the plans;
    - window sills read from the elevations;
    - changes the contractor made on site.
11. **Give walls stable IDs.** Each ID is built from the wall's measurements, for example
    `W-L2-564x308-070`. Saved finishes stay attached to the right walls when the model is
    rebuilt, and a wall that moves slightly keeps its saved finish.
12. **Validate** (next section), then publish.

## Validation: how you know it's right

- **Area checks.** Each level's slab area must match the area stated on the plans within ±3%.
  A wrong scale can't pass this test. If geometry changes and the test fails, the geometry is
  wrong; don't loosen the tolerance.
- **Byte-identical rebuilds.** Rebuilding the model from the same drawings must produce the
  same file, byte for byte. Any difference is an unintended change.
- **Every number traced to a sheet.** Whenever a value is quoted, render a crop of the sheet
  next to it and check it by eye.
- **Unit tests for the geometry rules**, about 475 for this house. Make each new test fail once,
  by undoing the code it protects, before trusting it.
- **Visual checks in a real browser.** An automated headless Chrome session moves the camera,
  takes screenshots, and reports what surface is under a given point. That catches things
  numbers miss, like a wall floating in the air or a railing nobody would build.

## What takes the longest

In rough order:

1. **Stairs.** Riser counts, landings, which flight is outside, and walls that follow the stair
   down.
2. **Heights.** Datums, plate heights, ceilings that vary by room, sills marked "varies".
3. **Site and retaining walls.** Site plans often leave grading to the civil engineer and carry
   few elevations.
4. **Odd openings.** Fully glazed runs (drawn with a single face, so wall pairing misses them),
   doors with no wall drawn around them.
5. **The roof**, where multiple roof planes meet.

For scale: this model took about 120 commits between September and December 2026, working part
time. That includes building the pipeline and the whole viewer from scratch, plus finishes,
furniture, and a lot of back-and-forth. With the pipeline already built and a clean DWG set,
a first walkable model of a new house is a matter of days. Getting every number to check out
against the sheets takes longer, typically a few weeks part time. Most of that time goes to the
items above.

## Pitfalls already hit

- **Use the DWG, not the PDF.** In a PDF the text is flattened into vector shapes, so text
  extraction recovers almost no dimensions.
- **CAD's north points the other way.** CAD's Y axis is north, while the 3D ground plane puts
  +Z toward the viewer. Map north to −Z, or the building comes out mirrored north to south.
- **Nothing is aligned to the page.** Find each block's rotation and work in its own
  coordinates.
- **Block definitions aren't building geometry.** Shapes inside a block definition sit at the
  origin until the block is inserted. Reading them as walls puts phantom walls at (0, 0).
- **Converters fail quietly.**
  - `dwg2dxf` refuses to overwrite an existing file but still reports success. Delete old output
    before converting.
  - Free converters can drop entities from newer AutoCAD files. Compare wall counts with the
    drawing.
- **A glass wall has one drawn face**, so wall pairing can't find it. Detect those runs
  separately.
- **Stairs: check a section.** Never assume drawn lines are treads.
- **Ceiling heights vary by room.** Don't use one plate height per level; read the reflected
  ceiling plans.
- **Registering the elevations by fitting their alignment can fail.** When the reference points
  sit almost in a line, the fit is unstable. Register using known points rather than fitting the
  rotation.
- **Never fill a gap with a plausible number.** Leave it `null` until a sheet gives the value.

## PDF only?

Possible, but plan on weeks more work and less certainty. This project's first pipeline did
exactly that:
- converted the PDF's vector drawings to SVG;
- calibrated the scale from known dimensions (a garage's area, the roof frontage, standard wall
  thicknesses);
- found walls by pairing parallel lines;
- filtered out dimension strings, hatching and the title block.

It worked well enough to start, but every step needed calibration and judgment that the DWG
provides for free.

## Starting a new house: checklist

1. Get the DWG set, the permit PDF and the schedules. Ask for IFC or Revit if available.
2. Copy the viewer and the tools. Clear out everything specific to the old house:
   - the facts files;
   - the default furniture-and-finish scheme;
   - the wall-ID migration table;
   - the project name and camera views.
3. Map the new set's sheet names and layer names to the tools. Architects mostly follow the
   AIA naming standard (`A-WALL`, `A-DOOR`, …), but check.
4. Transcribe the door and window schedules as printed, keeping the sheet's own wording so they
   can be checked row by row.
5. Convert, build, and read the build's report: wall counts, unmatched openings, missing sills,
   wall-ID changes.
6. Add the area checks for the new levels before anything else.
7. Work through stairs, heights, site and roof, adding a fact with a sheet citation for each
   correction.
8. Walk the model in the browser. Compare against the architect's renderings and, once
   construction starts, against site photos.
9. Record on-site changes as as-built facts.
10. Publish, but leave the street address out of the model file: anything in it ships to every
    visitor.

## Privacy

- Keep the plans, DWG files and converted DXF files out of any public repository.
- The model file is public once the app is published, so don't put the address or permit number
  in it.
- Don't copy the architect's or plan reviewers' contact details into the project.

# Part 2: Instructions for an AI coding agent

You are building a browser-based 3D model of a single house from its architectural drawings. The
owner will judge real decisions with it: whether furniture fits, how high a window sill is, what
a finish looks like on a wall. **Accuracy beats features.** A wrong number that looks plausible
is the worst possible failure, because nobody will catch it.

## Non-negotiable rules

1. **One model file is the single source of truth for geometry.** The offline tools write
   `src/model/house.model.json`; the app renders only that file. Never hardcode a dimension in
   render code. If a builder needs a number the model doesn't carry, add a field to the schema.
2. **Never guess a dimension.** Every number comes from a specific sheet. If you can't find it,
   store `null` and say the work is blocked on that value. Don't invent a "typical" one.
3. **Corrections go into fact files, not hand edits.** When the extraction reads a drawing
   wrong, or the drawing is silent, add an entry in `tools/data/`. Each entry carries the
   measurement and a `because` string citing the sheet, and you then rebuild. Never edit
   `house.model.json` by hand, and never add a special case to a mesh builder.
4. **Rebuilds must be byte-identical.** Running the build twice from the same inputs must produce
   the same file. Any diff is an unintended change; explain it before keeping it.
5. **Show your evidence.** Before quoting a number from a drawing, render the sheet region to an
   image and look at it next to the number.
6. **Ask the owner only when two readings of the drawings give different geometry.** Otherwise
   decide from the sheets and record why.
7. **Never break saved user data.** Saves reference wall IDs and a compact data format. Changing
   either needs a migration and a test that old saves still load.
8. **Keep the plans private.** DWG, DXF and PDF files never get committed. Enforce it with a
   pre-commit hook. Keep the street address and permit number out of the model, because the
   model ships to every visitor.
9. **A test proves nothing until you've seen it fail.** Undo the change it guards, watch it go
   red, then restore.
10. **Write American English** in UI text, comments and docs.

## Inputs to ask the owner for before writing code

- The DWG set (one file per sheet), and the approved permit PDF.
- The door and window schedules (usually one sheet, e.g. A501), and the room finish schedule if
  there is one.
- The stated conditioned square footage of each level. These become the area tests.
- Which sheets are the floor plans, sections, elevations, ceiling plans, roof plan and site plan.
  Build a sheet index table in the README.
- Any changes made on site versus the drawings, with photos.

## Stack

Use exactly this stack unless the owner asks otherwise. It's what the reference build uses, and
every piece below has been exercised against a real house.

| Concern | Choice |
|---|---|
| Language | **TypeScript 5.5+**, `strict: true`, everywhere (app and tools) |
| Package manager / runtime | **pnpm**, **Node 22** |
| App build | **Vite 6** with `@vitejs/plugin-react-swc` |
| UI | **React 18.3**, **Tailwind CSS 3.4**, `clsx` + `tailwind-merge` (a `cn()` helper) |
| 3D | **three 0.169**, **@react-three/fiber 8.17**, **@react-three/drei 9.114** (OrbitControls, PointerLockControls, Html, Line) |
| Model validation | **zod 3.23**: one schema; the app refuses to start on a model that fails it |
| Offline tools | TypeScript run with **tsx 4**. A **hand-written minimal DXF reader**; no CAD library |
| DWG → DXF | **LibreDWG** `dwg2dxf` (`brew install libredwg`); **ODA File Converter** as the fallback |
| PDF sheets | **Poppler** `pdftoppm -r 200 -f N -l N -png` to read a sheet as an image |
| Tests | **Vitest 3** in node. Unit tests for all geometry and data rules; no DOM component tests |
| Lint / format | **ESLint 9** flat config with `typescript-eslint` 8 and `eslint-plugin-react-hooks`; **Prettier 3** with `prettier-plugin-tailwindcss` |
| Git hooks | **lefthook** pre-commit: block plan files, typecheck, lint, test |
| Visual checks | **Headless Chrome over the DevTools protocol** (a small Node script using the built-in `WebSocket`), driving a `?debug` probe in the app |
| Hosting | Any static host; the reference uses **Vercel**. No backend, ever |

Deliberately excluded:
- **No backend, database or API calls.** Saves live in the browser, in files and in URLs.
- **No CSG or boolean geometry library.** Walls are extruded 2D shapes with holes.
- **No physics engine.** Walk collision is 2D circle against segments.
- **No PBR texture maps, HDRI or post-processing.** Materials are flat, and the textures are
  drawn procedurally on a canvas at true scale.
- **No downloaded 3D furniture models.** Pieces are built procedurally from parts, so a resized
  sofa stays a sofa.

## Repository layout

```
tools/                     offline, run by hand, never imported by src/
  09-dwg-to-dxf.sh         DWG -> tools/out/*.dxf (gitignored)
  10-dxf-model.ts          DXF + facts -> src/model/house.model.json, prints a report
  11-audit.ts              defect report: voids, rough edges, wall gaps
  lib/                     dxf.ts (reader), dxf-walls.ts (frames, wall pairing), openings.ts,
                           slab.ts (rectangles), features.ts (stairs, railings), roof.ts,
                           site.ts, elevation.ts, rcp.ts (ceiling plans), dimensions.ts
  data/                    FACT FILES: schedules (transcribed verbatim), stair facts, landing
                           pads, deck clearings, undrawn doors, clerestories, elevation sills,
                           as-built changes
  sheets/                  optional: generators for contractor PDFs (HTML -> headless Chrome)
src/
  model/                   schema.ts (zod), loadModel.ts (fail fast), house.model.json,
                           wallId.ts + wallIdMigration.ts, format.ts (feet-inches)
  geometry/                coords.ts, buildWalls.ts, buildFloors.ts, buildGlazing.ts,
                           buildFeatures.ts (stairs, railings, roof, site), roofHeight.ts,
                           stairHeight.ts
  scene/                   Scene.tsx, House.tsx, Lighting.tsx, Materials.ts, textures.ts,
                           themes.ts, cameraPresets.ts, backdrop.ts, Probe.tsx (?debug)
  modes/                   WalkMode.tsx
  physics/                 collide.ts (2D, walls + drawn railings), surfaces.ts (what you
                           stand on), walk.ts (one frame, pure), reachability tests
  furniture/               catalogue.ts, shapes.ts (parts), build.ts, Furniture3D.tsx,
                           edit.ts (pure maths), EditOverlay.tsx, useFloorDrag.ts
  state/                   scheme.ts (save format), history.ts (undo), defaultScheme.json
  rooms/ ui/ App.tsx
agent-docs/                ADRs and extraction findings: write down every non-obvious lesson
```

## The model format

Write the zod schema first. Units are feet, plan coordinates are X east and Y north, and the
model is self-contained. The reference schema has these parts:

- **levels**: `id`, `name`, `elevation` (feet on the architect's datum), `defaultCeilingHeight`
  (nullable), `conditionedSF` (the stated area, used by tests), `slab` (floor as rectangles
  `[x, y, w, h]` in plan coordinates), and `deck` rectangles.
- **frames**: `id`, `origin`, `rotationDeg`. One per rectangular building block.
- **openings**: a map keyed by size or type, each with `kind` (door or window), `width`,
  `height`, `sill`, `glazed`, `exterior`, and the schedule mark.
- **walls**:
  - `id`, `level`, `frame`;
  - `start`/`end` (centerline in frame coordinates), `thickness`;
  - `kind` (exterior, interior or foundation), `height` (nullable override), and flags such as
    `corner`, `stairwell` and `risesToRoof`;
  - `openings: [{ ref, offset, sill? }]`. Sizes live only in `openings`; walls just reference
    them.
- **rooms**: `num`, `name`, `level`, `polygon` (may be empty while not yet traced), `labelAt`,
  `ceilingHeight`, `floorFinish`.
- **roof**, **railings**, **stairs** (runs with risers, treads and landings), **pads**
  (landings at a height that is neither floor, like the one outside the entry door),
  **dimensions** (the architect's own), **driveway**/paving.
- **project**: a name only. No address.

## Build order

Work in phases. Don't start a phase until the previous one's checks pass.

### Phase 0: Scaffold
- Vite + React + TS strict + Tailwind + Vitest + ESLint + Prettier + lefthook.
- Add the pre-commit hook that refuses staged `*.pdf`, `*.dwg`, `*.dxf` and `tools/out/`.
- **Done when:** typecheck, lint and test pass on an empty app.

### Phase 1: Read the drawings
- `09-dwg-to-dxf.sh`: convert every sheet; delete the old output first; fail loudly on empty
  output.
- `lib/dxf.ts`: parse DXF group-code pairs into entities.
  - Handle `LINE`, `LWPOLYLINE` (vertices repeat code 10/20), `ARC`, `CIRCLE`, `INSERT`, `TEXT`
    and `MTEXT`.
  - Skip entities inside block definitions; their geometry sits at the origin.
  - Read `$INSUNITS`, which is usually inches, and convert to feet.
- Print the entity counts per layer for each sheet.
- **Done when:** the wall-layer counts look plausible against the drawing, and you've listed
  the set's layer names in `agent-docs/`.

### Phase 2: Frames and walls
- Detect frames from the segment angles on the wall layers, pooled across all floor plans, and
  weighted by segment length.
- Pair parallel faces into walls: centerline plus thickness. Expect thickness clusters near 4″
  and 6″, plus foundation walls.
- Join corners, close small gaps and jogs, drop dangling slivers. Classify walls by thickness
  and by the building envelope.
- Give each wall a stable ID made from its measurements:
  `W-<level>-<x>x<y>-<bearing>`.
- **Done when:** a top-down render of each level matches the plan sheet by eye, and the build
  report shows no unexplained gaps.

### Phase 3: Openings
- Read the door and window `INSERT`s: position, rotation, and the size parsed from the block
  name.
- Match each one to a row of the transcribed schedule, then attach it to the wall it sits in as
  `{ ref, offset }`.
- Find sills from the schedule. Where it says "varies", read them from the elevations,
  registered by their datum labels.
- Handle the known traps:
  - **fully glazed runs** have a single drawn face, so pairing misses them;
  - **doors with no wall drawn around them** need a wall inferred.
- **Done when:** every schedule mark is placed or listed in the report with a reason.

### Phase 4: Levels, slabs, ceilings, rooms
- Read level elevations from the sections, against their printed datums.
- Build the slab as rectangles per level.
- Register the reflected ceiling plan onto the floor plan to read per-room ceiling heights.
- Flood rooms from their label anchors.
- **Done when:** the area tests pass. Each level's slab must be within ±3% of its stated square
  footage. Never widen the tolerance to make a test pass.

### Phase 5: Viewer
- **Coordinates:** map plan to world as `world = (x, height, -y)`. The minus sign matters:
  without it the building comes out mirrored north to south. Center the plan and lift the lowest
  floor to y = 0.
- **Walls:** extrude each one from a 2D `THREE.Shape` drawn in the wall's own elevation plane,
  with one `THREE.Path` hole per opening. Merge the geometry per material group to keep draw
  calls low.
- **Lighting:** add floors, glazing, a sun light with soft shadows, and ACES tone mapping.
- **Controls:** OrbitControls with makeDefault and a ground clamp. Recentering must work even
  when the view is already at its default.
- **Debug probe:** add `?debug` and expose `window.__dd` with `look(from, at)`,
  `pick(x, y)` (what is under a screen point) and `inventory()`.
- **Fail fast:** `loadModel` validates the model with zod and shows the error on screen if it
  fails. Don't add fallbacks.
- **Done when:** headless screenshots from each side match the architect's renderings and
  elevations.

### Phase 6: Stairs, railings, roof, site
- **Stairs:** read a section through every stair first, to learn whether drawn lines are risers
  or treads, the riser count and where the landings are. Record what each section states in
  `tools/data/stair-facts.ts`.
- **Railings:** wherever a wall from another floor already guards an edge, drop the railing.
- **Roof:** build it from the roof plan and the elevation heights.
- **Site:** retaining walls at their stated heights, and ground pads at the levels the sheets
  give.
- **Done when:** the walkthrough can climb every stair between levels, and the roof and site
  match the elevations.

### Phase 7: Walkthrough
- PointerLockControls at eye height.
- 2D circle-against-segment collision against the walls of the storey your feet are in, plus
  the railings the scene draws (with their heights, so you can pass under a rail overhead).
- Stand on what is drawn: each step block, landing, pad and floor. Step up at most a riser,
  fall to anything lower, and let the level follow the feet. Don't use invisible ramps per
  flight: off the ramp you have no floor to stand on, which is where the bugs were.
- Reveal the level you walk onto, and hide the roof while walking.
- **Done when:** a test proves every labeled room is reachable on foot, and a test walks every
  stair up and down one riser at a time.

### Phase 8: Finishes
- A finish library drawn procedurally on canvas at true scale (a 4×8 ft panel, 8″ lap siding).
  Give each finish a swatch, roughness and metalness.
- Per-wall assignment, plus named themes that map wall roles to finishes. Keep the roof finish
  as a single value.
- **Done when:** a finish can be picked by clicking a wall, and undone.

### Phase 9: Furniture
- A catalog of pieces at real US sizes. Each piece is built from parts (boxes, cylinders and
  ellipsoids) in a unit box, scaled to its footprint.
- Test that **no part leaves the footprint**, so placing a piece answers "does it fit" honestly.
- A top-down edit mode on the 3D view:
  - drag a piece to move it;
  - eight handles resize it, with the opposite side fixed and sizes rounded to whole inches;
  - a knob rotates it and snaps to the house's wall angles;
  - labels show the gap from each side to the nearest wall face.
- Keep all the edit maths in pure, unit-tested functions.

### Phase 10: Saves and undo
- **Compact wire format:**
  - finishes grouped by finish (`{ finish: [wallIds] }`);
  - furniture as rows `[id, kind, level, x, y, w, d, h, rotation, label?]`;
  - the roof finish as one value.
- **Load order:** a `?s=` link first, then the browser autosave (base64url JSON under a
  versioned key), then the shipped default scheme.
- **Named saves and files:** saves in `localStorage`, plus a downloadable JSON file
  `{ kind, version, name, savedAt, scheme }`.
- **Validate on every load:** drop unknown walls and finishes rather than crashing. Map renamed
  wall IDs through a migration table.
- **Undo history:** coalesce a continuous drag into one undo step.
- **Done when:** a round-trip test passes, and a save made by the previous build loads
  unchanged. Prove it by building the old commit and comparing in headless Chrome.

### Phase 11: Facts and as-built
- Fill the fact files until the build report has no unexplained items.
- Record each change made on site as an as-built entry. Make each wall match exactly one wall,
  or have the build throw.

### Phase 12: Publish
- Build to static files. Set a frame-ancestors Content Security Policy if the app will be
  embedded on a site.
- Confirm the deploy by polling the live bundle for a string from the new build.

## Verification loop

Run this after every change:

1. `pnpm test`, `pnpm typecheck`, `pnpm lint`, and `pnpm build` (the build also runs `tsc -b`).
2. If the change touches the tools, run `pnpm model:build`, read the report, and check that the
   output is byte-identical unless you meant to change it.
3. If the change is visible, load the page in headless Chrome with `?debug`, aim the camera
   with `__dd.look`, take a screenshot and look at it. Use `__dd.pick` when you need to know
   exactly which surface is on screen.
4. For a new test, make it fail once by undoing the code it guards.
5. Write any non-obvious finding into `agent-docs/`, so the next session doesn't rediscover it.

## Known traps

These cost the reference build real time:
- PDF text extraction is useless on plan sheets. Use the DWG.
- CAD's Y axis is north. Map it to world −Z.
- Detect frames once across all levels, or the floors won't stack.
- `LWPOLYLINE` vertices repeat group codes 10/20; reading only the first pair drops the polygon.
- Block-definition geometry sits at the origin. Read `INSERT`s, not block contents, as model
  geometry.
- `dwg2dxf` won't overwrite an existing file but still exits 0. Delete old output first.
- A fully glazed run has one drawn face.
- Drawn stair lines may be risers, not treads. Check a section.
- Ceiling heights vary by room.
- Fitting a rotation to nearly collinear points is unstable. Register the elevations from
  known datums instead.
- `PointerLockControls` has no `target`. Guard any code that assumes the active controls are
  OrbitControls.
- r3f fires `onClick` at the end of a drag. Track pointer movement so that orbiting doesn't count
  as a click.

## Kickoff prompt

Paste this into the agent, together with the drawings:

> Build a browser-based 3D model of my house from its architectural drawings, following Part 2
> of REPLICATING.md exactly: same stack, layout, rules and build order. The DWG files are in
> `<folder>` and the approved permit PDF is `<file>`. The stated conditioned areas are
> `<level: square feet, …>`. The schedules are on sheet `<sheet>`. Start with Phase 0 and
> Phase 1. Before writing extraction code, list the sheets, the layer names and the entity
> counts per layer, and propose a sheet index. Never guess a dimension; ask me only when two
> readings of the drawings lead to different geometry. Stop after each phase, show me the
> evidence that its checks pass, and wait for my go-ahead.
