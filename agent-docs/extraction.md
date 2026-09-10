# Extracting geometry from the plan set

## The source is the DWG set, not the PDF

```
~/Downloads/2113 Dimple Dell Residence - CAD Plans/    (26 files, AutoCAD 2018 / AC1032)
```

Everything below the horizontal rule is the earlier PDF work. It is kept because the findings about
the building itself (level datums, ceiling heights, the two rotated blocks) still hold and were
independently confirmed by the DWG — but **the PDF pipeline is retired**. Do not build on it.

### Why the DWG is better, point for point

| Problem with the PDF                                                              | With the DWG                                                                                 |
| --------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Scale had to be calibrated (garage area, roof frontage, wall-thickness quantum)   | `$INSUNITS = 1` — **one unit is one inch**, exact by construction                            |
| Walls inferred from stroke width, then parallel-paired out of furniture and hatch | Geometry is **layer-classified**: `A-WALL`, `I-WALL`, `S-FNDN`, `A-DOOR`, `A-GLAZ`, `S-STRS` |
| Doors and windows unplaceable                                                     | `INSERT` entities carry position, rotation, and size **in the block name**                   |
| Sheet border and title block had to be filtered out                               | Not present in model space                                                                   |
| Levels needed registering against each other                                      | Both levels are in the **same model space** — X -583.4…-509.4 ft, Y 256…320 ft               |

Block names carry real sizes that match A501 exactly: `garage_door_216x96` is D217A (18'-0" x 8'-0"),
`Door-Exterior-Single-Entry-...-Wood_Clad - 42_ x 96_` is D201 (3'-6" x 8'-0").

### Converting

```bash
brew install libredwg
pnpm dxf:convert     # tools/09-dwg-to-dxf.sh -> tools/out/*.dxf
pnpm model:build     # tools/10-dxf-model.ts  -> src/model/house.model.json
```

LibreDWG's AC1032 (2018) support is partial and it prints errors on some sheets. Output is still
usable, but `10-dxf-model.ts` reports face-segment and wall counts so a silent truncation shows up
as numbers that do not match the drawing. If a sheet ever comes through visibly short, use the ODA
File Converter instead — it handles 2018 properly.

### The building has THREE rectilinear blocks, not two

The PDF analysis found two. Pooling both levels' DWG wall layers finds three:

| Frame   | Rotation   | Aligned wall length |
| ------- | ---------- | ------------------- |
| `main`  | 69.701 deg | 2,305 ft            |
| `wing`  | 80.000 deg | 1,696 ft            |
| `third` | 10.162 deg | 83 ft               |

`main` and `wing` are **10.3 deg apart**, matching the PDF finding. The third is small but real.
Frames are detected **once, pooled across both levels** — per-sheet detection lets the levels
disagree by a fraction of a degree, which compounds across a 70 ft building into walls that no
longer stack.

### Orientation: CAD is Y-up, three.js ground is XZ

`coords.ts` originally mapped plan Y straight to world Z, a rule inherited from the SVG pipeline
where page Y really did increase downward. **DWG is the opposite: +Y is north.** Looking down at the
XZ ground plane puts +Z at the bottom of the screen, so north must become **-Z**. Getting this wrong
mirrors the building north-to-south — it put the garage and front door on the north side when the
drawing has them south, and the deck south when it should be north.

Confirmed against `A-AREA-IDEN`, which carries room-name MTEXT at real coordinates:

| Room         | Plan position (ft) |                                      |
| ------------ | ------------------ | ------------------------------------ |
| 2-CAR GARAGE | (-567.4, 276.2)    | lowest Y = south, lowest X = west    |
| ENTRY        | (-550.1, 289.2)    |                                      |
| KITCHEN      | (-553.6, 312.9)    | highest Y = north, where the deck is |

### Floor slabs: rectangles, not a polygon

Contour tracing of the footprint was tried and abandoned. The boundary of a real footprint contains
saddle vertices where the region pinches to a point, and every chaining rule tried there split one
1,530 SF loop into three fragments (723, 279 and 120 edges) that then failed the minimum-area
filter — tracing 761 SF of a 1,530 SF slab. Fixes attempted and ruled out: storing multiple outgoing
edges per vertex, planar face traversal (next edge clockwise from the reverse of the incoming one),
and closed-loop Douglas-Peucker.

Greedy rectangle meshing replaced it: grow right, then grow down while the full width stays filled.
It cannot split, needs no tie-breaking rule, and collapses ~24,000 cells into ~150 rectangles.
**A floor is a mesh; a polygon was never the thing we needed.**

| Level | Slab                  | Stated                                          |
| ----- | --------------------- | ----------------------------------------------- |
| L1    | 1,518 SF in 154 rects | 1,755 SF conditioned (-13%)                     |
| L2    | 1,637 SF in 143 rects | 1,735 SF = 1,245 conditioned + 490 garage (-6%) |

The L1 shortfall is real and unexplained — likely walk-out areas whose enclosing walls sit on layers
not in `SLAB_LAYERS`. Recorded rather than tuned away: the slab is a visual floor, not area truth.

### Doors and windows

`A-DOOR` / `A-GLAZ` INSERT entities carry an insertion point, a rotation, and their size inside the
block name. Three name shapes appear, and a parser handling only the first drops the garage door:

| Shape    | Example                                                    | Size          |
| -------- | ---------------------------------------------------------- | ------------- |
| imperial | `... - 32_ x 84_-2082405-2`                                | 32" x 84"     |
| metric   | `... - 0650 x 2134mm-...`                                  | 650 x 2134 mm |
| bare     | `garage_door_216x96-...`                                   | 216" x 96"    |
| none     | `Door-Sierra-Bi-Fold-Full_Glass-4-Panel-Outswing-Standard` | from A501     |

The fourth shape is the living room's glass. Two families state no size anywhere in the name, and
both are large exterior openings: the 12 ft bi-fold and the 6 ft sliding atrium door. They were
silently dropped, which is what the "large gap" in the living room wall was — not a modelling
failure but a parse failure. Both map to exactly one A501 mark (`D202`, `D110`), so the **size is
taken from the schedule while the position and rotation still come from the INSERT**. Nothing is
invented: the drawing says where, the schedule says how big.

The file has **no ATTRIB entities**, so the door tags do not carry their A501 mark. Opening types are
therefore derived from the blocks and cross-checked against the transcribed schedule — a genuine
two-source test, since the DWG blocks and the hand-typed A501 table are independent. 25 of 26 types
match; `W-18x34` (1'-6" x 2'-10") is placed in the drawing but has no schedule row, and is recorded
as a known discrepancy rather than allowed for in general.

**The openings sit in the gaps they create.** A wall is drawn as two faces interrupted at every
opening, so pairing yields stubs with the door's insertion point in the gap between them, belonging
to neither. A first attempt required both flanking stubs plus a gap matching the opening width; it
placed **7 of 62**. Attaching each opening to the single nearest collinear wall and extending that
wall to cover it places **48 of 62** — the wall line is demonstrably real, so growing it by at most
the opening's width invents nothing. Collinear walls are then merged, which also rejoins the stubs
either side of a door into one wall with one hole.

Window sills are not in plan geometry. They come from the A501 row matching the size. Where A501
says `<varies>` (types A and W) or no row matches, the sill stays **null and the wall is left
unpunched** — an unpunched wall is honest, an invented sill is not.

**Which doors carry glass — three conditions, all required.** Openings are keyed by SIZE, and
`D-32x84` matches **thirteen** A501 rows: one exterior full-lite door and twelve interior ones. So
"is this size glazed" is a question the schedule cannot answer for it, and answering it anyway put
tinted panels across a dozen interior doorways. A door is glazed only when (1) its size names
exactly one row, (2) that row is `Exterior`, and (3) the row's type or the block name says glass.
Four sizes qualify on (1): `D110`, `D201`, `D202` and the overhead `D217A` — which is the useful
negative, since it passes (1) and (2) and is stopped only by "no windows" in its own block name.

**Measure opening offsets LAST.** `attachOpenings` records an offset from the wall's start, and
`joinCorners` / `closeGaps` then move that start — they extend wall ends to meet their neighbours.
An offset measured before those passes is stale by however far the near end grew, and the error is
invisible: the opening is still inside its wall, just in the wrong place along it. 16 of 50
openings were affected; the worst was the living room's fixed window, sitting **14.9 ft** from where
the plan puts it, mirrored about the wall's centre. `reoffsetOpenings` re-derives every offset from
the INSERT's own position after the geometry is final, which is possible precisely because the
placement — not the offset — is the primary record.

A 0.28 ft consequence of that fix is worth recording on its own: the driveway flood is anchored on a
point stepped off the garage door, and correcting the door's position moved that step onto a score
joint on A002, losing the anchor and two thirds of the paving. The step is now a **ladder** of
distances (4, 6, 8, 10 ft); ones that land on linework fail harmlessly and ones that reach another
region are dropped by the area cap. A single magic offset was always going to be brittle.

Two traps in the geometry:

- **A hole edge coincident with the shape boundary makes `ExtrudeGeometry` hang**, not throw. Every
  hole is inset by 0.02 ft.
- **Round wall endpoints before deriving the length from them.** Clamping an opening against the
  unrounded length and rounding afterwards leaves it thousandths past the wall end, which the
  schema's overrun check correctly rejects.

### A fully glazed run has ONE drawn face, so pairing cannot find it

`detectWalls` builds a wall from its two faces. Where a run is all glass there
is only one to find: A-WALL carries the outer line and nothing behind it,
because there is nothing behind it. The living room's 12 ft bi-fold sits in
exactly such a run — an 11.99 ft line at the door's own bearing, 0.29 ft off its
insertion point, with 1 ft jamb returns at either end and no inner face between
them.

Undetected, the door attached to the nearest wall that _was_ found: the kitchen
wall 0.94 ft behind it. So the glass read as flush with the kitchen when the plan
puts it forward — a two-storey bump-out, and L1's copy of it was right, which is
how Tommy spotted it.

`wallsForGlazedRuns` builds the wall from the drawing rather than the door:

| Property                       | Source                                                             |
| ------------------------------ | ------------------------------------------------------------------ |
| line, length, bearing          | the drawn A-WALL segment                                           |
| thickness                      | measured between that segment and the jamb return behind it (6.2") |
| which side the centreline sits | the side the opening block is on                                   |

Two guards matter. It only fires for openings ≥ 5 ft, and only when no detected
wall already holds the opening within its own half-thickness — the garage door
sits in a wall pairing _did_ find, and synthesising a second one there would put
a duplicate across the driveway threshold. The result stacks: L1 and L2 now both
carry the front wall at perp 0 and the wall behind it at perp −1.0.

⚠️ **Known artifact.** The jog between the two planes wants a short return wall,
and `detectWalls` does not find that either (its faces are ~0.3 ft apart with
little overlap). 31 such corners exist across the model, including the L1 twin
of this one, each leaving a notch of about a foot. Not yet addressed.

### Beside a stair, things follow the stair

A guardrail sits ON a stair, and where the stair is a well cut into the slope, so does the wall
retaining the ground beside it. Both were built flat — at their own level's floor plus their own
height — which beside a stair descending a full storey leaves them 11 ft proud at one end and
buried at the other. The ADU stairwell showed it worst: its rails came out as **two flat bands,
one at −8 and one at +3**, with the stair running diagonally between them and through both.

`stairHeight.ts` reads the elevation off the **treads**, which is the one part of a stair the
drawing states directly. No interpolation along a path: a stair with a quarter turn has no single
path parameter, and the nearest tread is both simpler and exact — a tread IS a level surface at a
known height. Distance is measured to the tread LINE, not its midpoint, because a tread is 3 ft
wide and a rail sits at one end of it.

|                | Reach  | How much of the run must be near the stair     |
| -------------- | ------ | ---------------------------------------------- |
| guardrail      | 1.5 ft | 60% — a rail on a stair runs _along_ it        |
| stairwell wall | 4 ft   | 15%, because `Wall.stairwell` already gated it |

Both numbers exist because of a failure. At a low bar, a **39 ft deck rail** that merely ends
beside a stair's head took that stair's height along its entire length. At a high bar — the whole
run near the stair — only one of the ADU stairwell's four walls found a stair at all: those runs
carry on past the well along the ADU's own west side, and the far end of a 14 ft run is nowhere
near a 5 ft flight. So beyond the stair the profile **holds level** at the height the stair
reached, which is what the ground does either side of a cut. The four walls now step down +2.5 →
−3.7, −4.7 → −6.1, −6.1 → −7.5 and level at −3.7; 46 of 75 rails rake.

⚠️ **A bounding box cannot see a rake**, which made this hard to test. The wall's highest point is
at the head of the stair either way, so `max.y` moves 0.8 ft while the far end comes down by ten.
Nor can the mean vertex height: a raked wall carries 17 profile vertices along its top against a
flat one's 2, which drags the average UP as the wall gets shorter. The test compares the top edge
at each END of the run.

### Corners: the model closes them, the renderer fills them

Two different problems wear the same face.

**In the model**, where the facade steps, two parallel walls need a short return between them and
`closeGaps` has nothing to work with — it reaches along a wall's own axis for a collinear
neighbour and to a crossing point for a perpendicular one, and two parallel walls at different
offsets have neither. `closeJogs` adds the piece: it squares the two ends up to a common position
along the walls when both are free, then inserts the return. 28 of them, mean length 1.0 ft.

The guard that matters is what counts as "already closed". Asking whether each END touches
something fired on 3 of 31 corners, because an end can sit hard against a perpendicular wall and
still leave a slot open to the parallel one beside it. The right question is whether anything
BRIDGES the two ends. Endpoints touching a neighbour went from 79% to 88%.

Corner returns are legitimately short, so they carry a `corner` flag and are exempt from the
minimum-length filter that drops detection noise — without it every one of them was dropped and
the corners stayed open. The audit excludes them from its short-wall metric for the same reason.

**In the renderer**, a wall is extruded from its centreline out by half its thickness, so where
wall A ends against wall B the square beyond A's end and outside B's centreline belongs to
neither: a t/2 × t/2 nick — 3¼" on a 2x6 — at the OUTER corner of every junction. `wallJoints`
grows each end into the wall it meets by half THAT wall's thickness, which is exactly the distance
from its centreline to its far face. The model's centrelines are untouched — they are the
drawing's own numbers — and openings shift with the extension so nothing moves relative to the
wall it is cut into.

⚠️ **Growing a wall the wrong way makes the corner FLICKER, not gape.** Coplanar faces facing the
same way render at the same depth and the winner changes as the camera moves, which on screen
reads as an unrelated bug. Two conditions keep it out, and the first naive version violated both:

1. **Only into a wall whose own END is here, at an angle ≥ 20°.** A wall that merely lands on
   another's side has no notch — the ground beyond its end is already inside the wall it landed
   on — and two parallel walls have no corner at all. Growing into a collinear neighbour buries a
   wall-length of coplanar faces: 146 of these.
2. **Never past a collinear neighbour's end, measured ALONG the growth.** A through wall split in
   two where a stem crosses it has both pieces reaching into that stem and growing through each
   other. Straight-line distance is not enough: two collinear walls of different thickness sit
   offset across, sharing a flush face, so the distance between their ends overstates the gap.
   (Real case: a 11⅞" foundation wall and a 4" wall, offset 0.3264 ft, against a half-difference
   of 0.3265 — flush to a ten-thousandth of a foot, and completely normal construction.)

Together these take the growing ends from 254 to **47**, and 47 is the right number: it is the
count of ends that genuinely terminate at a corner. A wall carrying on through a junction never
needed filling, because the wall that stops there does it.

The corner returns had the same disease from the other direction — the pair loop emitted one per
PAIR, so a corner where three runs meet produced several, **25 of 28 with another within a foot
and several exactly coincident**. Clustered by midpoint, longest kept: 28 → 14.

`pnpm model:audit` reports `coplanar overlapping faces (flicker)` for the model, and
`buildWalls.test.ts` asserts it for the GROWN geometry, which is where the renderer's own
contribution shows up. Both must read zero.

### Site retaining walls: one run, at the height its ground demands

A101 and A102 both draw the same site concrete, so each run became two 3 ft
stubs — one at −11..−8 and one at 0..+3, with 8 ft of nothing between. A102 also
splits runs differently from A101, so matching them end to end caught only some.

How tall a run is, A002 will not say: its notes are "36" MIN. HEIGHT",
"42" MIN. HEIGHT ... TO FOLLOW", and "RETAINING WALLS AS REQUIRED AT WALK-OUT
BASEMENT", none attached to a wall, and "FINAL SITE GRADING — SEE ELEVATIONS"
with no spot elevations anywhere. **The stairs settle it instead:**

- a run beside a stair that spans the levels **and passes under the roof** is the
  side of a well. That stair is inside the envelope, so the ground beside it has
  been cut to the lower floor and something has to hold it — base at the lower
  floor, top 3 ft above the upper grade. That is the ADU stairwell under the
  garage, 21 of whose 42 tread ends are under a roof plane.
- a stair entirely outside the roof is a path down a slope. The grade follows
  it, so the wall beside it is 3 ft above the local grade the whole way. The east
  stair spans the levels but has **0 of 34** tread ends under any roof, and
  Tommy confirmed 3 ft there.

Both halves of that test are load-bearing: spanning alone promoted the east
walls to 14 ft, contradicting what Tommy had already said about them.

### Stairs: what the drawing cannot tell you, and what settles it

Three faults, all from the same source: each sheet is cut at its own floor, so a
flight appears twice at two different lengths, is labelled `UP`/`DN` on at most
one of them, and shares a stairwell with flights of a different stair.

1. **A label belongs to ONE flight.** The main stair is a switchback labelled
   once, at the foot of its lower flight. That label sat 2.90 ft from one
   flight's end and 3.40 ft from the other's, and both read it — so both flights
   climbed the same way, which is not a stair. Each label now goes to the single
   flight it is nearest; a flight owning no label keeps the order it was drawn
   in, which for the upper flight of that switchback is already right.
2. **The fuller geometry must not overwrite a known direction.** A101 labels
   that stair `UP` but shows only 5 of its 7 treads. Adopting A102's 7 treads
   wholesale discarded the only statement of which way the stair runs.
3. **Distance cannot decide where a landing is.** Measured here:

   | Gap     | What it is                                                      |
   | ------- | --------------------------------------------------------------- |
   | 7.06 ft | the ADU stair's own two flights, either side of its landing     |
   | 6.40 ft | the main stair's upper flight and the top of an unrelated stair |

   The real landing is _wider_ than the false one, so no threshold separates
   them. What does is that **a flight has at most one flight above it and one
   below**: candidate links are taken shortest-first, and the loser is left with
   nowhere to go. The ADU stair — one stairwell, a landing, a quarter turn from
   the garage down to the ADU, which is how Tommy described it — comes out of
   that and nothing else.

Its riser lands at 5.74": 21 drawn treads for one storey, shallow but what the
sheet has. The main stair's is 8.25", over the IRC maximum, because of fault 2's
missing treads — recorded rather than fixed, since arriving exactly at the floor
matters more to the render.

**Walk mode needs one ramp per FLIGHT, not per stair.** A stair's two ends are
the ends of a path, and a switchback returns to within 4.18 ft of where it
started while climbing a full storey — interpolating height along that line is a
lift. Each connection is now a single flight with its own absolute end
elevations, and only the ends that are really floors hand the player between
levels.

### Decks, guardrails, stairs and roof

All four come from layers the drawing states directly, so there is far less inference than the walls
needed.

| Feature    | Layer                          | How                                                                                                                                                                          |
| ---------- | ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Deck       | `A-FLOR`, `A-FLOR-HRAL`        | Bounded by floor edges and rails rather than walls, so it is _what encloses floor_ **minus** the building, subtracted on one shared raster grid. 1,054 SF (L1), 559 SF (L2). |
| Guardrails | `A-FLOR-HRAL`                  | Drawn as two lines a few inches apart; merged to one centreline and extruded 3'-0" per the sheet note _"36" MIN. … GUARDRAIL"_. 75 rails.                                    |
| Stairs     | `S-STRS`                       | A ladder of tread lines, grouped by parallel bearing and proximity. 13 runs.                                                                                                 |
| Roof       | `A-ROOF-OTLN`, `A-ROOF` (A103) | Outline rasterised like a slab. 2,725 SF including overhangs.                                                                                                                |

**S-STRS draws TWO lines per tread** — the tread and its nosing, a couple of inches apart. Counting
both doubles the tread count and halves the going, which showed up as a "20-tread" stair only 8 ft
long: 5" per tread. After collapsing them, 10 treads over 8.2 ft = 10" going, which is a real stair.

**No single run spans the 11 ft floor-to-floor** — the main stair is a switchback, and the flights
either side of its landing group as separate runs. Inter-level stairwells are therefore identified
by pairing a lower-level run with an upper-level run whose footprint OVERLAPS it: the same physical
stair, drawn on both sheets. 3 connections found, and those are what the walkthrough traverses.

**Three filters decide what counts as an inter-level stairwell**, each added after the previous one
shipped something wrong:

1. The lower run must be labelled **UP**. A deck stair is labelled DN — it descends to the yard — but
   its footprint still overlaps the L2 sheet because the deck is drawn on both, so overlap alone
   wired the yard steps into the second floor.
2. The zone spans the **farthest tread of either run** from the foot of the climb. Using one flight
   gave a 5 ft run for an 11 ft rise, and the player shot up the stair rather than climbing it.
3. The result must be **climbable**: run at least 0.8x the rise. Pairing two short flights either
   side of a landing produced a 220% slope, which is a ladder. Real stairs are 30-37 degrees; the
   limit is deliberately generous at 45.

**Stair direction is stated, not guessed.** `S-STRS-IDEN` carries `UP`/`DN` labels: "UP" sits where a
climb starts, "DN" where a descent does, so the nearest label orients the run.

**Riser height is derived where it can be** — floor-to-floor over the riser count, so the top tread
lands exactly on the upper floor. It falls back to 7.5" only for short exterior runs whose drop to
grade is not in the drawing; that is the ordinary riser and just under the 2021 IRC maximum of 7.75".

**Roof height is derived, and is not `T.O. ROOF`.** A201's `23'-8 7/8"` is the top of the tall
clerestory-and-chimney mass, not the typical roof plane — putting a roof there would float it 12 ft
above the ceilings. The plane used is `11'-0"` (highest L2 ceiling tag, A402) + `11 7/8"` (TJI/210
rafter depth, structural general notes) = **11.99 ft** above the second floor.

**Roof heights DO exist in the elevations, but not usably.** A201/A202 are drawn in real height —
their datum labels land at `FIRST LEVEL -10.38`, `SECOND LEVEL 0.62`, `T.O. ROOF 24.36` (text
baselines ~0.6 ft above the actual -11 / 0 / 23.74). Roof lines on `A-ROOF-OTLN` span **8.0 to 23.75
ft** with slopes of **1:12 and 5.6:12**, so the roof genuinely steps a great deal. What is missing is
the correspondence: elevation views sit side by side on the sheet in their own X space, and mapping
that X back to a plan position needs each view's origin and facing direction. Not attempted rather
than approximated.

**The roof is NOT oversized**, which was an early suspicion. 2,725 SF is stable across every closing
radius and both layer sets, and L2 slab (1,592) + deck (559) + ~2 ft overhangs comes to ~2,550. The
roof covers the decks, which the A902 renders confirm are covered outdoor space.

**Roof pitch is not modelled.** A103 carries no slope callouts. It does cite the code's _"low slope
roof provisions … from 2 units vertical in 12"_, so these are shallow sheds and a flat plane is a
close approximation rather than a crude one. What it misses is the stepping between roof areas that
gives the house its character; that needs eave and ridge heights read off elevations A201/A202.

### Room areas, by flooding from the label anchors

Each room's tag anchor seeds a flood fill through the wall raster. 21 of 37 anchored rooms fill
successfully, into 11 distinct regions.

**Doorways must be sealed first, and the door linework cannot do it.** `A-DOOR` geometry lives in
block definitions at the origin and is correctly clipped away with the other symbol blocks, so
nothing in the raster closes a doorway — the first attempt flooded through every door and returned
the whole floor as one space, failing 19 of 20 rooms. Seals are synthesised instead from the door
PLACEMENTS, which carry position, width and rotation.

**Rooms sharing a region is often correct, not a bug.** Entry 201, Living Room 202 and Kitchen 203
fill to the same 554 SF because they are one open-plan space. Regions are therefore stored once and
referenced by index, and where several rooms share one the walkthrough picks the nearest of their
labels. Bath 208 sharing with 2-Car Garage 217, on the other hand, is a genuine defect — a wall
between them was never detected.

The 16 failures are rooms whose fill either escaped or landed inside a wall. They keep the
nearest-label behaviour, and the HUD says which regime it is in.

### The orphan doors: a missing wall wearing a missing door's clothes

`attachOpenings` has always returned `{ walls, placed, unmatched }` and
`10-dxf-model.ts` only ever read the first two. Every build therefore dropped
**14 openings in silence**. Reading them out was a two-line change and it named
the problem immediately.

They are not scattered. All 14 are interior, and each one's nearest collinear
wall is 2.5-4.7 ft away on a PARALLEL line — so the wall each door belongs to
was never detected. The mechanism is the one already recorded for glazed runs:
a closet front is two jamb stubs of a few inches either side of a 4 ft door,
`detectWalls` needs 2 ft of face overlap to pair a wall, and **nothing is drawn
across the doorway itself, because a doorway is a hole and a hole has no
linework.**

The drawing does carry everything needed. At the 5 ft bi-fold, faces sit at
perpendicular ±0.15 ft — a 3.5" stud wall — and the jamb caps are drawn at
along ±2.50 ft, exactly the door's half width. So `wallsForOrphanDoors`
measures rather than infers: the line and thickness from the two faces, the
extent from the stubs' own extents. The only thing it adds is the span across
the doorway, which `attachOpenings` then punches back out.

**Both faces are required, and that single rule sorted the set by itself.** Nine
doors got walls, all measuring 3.5". The other five are the frameless shower
screens (A501 marks D106B, D114B, D117B, D208B, D213B), whose glass is drawn as
faces **half an inch** apart — not a wall, and a fixture rather than an opening
in a partition. No hand-maintained exclusion list was needed: the drawing says
which is which, and the reject message quotes the measurement.

⚠️ **Do not widen the dead zone that splits the two faces by side.** It was
0.02 ft, which is very nearly the screens' own half-spacing, so a screen could
have been rejected for "only one face drawn" — a true outcome with a false
reason. It is 0.005 ft now, and the *thickness* check does the classifying,
because thickness is a measurement and an epsilon is not.

Result: openings 54 -> 63, free wall endpoints 37 -> 29, and coplanar faces
still 0 — which mattered, because nine new short interior walls are exactly the
shape of the corner-return flicker recorded above.

⚠️ **This did NOT fix the room regions, and the causal story that said it would
was wrong.** The merged regions were measured by casting a segment between the
label points of every pair of rooms sharing a region and counting wall
crossings; every pair crosses ZERO walls, so the partition between them is
absent. But it is a *different* absence: after the nine walls landed, the eight
merged regions were unchanged, still zero crossings, and rooms with no traced
region stayed at 15 of 40. Those partitions have no orphan door to point at
them, so nothing in the drawing flags where they should be.

⚠️ **The envelope claim in an earlier revision of this document was FALSE, and
the correction is the most useful thing in this section.**

It said that with every doorway sealed a flood through the collision barriers
covered 29,079 SF on L1 and 30,569 SF on L2 and escaped outdoors, so the
walkthrough could leave the house through any wall. Measured properly, with
doors sealed the flood covers **62 SF on L1** and reaches 1 of 20 rooms, and
**534 SF on L2** reaching 3 of 17 — Entry 201, Living 202 and Kitchen 203,
which is region 7's own 525 SF and is one open-plan space with no doors between
its parts. Neither escapes. **The walls hold. They always did.**

Two bugs, in the diagnostic rather than the app, and the second is worth
knowing about because nothing warns you:

1. The flood ran in PLAN coordinates while `buildBarriers` works in WORLD
   coordinates — about 600 ft away, so the grid being flooded had no barriers
   in it at all.
2. It called `blocked(barriers, x, z, r)`. `blocked` is a **path** test with the
   signature `(fromX, fromZ, toX, toZ, barriers, radius)`. The barrier array
   arrived as `fromX`, so `Math.hypot` returned NaN, `steps` became NaN, the
   loop `i <= NaN` never ran, and it returned **false for every point without a
   word**. A wrong-arity call to a JS function plus NaN comparison semantics is
   silent by construction.

Both are the same failure this document keeps recording in other forms: the
measurement looked plausible, the numbers were stable across runs, and they were
describing nothing. `src/physics/reachability.test.ts` now asserts the invariant
two-sidedly — sealed doors must confine you to your own region and keep you
indoors, open doorways must reach every room and let you out — because either
half alone is satisfiable by a mistake, and only real walls with real holes in
them pass both.

⚠️ **A perimeter envelope was built for that non-problem and then removed.**
`tools/lib/envelope.ts` survives because two of its findings are worth keeping,
even though nothing consumes it yet:

- **A050, the footing plan, is the one sheet whose perimeter closes** — 2,144 SF
  at a 0.25 ft raster, first try, no gap bridging. A foundation is continuous
  because it has no doorways. Against that, `A-WALL` on A102 encloses 54 SF, and
  adding `I-WALL`, `S-FNDN` and `A-GENM` reaches only 147 SF. So the four
  failures recorded below are confirmed by a fifth measurement.
- **Sheets can be registered exactly, from the structural grid.** A050 is drawn
  605 ft away in X from A101, which is easy to miss because its coordinates look
  plausible. All four sheets carry the same 24-segment `S-GRID`, and pairing
  grid lines by bearing and perpendicular offset gives dx = -604.870, dy = 0,
  over 19 lines, with a residual of **0.0000 ft**. That is a measurement, not a
  fit to the building's own shape — which is exactly what
  `registerRcp`-by-segment-voting cannot offer, and what the A201 elevation
  registration still needs.

And a third finding, which is why the envelope was rejected rather than shipped:
the footing trace **excludes 5 of 20 L1 rooms** (102 COATS, 103 LAUNDRY, 106
BATH, 117 ADU BATH, 120 ADU COATS — the same five that fall outside
`Level.slab`). A footing plan carries no footings under interior partitions, so
the trace hugs the foundation band and cuts off a wing. An envelope is a
BARRIER, so one that excludes a room does not leave it leaking, it walls it out
of the building. The build gate checked containment and refused it.

### Materials: what is derivable and what is not

| Material                                          | Source                                   | Status                                                                            |
| ------------------------------------------------- | ---------------------------------------- | --------------------------------------------------------------------------------- |
| Floor finishes                                    | A501 room finish schedule + room regions | **Derived.** WOOD LAMINATE, TILE, SEALED CONCRETE, applied per room               |
| Glazing                                           | Opening placements                       | **Derived.** Glass in every window and in doors whose A501 type says GLASS / LITE |
| Standing-seam roof, composite decking, cable rail | Sheet notes                              | **Derived** as single materials                                                   |
| **Stone veneer vs fibre-cement siding**           | —                                        | **NOT derivable.** Left unmodelled                                                |

The elevations name the materials in leader notes — _"MANUFACTURED ADHERED STONE VENEER SIDING"_,
_"FIBER CEMENT HORIZONTAL SIDING - GRAY"_ — but never tag which wall gets which. `A-WALL-PATT` holds
HATCH entities whose pattern names are Revit's generic ids (`FP_1`, `FP_2`), not material names, and
their boundary points do not parse. Placing stone would therefore be guesswork, and the A902 renders
make the stone masses prominent enough that guessing wrong would be obvious.

### The origin trap: block definitions are not model geometry

Two floor slabs appeared floating ~550 ft from the building. `readDxf` reads the whole file including
the **BLOCKS section**, where door and window SYMBOL blocks are authored around the ORIGIN; only
their INSERT knows where they belong. Rasterised as floor, they became islands in the distance.

**Skipping all block-definition geometry is the wrong fix** — it also removed every guardrail
(75 → 0), because Revit exports in-place elements as blocks authored at WORLD coordinates. "Is it in
a block" does not separate real geometry from symbols. Clipping to the wall extent does, because
walls are all genuine model geometry.

### One bug worth remembering

Pairing originally used a greedy "each face pairs at most once, take the nearest partner" rule. That
silently dropped **the entire left half of the building**: a long exterior face was consumed by
whichever parallel line happened to be nearest — often a furring line or a neighbouring wall's face
— and could then never pair with its real partner. Emitting every valid pair and deduping afterwards
fixed it. The lesson: a rule that makes output tidier is not the same as a rule that makes it right.

---

# Appendix: the retired PDF pipeline

What worked, what didn't, and the numbers needed to redo it. Written during the Phase 1 spike
(2026-09-05) so a re-extraction doesn't start from zero.

Source: `~/Downloads/37542 combined plans-Reviewed-Approved (1).pdf` — 37 pages, Sandy City permit
`RES08252025-037452`, approved 12-29-2025. Not in this repo (README > Privacy).

## Ceiling heights: register the RCP, not the elevations

Sheets A401/A402 are reflected ceiling plans. Being plan views of the same
building, they need no projection maths — once the view is registered, a callout
at (x, y) is the ceiling height at that point.

**Registration is one number.** Revit lays the RCP out on the sheet offset from
the model origin, but it offsets **X only**: `a102` and `a402` wall extents share
their Y bound to 13 decimal places (`320.0068545282499`). Vote on the X delta
over wall segments agreeing in length, bearing and Y:

| Pair        | dx (ft)     | Matches | Spread   |
| ----------- | ----------- | ------- | -------- |
| a101 → a401 | 603.482     | 42      | 0.107 ft |
| a102 → a402 | **611.109** | 44      | 0.161 ft |

Every callout then lands inside a room, the worst 8.9 ft from its room tag:

- **A402 (L2): six `11'-0"` callouts, one `9'-0"`** (storage). So the main level's
  flat ceiling is **11 ft — the model had been standing every L2 wall at 9 ft.**
- **A401 (L1): none.** Not a gap. The sheet note reads "...WHERE CEILING HEIGHT IS
  NOTED", so untagged rooms take the level default.

Both sheets carry the note **"VAULTED CEILING TO MATCH ROOF SLOPE ABOVE - SEE
SECTIONS"**, but it sits in the general-notes block with no leader, so it says
vaulted spaces exist without saying which.

## Why the elevations do NOT register (the collinearity trap)

A201/A202 look like the better source for roof heights, and two facts make them
tempting:

1. **`A-FLOR-LEVL` label Y positions are true elevations** — the datum lines read
   `-11`, `0`, `23.738`, exactly the model's own datum. No Y calibration needed,
   on elevations _and_ sections.
2. **`A-GLAZ-IDEN` / `A-DOOR-IDEN` carry mark tags on the opening centre.** Mark J
   tags at y=8.18 and spans 3→13 (centre 8.0); `D217A` tags at 4.17 and spans
   0→8 (centre 4.0).

Fitting bearing + offset through those anchors gives **0.027 ft RMS**. It is
worthless. **An elevation shows one face, so its windows are collinear in plan** —
the perpendicular spread of a202 view 1's three anchors is **0.00 ft**. Any
bearing fits. Checking anchor _spacing_ against plan spacing confirms the fit is
loose anyway: differences of 0.25–0.92 ft where they should be zero.

**Test any registration for degeneracy before believing its residual.**

### The way round it: do not fit the bearing at all

Solved 2026-09-07. The trap only bites a _fit_. An elevation looks square-on at
a wall, so its bearing IS that wall's bearing, which the plan already gives —
which leaves exactly one unknown, the position along the view, and a single door
tag fixes that. Nothing is fitted, so nothing can be degenerate.

For A202's rear elevation, anchored on the `D202` tag at view x 23.8, two
independent checks hold:

- `D110`, a door on the **other level**, projects to view x 36.4 against its own
  tag at 36.9, and to 0.1 ft of the rear wall's own plane;
- the **tower**, whose height comes from A201's stated `T.O. ROOF` and not from
  this method at all, matches the drawn silhouette to **0.02 ft**. That is the
  control, and it is what makes the rest of the measurement usable.

⚠️ **The control has to be a GATE, not a report.** It was printed but not
enforced, and when a later change to wall detection replaced the anchor's host
wall with one drawn the other way round, the view silently mirrored, "measured"
the tower 7.14 ft out, and the corrections were applied anyway. Two fixes: the
view's bearing is now **stated** in the config rather than inherited from a
wall's start-to-end direction — which is an artefact of extraction order and
must never be load-bearing — and nothing at all is applied from a view whose
control is off by more than 0.35 ft.

Registered the same way, **A201's front elevation fails that control** — the
tower comes out up to 11 ft wrong, so its anchor tag or its handedness is not
what it appears to be, and it is not used. One good view is worth more than four
uncertain ones.

A silhouette maximum is an **upper bound on everything at that view x**,
whatever its depth. So it can prove a plane too high outright, and it can _fix_ a
plane's height only where that plane is the model's topmost over a wide enough
band to be sure the bound belongs to it. `tools/lib/elevation.ts` implements
this, and the build log prints one line per plane. On A202:

| Plane | Over                 | Topmost for | Model − drawn | Action                       |
| ----- | -------------------- | ----------- | ------------- | ---------------------------- |
| RP-6  | tower                | 14 ft       | −0.02         | control — agrees             |
| RP-4  | living room, kitchen | 19 ft       | −0.14         | agrees                       |
| RP-3  | kitchen, bedroom #2  | 16 ft       | **+3.55**     | eave lowered 3.55 ft         |
| RP-5  | primary bedroom      | 4 ft        | −3.34         | band too narrow to attribute |
| RP-2  | entry, laundry       | 3 ft        | −10.67        | band too narrow to attribute |

RP-3 is the finding: the drawn silhouette over its band is flat at 16.58 ft
while the plane stood at 20.13, which a bound makes impossible rather than
merely unlikely. Tommy reported the roof over the kitchen and bedroom as looking
too high before any of this was measured.

**The inference it replaces was wrong in principle.** Each plane's eave used to
come from the ceiling beneath it plus the rafter depth, which only holds where
the ceiling follows the roof. Over a _stated flat_ ceiling the roof may sit
anywhere above it, so those planes are inferred low; a plane with nothing stated
beneath it was assumed vaulted at one fitted height, so it can be inferred high.
The garage happened to corroborate (9.99 against A201's drawn 9.98) because a
garage roof really does sit just above its ceiling.

What the elevations do give, reliably:

- Roof spans **8.00 → 23.74 ft** above the L2 datum.
- The a201 profile gradient over viewX 94→110 is 1.33 ft / 16 ft = **1:12.03**,
  independently matching A103's six `1" / 1'-0"` slope arrows.
- A301 shows roof planes as horizontal cuts at 12.4, 13.5, 15.8, 16.6, 17.3,
  18.1, 18.7, 20.5 and 23.0 ft — a **stepped low-slope** roof, not gables.

## Stepping the roof from the openings

With plan↔elevation registration unsolved, the roof steps only where the drawing
_forces_ it. Window mark **J** is 2'-6" × 10'-0" on a 3'-0" sill — head at
**13'-0"**, two feet above A402's 11'-0" ceiling. The DWG block name
(`Fixed - 30_ x 120_`) and the hand-transcribed A501 row agree exactly, so the
window is right and a uniform ceiling is wrong. That is proof of a vault needing
no interpretation.

So: a wall is raised to `sill + height + header` where an opening exceeds the flat
ceiling, and the roof over the room that wall encloses steps up to match. The room
comes from probing 2 ft off the wall's midpoint along each normal and asking which
flood-filled region that lands in.

Result: **89 roof rects at +11.99 ft, 37 at +14.99 ft.** The elevations say the
real vault reaches ~19–20 ft there, so **this is a lower bound, deliberately**.

⚠️ Roof rects are 0.5–0.8 ft × 40.8 ft strips from the greedy mesher, so a
rect-centre proximity test is meaningless — a strip's centre can be 20 ft from a
wall it sits on. Test against the room footprint, not the strip.

## The five stairs, and which sheet says which is outside

Five stair ids come out of `S-STRS`, and the model's flights match the drawn
line work to within a couple of feet in every case. Naming them took an extra
step, because A101 and A102 draw an interior stair and a site stair identically
— both are treads with an `UP` or `DN` tag.

**A002, the site plan, is the discriminator.** It carries site work only, so a
stair drawn on it is outside. Clustering `S-STRS` segments per sheet (4 ft
reach, which links a flight but not two stairs — `tools/scratch/staircluster.ts`)
gives:

| Id | Flights | Runs | Where | On A002? |
|---|---|---|---|---|
| S1 | 2 | −11 → −0.7 | STAIR 101 / 216, switchback | **no — interior** |
| S2 | 2 | −11 → −0.6 | east end, switchback in a 7×13 ft well | yes |
| S3 | 2 | −11 → −0.5 | ADU, down from the garage with a quarter turn | yes |
| S4 | 1 | −16.6 → −11.6 | north deck, down to grade | yes |
| S5 | 1 | −5.6 → −0.6 | far east, half a storey | yes |

So **S1 is the only interior stair**; the other four are site stairs. S3 and S5
also carry a `DN` tag on `G-ANNO-TEXT`, the civil/grading layer, which is what
A102's note means by "CONCRETE STAIRS — SEE CIVIL AND STRUCTURAL DRAWINGS".

⚠️ **No exterior stair arrives at an exterior door.** The nearest opening to any
of their tops is 6–17 ft away and interior. They land on terraces and grade, not
thresholds — so do not try to pair a stair with a door to identify it. The three
exterior doors on L2 are the garage door, the entry `D201`, and the bi-fold
`D202`; `D201`'s wall faces roughly south, with the driveway approaching from
the south-east.

## Footings, and the datum A301 gives for free

A301's SECTION carries level tags, and the difference between two tags is free
of the constant offset a tag's text sits at above its own line. Two checks say
the datum is read right:

| Pair | Reads | Should be |
|---|---|---|
| `SECOND LEVEL` − `FIRST LEVEL` | 11.00 ft | 11 ft, the model's storey |
| `T.O. ROOF` − `SECOND LEVEL` | 23.74 ft | A201's 23'-8 7/8" |
| `FIRST LEVEL` − `T.O. FOOTING` | **2.29 ft** | — |

So the top of footing is 2.29 ft below the first floor, stated. The pad itself
is measured off the same section's `S-FNDN` line work: seven horizontal runs at
the footing level have a median length of **2.51 ft**, and the pair bounding
the deeper pads sit **0.83 ft** apart — a 2'-6" x 10" footing. Sizes are
formally "PER STRUCTURAL" and those sheets are not in the set, so the section
is the best evidence there is.

⚠️ **The ground pad is set at the BOTTOM of footing**, not at a reveal above it.
A002 defers grading to civil and carries no spot elevations, so any reveal
would be invented; and a pad at the *top* of footing puts the pad and every
footing's upper face in one plane, which is the coplanar-face flicker the wall
corners already taught.

⚠️ **Walls are built from their own floor upward.** A pad on its own therefore
left 1.8 ft of daylight between the underside of the slab and the top of the
footing, and the house stood on stilts. `footings()` emits a stem as well as a
pad. If anything else is ever hung below a floor, expect the same gap.

⚠️ **The stem stops at the slab's UNDERSIDE, not at the floor.** Run up to the
floor, its top face landed in the basement slab's own plane — and it runs under
every perimeter wall, which is exactly where the slab reaches, so the two
fought for the depth buffer across the whole edge of the floor and it flickered
as the camera moved. `SLAB_THICKNESS_FT` is shared between `buildFeatures` and
`buildFloors` for this reason: two constants that must agree are one constant
waiting to disagree.

⚠️ **One region, one finish.** Several rooms can share a region — the fill
leaks, or a space is open-plan — and de-duplicating per FINISH only stops an
open-plan space being drawn once per room. It does nothing when the rooms
sharing a region disagree, and then the same 473 SF was drawn twice, as wood
for LIVING ROOM 109 and as tile for BATH 114, both at `elevation + 0.02`. Two
identical up-facing surfaces at one depth: the living-room floor flickered
underfoot in walk mode, where the camera is close enough that depth precision
is not the explanation.

The tie is broken by the nearest room LABEL. A label sits inside its own room,
so for a leaked region the label of the room that dominates it by area lands
nearest the blob's centre of area — living room 4.9 ft against the bath's 10.6;
on the other leak, garage 2.2 ft against a bath's 8.6. Both match what you would
pick by eye, from the model rather than from a hand-written exception.

**A consequence worth knowing: nothing renders as TILE any more, and that is
right.** All five tile rooms either have no region at all (their fill failed —
106, 117, 213) or share a leaked one with a much larger room (114 with the
living room, 208 with the garage). No bath has a traced floor of its own, so
every tile plate that used to draw was another room's floor painted tile. Those
rooms now show the structural slab, which is the honest answer for a room whose
fill never succeeded.

Coincident faces pointing OPPOSITE ways are fine — backface culling draws only
one of them from any viewpoint, which is what makes a slab bearing on a stem
legal. Two faces pointing the SAME way never are. The deck and the slab are
both up-facing at y = 0 and that is safe only because they do not overlap
(measured: 0.0 SF on both levels). `buildFeatures.test.ts` now asserts no pair
of horizontal surface groups shares a plane where their footprints overlap,
which is the check that would have caught this.

## Paving arrives split by its own score joints

The driveway is a flood fill bounded by every line A002 draws — joints
included — so each score joint came through as an unfilled seam and the paving
rendered as pieces with the embankment showing between them. A score joint is a
groove in one slab, not a gap between two.

`closeSeams` in `buildFeatures.ts` bridges them with a morphological close, and
the radius is measured rather than picked: at 0.25 ft it adds 2.6 SF and leaves
the seams, at 0.5 ft it adds 18.6 SF which *is* the seams, at 0.75 ft only 5 SF
more, and at 1 ft it jumps to 51 SF — the outline starting to grow. The elbow
is at 0.5 ft.

### Two surfaces at one level, traced separately

Closing seams was not enough. The driveway and the terrace decking in front of
the house sit at the SAME level and come off different layers, neither knowing
about the other, so wherever their rasterised edges failed to meet there was a
bite of embankment showing between two hard surfaces — **26 of them, 37.9 SF in
all, the largest 15.4 SF**. The driveway alone has zero enclosed holes, which is
why looking at it on its own found nothing.

`enclosedHoles` finds the holes in the UNION of the two and gives them to the
paving. Enclosed is the safety argument: a hole ringed by hard surface cannot be
somewhere paving should not go, so it can never push the outline into mid air
the way growing it would.

### Surfaces laid over their own stairs

Decks come from `A-FLOR`, floor slabs from the room fills, and stairs from
`S-STRS` — no trace knows about any other. So the rear deck was laid straight
over the north stair and the upper floor straight across the main stairwell,
treads emerging from underneath a surface you could apparently walk across.

`withoutStairs(rects, model, elevationFt)` cuts the opening in any horizontal
surface. Two things about it are load-bearing:

**It is gated on treads BELOW the surface, and that is the whole subtlety.**
Four stairs touch the lower level and three of them go UP from it, so cutting
every footprint regardless removed 153 SF — a quarter of that deck — because
their landings and bottom steps ARE deck. With the gate it is 38 SF, and only
the two stairs that genuinely descend open anything.

**It selects by elevation, not by `run.level`.** The main stair is recorded on
L1 because it climbs from there, but the floor needing a hole is L2's — so a
same-level filter, which is what the first deck-only version used, would never
have found it. Only "does a tread pass beneath this surface" matters.

Landings are cut as well as treads, from the same `landingQuads` the landing
geometry is built from. The main stair turns on a landing, and cutting only
treads left a tongue of floor across the middle of the opening, right where you
step off one flight onto the next.

Openings come out: L2 slab 49.8 SF (the main stairwell), L1 deck 38 SF (the
north stair), L2 deck 25 SF (the east site stair), L1 slab nothing. The room
finish plates are cut to match the slab — miss that and the finish covers the
hole the slab just opened.

⚠️ **S4 still runs below the ground pad.** It descends to −16.63 against a pad
at −14.12, so 2.5 ft of it is buried. The real grade falls away at the rear and
A002 defers grading to civil, so there is no terrain to cut it into — recorded,
not fixed.

Done in the renderer rather than the extraction because **the model must not be
regenerated**: `tools/10-dxf-model.ts` refuses to overwrite `house.model.json`
without `--force` precisely because it is hand-corrected, and a rebuild would
also risk renumbering walls, which are the keys saved schemes are stored
against.

## Furniture: assembled shapes, procedurally

`src/furniture/shapes.ts` holds ~30 recipe builders mapped onto the catalogue's
72 kinds — a sofa is a plinth, cushions, a back and two arms; a bed is a frame,
mattress, headboard and pillows. Procedural for the same reasons the wall
finishes are, plus one specific to furniture: **every part is a FRACTION of the
piece's own footprint**, so one recipe fits a king bed and a twin, and any
piece can still be resized. A downloaded model has its proportions baked in and
would have to be fought on every resize.

⚠️ **Nothing may leave the unit box** — x and z in [-0.5, 0.5], y in [0, 1].
The whole point of furniture here is "does a king bed fit, with room to walk
round it", and that answer is worthless if a piece is not the size the
catalogue declares. `shapes.test.ts` asserts it per part AND on the built
geometry's bounds, for every kind. It earned its keep immediately: the first
run found **17 overhangs** in these recipes — fridge doors, handles, sauna
slats, a treadmill console through its own ceiling.

⚠️ **A `Part` cannot rotate.** Every primitive is axis-aligned — a box, a
cylinder about one axis, or an ellipsoid — which is what keeps the footprint
check a simple min/max. The consequence is that no part can be a diagonal or a
smooth deep curve, and the two places that bit:

- **The hammock.** A rope-hung hammock's 1.6 ft sag across nine boxes read
  unmistakably as a flight of stairs. The fix was not more segments, it was
  realising a FREESTANDING indoor hammock is a spreader-bar hammock, which
  really does lie nearly flat — 3 in of dip over nine feet, which a handful of
  boxes can express. Each segment spans the curve over its own x-interval
  rather than sitting at one height, so neighbours never gap.
- **The bean bag.** Five stacked cylinders read as a tiered cake, because a
  narrower disc above a wider one leaves its rim exposed as a ledge however
  deeply they overlap and however the tones are tuned. `round: "blob"` (a
  scaled sphere) exists for this: overlapping ellipsoids have curved
  silhouettes and no rims, so they merge into one mass.

⚠️ **A fraction is a different real size on each axis.** Obvious in hindsight,
wrong twice. On a hammock at 8.8 × 3.8 ft, `size: [0.06, _, 0.06]` is a post 6
in by 3 in. Anything that should be square, or should be a real thickness —
a back rest, a tube, a seat depth — has to be written in FEET and divided by
the axis it lies on. `sectional` and `hammock` both take the footprint for
exactly this reason; every other recipe ignores it.

⚠️ **A sectional's catalogue size is a bounding box, not a solid.** Drawn as a
filled rectangle it claimed the corner it does not occupy — which is where a
coffee table or a walking route goes — so a sectional made a room read a third
more furnished than it is. The footprint invariant cannot catch this: an L and
a rectangle have the same bounding box. `shapes.test.ts` probes the four
quadrants and the plan coverage separately.

⚠️ **One mesh and one material per piece, still.** The shading that separates a
cushion from a leg is baked into VERTEX COLOURS, not carried by extra
materials — a material per part would have cost more draw calls for thirty
pieces of furniture than the entire rest of the house. The material's `color`
must stay white, because three MULTIPLIES it by the vertex colour.

Convention: **the back of a piece is at -z.** A headboard, a sofa back and a
cistern all sit there, so a piece dropped at rotation 0 has its back to plan
north. Asserted, because it is what "rotation 0" means.

## Rendering pitfalls that cost real time

Recorded because none of them announced itself, and all three looked like
"the geometry was never built".

1. **drei's `<Sky>` paints over anything drawn before it.** It is a `BackSide`
   box at scale 1000 whose material sets `depthWrite: false`. Any other sky —
   an equirectangular `scene.background`, a cube render target, or a dome with
   `renderOrder: -1` — draws first, neither writes depth, and the Sky wins.
   Three separate backdrop implementations failed identically for this one
   reason. There must be exactly one thing drawing the sky.
2. **three only skyboxes a CUBE texture.** `scene.background` with an
   equirectangular texture falls through to a flat screen-space quad: the whole
   360° squashed across the viewport, silently. `SphereGeometry`'s own UVs are
   already equirectangular (u = 0.5 is +X), so a dome needs no conversion and
   its orientation is testable in node.
3. **`mergeGeometries` returns null when some inputs are indexed and some are
   not.** A console error, no throw. `BoxGeometry` is indexed and
   `ExtrudeGeometry` is not. See the `merge` wrapper in `buildFeatures.ts`.
4. **A far plane short of the sky dome shows the canvas clear colour through
   it.** Zoomed all the way out, 73 ft of the dome's far side fell outside the
   frustum and arrived as a clean WHITE DISC in the middle of the view, sky
   painted correctly all around it — which reads as a hole in the texture, not
   as a near/far problem. The invariant is `FAR > MAX_ORBIT + BACKDROP_RADIUS`;
   it was 12 against 13. The three numbers now live together in
   `src/scene/framing.ts` and are asserted in `framing.test.ts`, because the
   comment that used to sit beside the dome radius claimed it was "comfortably
   inside the camera's far plane" and a sentence cannot check itself.

**Look at the render.** `tools/screenshot.sh` drives headless Chromium with
software GL, and `?debug` publishes `window.__dd` — scene, camera aim, mesh
inventory, and a raycast `pick(x, y)`. Picking matters: a black diagonal that
looked exactly like a torn wall above the entry door turned out to be the
garage-door wall seen edge-on, ten feet in front of the lens. Reading geometry
off a screenshot is guesswork; asking the scene is not.

## Dead end: text extraction

`pdftotext` recovers **almost no dimension strings** from the plan sheets. The CAD text is flattened
to vector outlines, so there is nothing to scrape. On A101 it returned 8 dimension strings for a
sheet carrying hundreds.

Don't build on it. The glyphs _are_ present in the SVG as reusable `<defs>` shapes referenced by
`<use>`, so text is theoretically recoverable by mapping glyph ids to characters — but that is a
much larger job than measuring the geometry directly, and the geometry is what we actually need.

## What works: `pdftocairo -svg`

```bash
pdftocairo -svg -f 10 -l 10 "<pdf>" a102.svg
```

The sheets are effectively pure vector. A102 yields:

|                             |                                                       |
| --------------------------- | ----------------------------------------------------- |
| `<path>` elements           | 34,703                                                |
| straight segments recovered | 31,566                                                |
| raster images               | 2                                                     |
| distinct transforms         | **2** (33,440 share `matrix(0, 0.12, 0.12, 0, 0, 0)`) |

One coordinate space, no curves to approximate, no rasters to trace. About as good as this gets.

Everything before `</defs>` is glyph outlines — drop it wholesale before parsing.

## The scale: 18 SVG units per foot

**Exact, not fitted.** `pdftocairo` writes PDF points as SVG user units (72 per inch). The plan
sheets are **ARCH D, 36" × 24"** — the SVG viewBox is 2592 × 1728, which is exactly 36 × 24 at 72
units/inch. The floor plans are drawn at **1/4" = 1'-0"**. So:

```
72 units/inch ÷ 4 (inches per foot at 1/4" scale) = 18 units per foot
```

### A trap worth recording

`pdfinfo` reports `Page size: 790.866 x 612.283 pts` — that is **page 1**, the permit report cover,
not the plan sheets. Trusting it produced a wrong sheet size (ANSI C 22×17), a wrong scale
(29.5 px/ft), and an hour of contradictory evidence. Always check the size of the page you actually
care about.

### Three independent confirmations

| Check                         | Expected                 | Measured                               | Error       |
| ----------------------------- | ------------------------ | -------------------------------------- | ----------- |
| 2-car garage (room 217) area  | 490 SF stated on A102    | 22.6 × 21.1 ft = **477 SF**            | 2.7%        |
| A103 "roof frontage to slope" | `57'-2 1/2"` = 57.208 ft | segments at **57.43** and **56.74 ft** | brackets it |
| Wall thickness quantum        | whole inches             | comb at exactly 1.5 units = **1.00"**  | exact       |

The garage residual is expected: the measurement is wall centerline to centerline, the stated area
is interior.

## The building is two rotated rectilinear blocks

Not arbitrary angles — this is the single most useful structural finding.

| Frame  | Rotation (page space)    | Aligned length |
| ------ | ------------------------ | -------------- |
| `main` | **20.298°**              | 82,263         |
| `wing` | **10.001°**              | 47,469         |
|        | **10.297° between them** |                |

Both blocks are internally rectilinear. Un-rotating each into its own local frame makes wall
extraction, hand-correction, and 2D collision all tractable. The model schema carries a `frame` on
every wall for exactly this reason.

Note the garage sits in `wing` (10°/100°), not `main` — a filter tuned only to `main` finds nothing
there.

## Identifying walls: pairing, not stroke width

**Stroke width does not separate walls from non-walls.** It separates flattened _glyphs_ from real
linework — `w=2` has a median length of 0.97 units across 28,600 segments — but among linework the
weights are mixed. The garage's own walls appear at `w=4`, `w=6`, and `w=13`.

What actually defines a wall on a floor plan is **two parallel faces with nothing drawn between
them.** Three rules, applied in order:

1. **Drop page-aligned linework** (within 1.5° of 0°/90°). The building is rotated on the sheet, so
   nothing of it is page-aligned — this cleanly removes the sheet border, title block, schedule
   rules, and note boxes, including the 2,518-unit border segment.
2. **Consolidate.** The sheet redraws identical lines several times, and one wall face arrives as
   many short collinear pieces. Merge by offset (within 0.5") and touching extent first, or the
   "nothing between" test cannot be evaluated.
3. **Pair, then reject any pair with a third line between them** covering more than half their
   shared run. This is what kills hatch fill, tile, stair treads, and cabinet runs — all of which
   are parallel lines at wall-like spacings, but arrive in stacks.

Effect on A102: **6,857 candidate pairs → 180.**

### Resulting thickness distribution

| Thickness | A101 (lower) | A102 (main) | Reading                          |
| --------- | ------------ | ----------- | -------------------------------- |
| 4.0"      | 96           | 61          | interior 2x4 — the dominant wall |
| 4.5"      | 23           | 10          | 2x4 + gyp both faces             |
| 6.0"      | 12           | 34          | exterior 2x6                     |
| 6.5"      | 12           | 15          | 2x6 + gyp + sheathing            |
| 8.0"–9.5" | ~40          | ~24         | foundation / furred walls        |

Architecturally coherent, which is the point: A101 is the walk-out level and carries far more thick
wall, because it is partly below grade on concrete. A102 is framed. Wall counts land at **101 (L1)**
and **74 (L2)** walls ≥ 4 ft, plausible for 20 rooms per level.

## Constants (in `tools/lib/walls.ts`)

| Constant              | Value       | Why                                         |
| --------------------- | ----------- | ------------------------------------------- |
| `UNITS_PER_FOOT`      | 18          | derived above                               |
| `MIN_SEGMENT_UNITS`   | 12 (8")     | below this is glyph strokes and hatch ticks |
| `MIN_THICKNESS_UNITS` | 5.25 (3.5") | a bare 2x4 is the thinnest real wall        |
| `MAX_THICKNESS_UNITS` | 15 (10")    | above this is cabinetry or dimension lines  |
| `MIN_OVERLAP_UNITS`   | 36 (2 ft)   | shorter co-runs are jamb details            |
| `SAME_LINE_UNITS`     | 0.75 (0.5") | closer than this is one line drawn twice    |

## Heights, read off A301 (page 14)

Nothing in a floor plan carries these. The building sections do, as level datums:

| Marker           | Elevation      | Note                  |
| ---------------- | -------------- | --------------------- |
| T.O. ROOF        | `23' - 8 7/8"` |                       |
| **SECOND LEVEL** | **`0' - 0"`**  | the architect's datum |
| FIRST LEVEL      | `-11' - 0"`    |                       |
| T.O. FOOTING     | `-12' - 4"`    |                       |

**Floor-to-floor is exactly 11'-0".** The model keeps this datum — second level at 0, first level
negative — so every value is checkable against A301 without arithmetic. The renderer applies one
global offset to lift the model above y=0.

### Ceiling height varies by room — do not use one plate height per level

This caught out the original plan, which assumed a single plate height per level.

| Source                 | Room                                      | Ceiling    |
| ---------------------- | ----------------------------------------- | ---------- |
| A301 section dimension | Primary Bedroom 212                       | `8' - 11"` |
| A402 ceiling tag       | Kitchen 203 / Pantry 220 / Bedroom #2 206 | `11' - 0"` |

Both are on the second level. The house has several shed roofs at different heights, so a room's
ceiling depends on which roof volume it sits under — the Living Room 202 is visibly taller than the
Primary Bedroom in Section 1 and carries clerestory glazing above the main windows.

The schema therefore carries `ceilingHeight` per **room**, with `defaultCeilingHeight` per level as
a fallback. Ceiling tags are on A401 (first level, page 18) and A402 (second level, page 19); the
sections cross-check them.

## Deriving the building envelope: four approaches, none sufficient

Recorded in full because each failed for a _different_ reason, and the pattern is the point.

| #   | Approach                                                                     | Result                                        | Why it failed                                                                                                                                    |
| --- | ---------------------------------------------------------------------------- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | Snap/extend/close the detected walls                                         | 83 -> 89 dangling ends (L1)                   | The dangling endpoints are **missing walls, not misaligned corners**. There is nothing on the far side to snap to.                               |
| 2   | Rasterise floor-plan linework, close, flood-fill                             | converged ~1,330 SF vs ~1,735 expected        | The garage door `D217A` is **18'-0" wide** — an 18 ft hole in the perimeter. No closing radius bridges it without rounding every corner by 9 ft. |
| 3   | Same, but bridge gaps _along_ wall lines (up to 20 ft) + open to shave spurs | garage still missing; boundary cut diagonally | Any single remaining perimeter gap lets the fill escape; the trace then follows an interior ridge line instead of the eaves.                     |
| 4   | Concave hull of roof-plan linework                                           | 4,355-5,029 SF vs ~1,735 expected             | The roof sheet also carries decks, contours and property lines. A hull cannot tell them from the roof, because a hull only knows "outermost".    |

**One real bug was found and fixed along the way.** `isPageAligned` tested `bearingDelta(bearing, 0) < 1.5`, which is true only for _horizontal_ lines — `bearingDelta(90, 0)` returns 90, not 0. Every **vertical** sheet-border and title-block rule passed the filter. On A103 that admitted three 93.9 ft verticals at x = 3.0, 130.9 and 142.9 ft, which dominated the raster grid. Fixed in both `walls.ts` and `footprint.ts`; the filter now tests both axes.

**Conclusion: the envelope must be authored by hand.** This is not a tuning problem. The drawing's exterior boundary is genuinely broken — by large openings, by walls the pairing never saw, and by site linework that is indistinguishable from building linework without human judgement. The approved plan anticipated exactly this fallback, and the JSON schema is the boundary that makes it cost time rather than architecture.

The hand-trace is bounded: one closed polygon per level, roughly 20 vertices, read against A101/A102 with the extracted segment coordinates as snap targets. `tools/lib/outline.ts` (`polygonArea`, hull helpers) and `tools/lib/footprint.ts` (`planSegments`) stay because that trace will use them.

## Open bug: `risesToRoof` is a no-op on every L1 wall, and it makes site walls 9 ft tall

Found 2026-09-09 from a report that the **west (ADU) exterior stairwell** renders with a floating
railing and a wrong wall. Both symptoms are one cause, and the cause is two tests disagreeing about
the same roof.

**All six roof planes carry `level: "L2"`.** `roofUndersideAt` (`src/geometry/roofHeight.ts:56`)
skips any plane whose `level` is not the wall's own, so for an L1 wall it can never return anything:

```
roofUndersideAt on L1 walls: 0/666 samples found a roof
roofUndersideAt on L2 walls: 500/576 samples found a roof
```

**46 of 74 L1 walls carry `risesToRoof: true`.** Every one of them silently falls through to
`floorHeight`, which for a null-height wall is `Level.defaultCeilingHeight` — 9 ft on L1. Nothing
errors; the flag is set, the renderer reads it, and the lookup it drives cannot succeed.

Meanwhile `isRetaining` (`tools/10-dxf-model.ts:553`) tests the same points against
`roofPlanes[].rects` **without filtering by level**, so it reports those walls as under the roof
and refuses them `RETAINING_WALL_FT`. The wall gets the worst of both readings: denied the 3 ft
site height because there is a roof above it, then denied the soffit because there is not.

At the west stair the result is site walls topping at **−2.0 ft** (L1's −11 plus 9) where the
drawing wants roughly −8. Four walls in the same run ARE classified correctly, at `height: 14` —
the deliberate `storeyFt + RETAINING_WALL_FT` merge for a run drawn on both sheets — which is what
makes the wrong ones so visible beside them.

**The railings are not actually floating.** Checked: every rail foot near that stair matches its
support to within 0.24 ft at 13 samples along its length, and rail #22's foot heights (−6.22 →
−3.35) are exactly ST-6's tread tops (−6.22 → −3.35). What happens is that a 9 ft wall topping at
−2.0 stands between the camera and a stair whose treads are at −6.2 to −3.3, so it occludes the
stair and the rail's lower half; only the part of the rail above −2.0 shows, and it reads as
hanging in mid-air. A wall 6 ft too tall, not a rail in the wrong place.

⚠️ **Do not "fix" this by making `roofUndersideAt` search other levels.** An L1 wall under the L2
roof would then take a soffit around 22 ft, which is worse than the 9 ft it gets now. The question
is whether these walls are inside the building at all, and "under a roof rect" is a poor proxy for
that where the roof overhangs site work. `Level.slab` is the better discriminator — with the caveat
recorded above that the slab systematically misses small rooms, so it cannot be trusted alone
either.

Either way, `risesToRoof: true` on an L1 wall is currently a lie and should be one of: not set,
made to work, or dropped from the schema.

### Correction, same day: none of that is the west stairwell's problem

Everything above about `risesToRoof` is true and worth fixing. **It is not the reported defect, and
neither were three other theories.** Recorded because the pattern is more useful than the
conclusion: every one of them survived a plausible-looking measurement and died to a better one.

| Theory | Killed by |
|---|---|
| The railings float | Rail #22's feet are −6.22 → −3.35; ST-6's tread tops are −6.22 → −3.35. Exact, at 13 samples along the run. |
| `risesToRoof` gives site walls the wrong height | Of the 46 L1 walls carrying it, the 4 site walls already have an explicit `height: 14`, and the other 42 sit within 0.5 ft of the L1 slab edge where 9 ft is right. It is dead code, not a wrong-height generator. |
| The wall stands flat at 14 ft | It rakes. `stairwellProfile` returns 13.52 → 7.30 on `W-L1-570x259-170` and 6.35 → 4.91 on `W-L1-582x266-080`. My "dead flat 14.00" came from calling `topProfile`, which is the *other* branch — a wall with `stairwell: true` never reaches it. |
| Wall and rail rake in opposite directions | They do not. Matched by position rather than by array index, both rise the same way: wall top 7.30 → 13.52, rail top 7.78 → 11.13. |

What is actually true, from `pick` once the meshes had names: along every ray at that stairwell the
order is **`rail-L1` → `painted-panel-fibre-cement` → `step-L1`**. A raked site retaining wall
stands between the camera and the stair, flush with the guard rail at the foot of the run and up to
2.4 ft above it at the head. That is what a retaining wall does at the top of a cut, so **the
geometry is defensible and no defect has been substantiated.** From the west you see a tall raked
concrete wall with a rail above it and no stair, which reads as a floating rail and is not one.

### ⚠️ Retracted the next day: the rail follows the STAIR

The section below is wrong and is kept because the reasoning is the instructive
part. Tommy, looking at the east stairwell rendered: *"the railings should
follow the stairs NOT the walls. If you can't fix them just remove them."*

What the elevation reading missed is that `stairwellProfile` **already adds
`STAIRWELL_GUARD_FT`** so the concrete cheek wall IS the barrier. The rail on
the concrete in A201/A202 and the wall's own top are the same 3 ft of guard
drawn once. Putting the model's separate 3 ft railing on top of that stacked
two barriers and left the rail hanging 3 ft above the flight — worse than the
state it replaced, and the third wrong answer in a row on this one feature.

Measuring all forty rails against whatever sits under them, rather than
reasoning from a sheet, then found the two defects that were actually there:

| | count | what |
|---|---|---|
| entirely inside a taller wall | **11 of 40** | a guard drawn twice: buried in the concrete and fighting its faces for the depth buffer. What showed was whichever fragments won the depth test, which is most of what "floating" looked like. Dropped. |
| impossible rake | **2** | `stairProfile` answers with the nearest TREAD, so a short stub at a SWITCHBACK samples both flights. Railing #3 is 0.8 ft long and its foot dropped 9.6 ft across it — a rake of 11.5 against a 7"/8" stair's 0.875. Flat instead. |
| partly inside a wall | 8 | between 1 and 5 samples of 11 — real rails at the top of a cheek wall. **Kept**, and a test says so, because dropping these would be louder than the bug. |

L1 railing geometry went 39,384 -> 22,716 vertices, L2 5,904 -> 3,564.

**Closed: a raking rail on a flat wall is dropped too.** Rails #22 and #23 run
along `W-L1-569x263-170-a`/`-b`, flat at 9 ft (`height: null`,
`stairwell: false`). Their tops go 7.78 -> 10.65, so each crossed the wall's top
edge partway along — buried at the low end, standing 1.65 ft clear at the high
end, with the concrete's arris cutting through the rail. That is unavoidable
geometry rather than a tuning problem: either the wall falls with the stair or
the rail should not be there. Tommy chose the rail.

`crossesWallTop` is the third and last of the railing rules, and it is
deliberately narrow: the rail must be substantially on ONE wall and pass from
clearly below its top to clearly above, two samples each side so a grazing
point does not count. Measured across all forty rails it catches **exactly
two** — the eight that merely start inside a cheek wall and run out into the
open keep their full length, and a test says so.

**Closed a third time, after Tommy reported one more.** Two further rules, both
from measuring rather than looking:

- **A rail hovering over its own treads.** `rakeProfile` straightens the
  tread-sampled profile into one line, which is right for a handrail — but where
  the rail spans a LANDING or runs past the end of its flight, `stairProfile`
  holds the end value across and the straightened line then sits ABOVE the
  treads in between. Railing #12 on the east stair is 10.9 ft long and cleared
  its treads by **1.16 ft the whole way**: fourteen inches of daylight under a
  guard rail. Not fixable by un-straightening, because the straightening is
  deliberate. Dropped. Every other rail sits within 0.69 ft of its treads, so
  the 1 ft threshold catches exactly this one.
- **A rail whose rake cannot be read.** Rejecting an impossible rake originally
  fell back to FLAT at the level's floor, which planted #3 and #16 — two short
  stubs at switchbacks — on the L1 slab with their own stair **10.3 and 8.1 ft
  overhead**: stray fence panels standing in the paving. An omission is honest;
  a rail at an arbitrary height is not. Dropped. A rail matched to no stair
  still flattens to the floor, which is right for a terrace guard.

Final tally: **16 of 40 railings dropped** by four rules — wholly inside a
taller wall (11), cuts through a flat wall's top edge (2), hovers over its
treads (1), rake unreadable (2). L1 railing geometry 39,384 -> 15,984 vertices.
What remains sits on its stair to within 0.69 ft at every sample.

**The lesson, since it took four rounds.** Every one of these was found by
dumping all forty rails against what sits under them and reading the table. Not
one was found by looking at a render or reasoning from a sheet — and three wrong
answers were *produced* that way, including one that made things worse. The
table took ten minutes.

### Superseded: the rail follows the WALL, not the stair

Tommy read it off A201/A202 and it is unambiguous there: the concrete cheek wall descends with the
stair, and the guard rail (`E-15`) sits **on top of** the concrete (`E-19`), both at the same angle.
His first reading — that the wall should fill up to the rail — he corrected himself: the wall's
descent was already right. It was the rail that was in the wrong place.

`stairwellProfile` puts a stairwell wall's top at `stair + STAIRWELL_GUARD_FT`, deliberately: the
concrete IS the barrier. `buildFeatures` was putting the rail's foot at the stair's own surface, so
the rail sat **exactly 3 ft low**, buried in the wall with only its top edge grazing the coping.
Measured on all four rails that stand on a raked wall, the offset was 3.00, 3.00, 3.30, 3.30 ft.
What showed was the last inch of a rail and nothing holding it up.

`railOnWall` in `buildFeatures.ts` now finds the wall carrying a rail — within half its thickness
plus 0.4 ft, for 60% of the run — and takes that wall's top as the rail's foot, via `wallTopAt`
exported from `buildWalls.ts`. Gated on `wall.stairwell`, so only a wall whose top actually rakes
counts: reading a flat wall's top there would lift every terrace rail onto its parapet by a whole
storey. Four of forty rails change, all on the west stair, which is also every `stairwell` wall in
the model.

⚠️ **The two elevations also confirm the level datums** independently of the header parse:
`SECOND LEVEL 0'-0"`, `FIRST LEVEL -11'-0"`, `T.O. FOOTING -12'-4"`, and `34'-8 7/8"` /
`28'-8 7/8"` overall building height against a `35'-0"` maximum. The model already uses the first
three. The overall height is a fourth number nothing reads, and it bounds the roof question above.

**Three process notes, which are the real output here.**

1. Every mesh was `(unnamed)` until this investigation. `pick` reported a height and nothing else,
   so "what is this pixel" could only be answered by eye — and was answered wrongly four times.
   Naming them turned the same question into one call. Do that before diagnosing anything visual.
2. Three of the four dead theories came from running a diagnostic that *could not have found the
   thing it was pointed at* — sampling a rail's endpoints when the span was in question, computing
   a wall's top with the wrong branch, comparing two profiles by index instead of by position. A
   green diagnostic is worth nothing until you know it would have gone red.
3. The same shape nearly shipped in the FIX. Five tests of `railOnWall` all passed with the wiring
   torn out of `buildFeatures`, because they exercised the function directly and asserted nothing
   about the geometry that consumes it. Only mutation-testing the call site found it. Every one of
   these tests is now checked against a mutation that should break it.

## What this does not solve

- **Openings.** Door and window positions are _not_ derived from the linework. They come from the
  A501 schedules (42 doors, 24 window types, all with exact sizes) and are placed by hand against
  the plan. The schedule is authoritative and far more reliable than inferring gaps.
- **Which wall is which.** The detector emits centerlines, not room boundaries. Assigning walls to
  rooms is the hand-correction pass.
- **Roof planes.** A103 plus the elevations, by hand.

## Re-running

```bash
pnpm extract:svg        # pages 9, 10, 11 -> tools/out/*.svg
pnpm extract:segments   # -> *.segments.json, prints lineweight + bearing diagnostics
pnpm extract:walls      # -> *.walls.draft.json, prints frames + thickness histogram
```

All output is gitignored — it is the floor plan in another shape.
