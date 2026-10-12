/**
 * The contract between the plan set and the renderer.
 *
 * Every number here is in FEET and comes from a specific sheet of the permit
 * set. Nothing is guessed — a value that has not been read off a drawing is
 * `null`, and the geometry builders refuse to run until it is filled in.
 *
 * See agent-docs/adr-001-model-as-boundary.md for why this file exists.
 */
import { z } from "zod";

/** A point in a frame's local coordinates, in feet. */
export const Point = z.tuple([z.number(), z.number()]);

/**
 * Elevations use the architect's own datum, where the SECOND level floor is
 * 0'-0" and the first level is negative. Keeping their datum means every value
 * can be checked against sheet A301 without arithmetic. The renderer applies a
 * single global offset so the model sits above y=0 in the scene.
 *
 * From A301 (page 14):
 *   T.O. ROOF      23' - 8 7/8"
 *   SECOND LEVEL    0' - 0"
 *   FIRST LEVEL   -11' - 0"
 *   T.O. FOOTING  -12' - 4"
 */
export const Level = z.object({
  id: z.string(),
  name: z.string(),
  /** Floor elevation on the architect's datum, feet. */
  elevation: z.number(),
  /**
   * Fallback ceiling height for rooms on this level that don't state their own.
   * Ceiling height genuinely varies here — this house has several shed roofs at
   * different heights, so A402 tags 11'-0" over the kitchen while A301 dimensions
   * the primary bedroom at 8'-11". Prefer the per-room value.
   */
  defaultCeilingHeight: z.number().positive().nullable(),
  /** Conditioned area stated on the sheet. The area test asserts against this. */
  conditionedSF: z.number().positive(),
  /**
   * Floor slab as axis-aligned rectangles [x, y, width, height] in PLAN
   * coordinates (feet, X east, Y north) — not frame-local, because the floor
   * spans all three frames. Rectangles rather than an outline: see slab.ts for
   * why contour tracing was abandoned. Empty means no slab is drawn.
   */
  slab: z.array(z.tuple([z.number(), z.number(), z.number(), z.number()])).default([]),
  /** Deck / exterior floor, same rectangle form. Sits at the level's elevation. */
  deck: z.array(z.tuple([z.number(), z.number(), z.number(), z.number()])).default([]),
});

/**
 * One of the building's two rectilinear blocks. The building is not
 * axis-aligned to the page and the two blocks are 10.297 deg apart, so each is
 * authored in its own local frame. See agent-docs/extraction.md.
 */
export const Frame = z.object({
  id: z.string(),
  /** Where this frame's origin sits in world coordinates, feet. */
  origin: Point,
  /** Rotation of the frame's local X axis, degrees counter-clockwise. */
  rotationDeg: z.number(),
});

/**
 * A door or window type, keyed by the architect's schedule mark from A501
 * (page 20) — `D110`, `D217A`, window `B`. Sizes live here and nowhere else,
 * so each entry maps one-to-one onto a row of the schedule and a typo is
 * visible rather than buried inside a wall definition.
 */
export const Opening = z.object({
  kind: z.enum(["door", "window"]),
  width: z.number().positive(),
  height: z.number().positive(),
  /**
   * Height of the sill above the floor. Doors are 0. `null` where A501 says
   * `<varies>` and defers to the elevations — types A and W. Placement of those
   * is blocked until the sill is read off A201/A202.
   */
  sill: z.number().nonnegative().nullable(),
  /** Verbatim from the schedule's DOOR TYPE / WINDOW TYPE column. */
  type: z.string(),
  exterior: z.boolean().default(false),
  /**
   * Carries glass.
   *
   * Windows always do. A door only when its size identifies exactly ONE A501
   * row, that row is exterior, and the row or the block says glass — three
   * conditions because openings are keyed by SIZE, and `D-32x84` matches
   * thirteen schedule marks: one exterior full-lite door and twelve interior
   * ones. Trusting the schedule for an ambiguous size is what once put glass
   * across a dozen interior doorways.
   */
  glazed: z.boolean().default(false),
  /** A501 schedule row this size matches, where one does. Cross-check only. */
  a501Mark: z.string().nullable().default(null),
});

/** Placement of an opening within a wall, measured along the wall from `start`. */
export const OpeningRef = z.object({
  ref: z.string(),
  /** Distance from the wall's `start` to the opening's near edge, feet. */
  offset: z.number().nonnegative(),
  /**
   * Sill for THIS placement, overriding the type's.
   *
   * `Opening.sill` sits on the type, which is keyed by SIZE — so every 3'-0" x
   * 7'-0" door in the house shares one sill. That is true of almost all of
   * them, because a door sits on its floor, and it is why the conflation went
   * unnoticed. It is not true in general: a sill is a property of where an
   * opening is PUT, not of how big it is. Assuming otherwise is what silently
   * discarded the transoms' 13.99 ft sill when they resolved to a size already
   * in the pool at 5.33.
   *
   * Negative is legal here and only here. An opening that crosses a floor line
   * is placed on both stacked walls, and on the upper one its sill is genuinely
   * below that wall's own floor — D101A opens off a landing 4.2865 ft below L2
   * (A201 dimensions it), so it reads -4.2865 on the L2 wall over it and 6.7135
   * on the L1 wall beneath. `wallShape` already clamps a hole to its wall, so
   * each wall renders its own portion.
   *
   * Omitted everywhere the type's sill is right, which is 61 of 62 placements.
   */
  sill: z.number().optional(),
  /**
   * Glazing for THIS placement, overriding the type's — for the same reason as
   * `sill`. `D-36x84` is the east entrance (A501: full-lite, tempered) and an
   * interior fire-rated door too, so glass on the type glazes both.
   */
  glazed: z.boolean().optional(),
});

export const WallKind = z.enum([
  "exterior-2x6",
  "interior-2x4",
  "plumbing-2x6",
  "foundation",
  "garage",
]);

export const Wall = z.object({
  id: z.string(),
  level: z.string(),
  frame: z.string(),
  /** Centerline endpoints in the frame's local coordinates, feet. */
  start: Point,
  end: Point,
  /** Feet. 4" interior and 6" exterior dominate — see extraction.md. */
  thickness: z.number().positive(),
  kind: WallKind,
  /**
   * Added to close a corner rather than read off the drawing.
   *
   * Where the facade steps, two parallel walls need a short return between them
   * and pairing cannot find one — its faces are inches apart with almost no
   * overlap. These are legitimately short, so anything measuring wall length
   * for noise has to exclude them.
   */
  corner: z.boolean().default(false),
  /**
   * This wall retains a stairwell, so its top FOLLOWS the stair down.
   *
   * `height` is the full drop it retains, which is right at the head of the
   * stair and 11 ft too tall at the foot. On a walk-out lot the grade falls
   * with the stair, so the wall's top falls with it too, staying the sheet's
   * 36" minimum above whatever the ground is doing. Built flat it stands a
   * storey proud of the ADU end.
   */
  stairwell: z.boolean().default(false),
  /** Overrides the room/level ceiling height when this wall is taller. */
  height: z.number().positive().nullable().default(null),
  /**
   * Build this wall up to the roof soffit instead of stopping at the ceiling,
   * with a raked top that follows the slope.
   *
   * True for the envelope — exterior and foundation walls carry the roof — and
   * for every wall under the tower, since a tower over a stairwell is an open
   * shaft. Without it the tower roof floated a full storey above 11 ft walls.
   */
  risesToRoof: z.boolean().default(false),
  openings: z.array(OpeningRef).default([]),
});

/**
 * A room from the A501 finish schedule. The polygon drives both the area test
 * and the walkthrough's room-name HUD, and the list is the accessible
 * equivalent of the 3D walkthrough.
 */
export const Room = z.object({
  num: z.string(),
  name: z.string(),
  level: z.string(),
  frame: z.string(),
  /**
   * Empty means "not yet traced" — a real, explicit state during authoring, and
   * distinct from malformed. 1 or 2 points is always a mistake and is rejected.
   * The area test reports polygon coverage so an unauthored room stays visible
   * rather than quietly passing.
   */
  polygon: z
    .array(Point)
    .refine((p) => p.length === 0 || p.length >= 3, "polygon needs 0 points (unauthored) or 3+"),
  /**
   * Anchor point of the room's tag on the drawing, in PLAN coordinates. Names
   * the room you are standing in, and seeds the flood fill that finds its area.
   */
  labelAt: z.tuple([z.number(), z.number()]).nullable().default(null),
  /**
   * Index into `roomRegions`, or null where the fill failed or leaked.
   *
   * Several rooms may share one region. That is often CORRECT — Entry, Living
   * and Kitchen are one open-plan space — so regions are stored once and
   * referenced, rather than duplicated per room. Where rooms share a region the
   * walkthrough picks the nearest of their labels.
   */
  regionIndex: z.number().int().nonnegative().nullable().default(null),
  floorFinish: z.string(),
  /** From A401/A402 ceiling tags or an A301-A303 section dimension. */
  ceilingHeight: z.number().positive().nullable().default(null),
});

/**
 * Roof, as axis-aligned rectangles in PLAN coordinates plus the height of its
 * top surface above the level's floor.
 *
 * Pitch is NOT modelled, but the roof does STEP: this is an array, one entry per
 * height. A103 carries six "1" / 1'-0"" slope arrows, so the planes are 1:12 —
 * shallow enough (A301: "STANDING SEAM METAL ROOFING APPROVED FOR LOW-SLOPE ROOF
 * CONDITIONS") that a flat plane at the right height is a close approximation.
 *
 * Each plane's eave comes from what is UNDER it, not from a shared datum:
 *
 *   garage        9'-0" ceiling + rafter = 9.99 ft. A402 states no garage
 *                 ceiling, so 9'-0" is derived — and A201's drawn minimum over
 *                 the garage's own viewX window is 9.98, agreement to a
 *                 hundredth of a foot from an unrelated source.
 *   flat ceiling  the lowest ceiling A402 states beneath the plane, + rafter.
 *   vaulted       18.0 ft, so the peak lands on A201's drawn 20.33 ft. A402's
 *                 note is "VAULTED CEILING TO MATCH ROOF SLOPE ABOVE", so there
 *                 is no ceiling to read and the elevation is the only source.
 *   tower         A201's T.O. ROOF, 23'-8 7/8".
 *
 * A single shared datum made the garage exactly as tall as the house, which is
 * how this was caught.
 *
 * Still approximate: the vault height is fitted to one measured window rather
 * than derived plane by plane, because that needs the elevation views
 * registered onto the plan and every window on an elevation lies in the one
 * wall being viewed — so the mark tags are collinear and cannot fix the view's
 * bearing. A201/A202 also draw roof down to 8'-0", lower than anything modelled
 * here. See agent-docs/extraction.md.
 */
export const Roof = z.object({
  id: z.string().default("RP"),
  level: z.string(),
  /** Height of the plane at `originAt`, feet above the level's floor. */
  topFt: z.number(),
  thicknessFt: z.number().positive(),
  /**
   * Feet of rise per foot of plan travel, along plan X and Y. [0,0] is flat.
   *
   * Every slope arrow on A103 reads 1" / 1'-0", so the magnitude is always
   * 1:12; the direction comes from each arrow's arrowhead, corroborated by
   * five of the six planes then draining to an eave.
   */
  gradient: z.tuple([z.number(), z.number()]).default([0, 0]),
  /** Plan point at which `topFt` is measured — the plane's downhill corner. */
  originAt: Point.default([0, 0]),
  /** The tall element over the stairwell, topping out at A201's T.O. ROOF. */
  tower: z.boolean().default(false),
  rects: z.array(z.tuple([z.number(), z.number(), z.number(), z.number()])).default([]),
});

/** A guardrail centreline in PLAN coordinates. */
export const Railing = z.object({
  level: z.string(),
  a: Point,
  b: Point,
});

/**
 * A run of stairs, as its tread lines in PLAN coordinates ordered along the
 * direction of travel, plus the rise per tread.
 *
 * Direction comes from the UP/DN label on S-STRS-IDEN nearest the run: "UP"
 * marks where you start going up, "DN" where you start going down.
 */
/**
 * One FLIGHT of a stair. Flights of the same stair share `stairId`.
 *
 * Every flight climbs from `treads[0]`, so there is no direction to get wrong —
 * the old `direction: "up" | "down"` field was inverted for descents, which
 * sent half the stairs off the wrong way.
 *
 * `baseOffsetFt` is what makes a switchback work: the upper flight starts where
 * the lower one finished rather than back at the floor.
 */
export const Stair = z
  .object({
    id: z.string(),
    /** Flights of one stair share this. */
    stairId: z.string(),
    /** The level whose floor `baseOffsetFt` is measured from. */
    level: z.string(),
    /** Height of the first tread above that floor. 0 for the first flight. */
    baseOffsetFt: z.number().default(0),
    riseFt: z.number().positive(),
    /** True when this stair carries you between the two levels. */
    spansLevels: z.boolean().default(false),
    /**
     * Tread lines, ordered bottom first. Normally two or more; a turning step
     * between two landings is a flight of ONE tread, and is only possible when
     * `goingFt` says how deep it is.
     */
    treads: z.array(z.tuple([z.number(), z.number(), z.number(), z.number()])).min(1),
    /**
     * Depth of one tread, feet. Omitted where tread spacing states it; required
     * for a single-tread flight, which has no spacing to read.
     */
    goingFt: z.number().positive().optional(),
    /**
     * The floor above covers this flight, so no opening is cut over it. True of
     * a flight drawn only on the lower sheet — the upper plan looks down through
     * every opening, so a flight it does not draw is under its floor.
     */
    coveredAbove: z.boolean().default(false),
  })
  .refine((s) => s.treads.length >= 2 || s.goingFt !== undefined, {
    message: "a single-tread flight needs goingFt",
  });

/**
 * A stairwell joining two levels, as a walkable transition zone.
 *
 * Derived by matching a run on the lower level to a run on the upper one whose
 * footprint OVERLAPS it — the same physical stair, drawn on both sheets. That
 * pairing is what identifies an inter-level stair: no single extracted run
 * spans the 11 ft floor-to-floor, because the main stair is a switchback and
 * the flights either side of its landing are separate runs.
 */
/**
 * A walkable ramp: ONE FLIGHT of a stair that spans the levels.
 *
 * Per flight rather than per stair, because a stair's two ends are the ends of
 * a PATH, not of a straight line. A switchback returns to within 4.18 ft of
 * where it started while climbing a full storey, and interpolating height along
 * that line makes the stair behave like a lift. Each flight is straight.
 */
export const StairConnection = z.object({
  id: z.string(),
  fromLevel: z.string(),
  toLevel: z.string(),
  /** Foot of this flight, in PLAN coordinates. */
  bottom: Point,
  /** Head of this flight, in PLAN coordinates. */
  top: Point,
  /** Absolute elevation at the foot, feet — a floor or a landing. */
  bottomFt: z.number(),
  /** Absolute elevation at the head, feet. */
  topFt: z.number(),
  /** The foot of this flight IS the lower floor, so arriving there changes level. */
  arrivesAtBottom: z.boolean().default(true),
  /** The head of this flight IS the upper floor. False at a mid-stair landing. */
  arrivesAtTop: z.boolean().default(true),
  widthFt: z.number().positive(),
});

/**
 * An outdoor landing at an elevation that is neither floor.
 *
 * Decks sit at their level's elevation, and the landing outside D101A does not:
 * A201 dimensions it 4.2865 ft below L2. Drawn on A102, its few deck slivers
 * were read as L2 deck and rendered across the door's head, with nothing under
 * its sill. An outline rather than deck rectangles, because the deck raster
 * barely covers it — the landing is bounded by walls and a stair, not by the
 * deck-edge lines the raster follows.
 */
export const Pad = z.object({
  id: z.string(),
  /** Level whose elevation `offsetFt` is measured from. */
  level: z.string(),
  /** Height of the walking surface relative to that level, feet. */
  offsetFt: z.number(),
  /** Footprint, plan feet, as drawn on the sheet that bounds it. */
  outline: z.array(Point).min(3),
  /** Why this elevation. */
  because: z.string(),
});

/**
 * One of the architect's own dimensions, lifted from a DXF `DIMENSION` entity.
 *
 * These are the numbers the house is built to. The entity stores the measured
 * value directly (code 42) and the two points it spans (codes 13/23, 14/24), so
 * a dimension is placed in the model at its true position rather than quoted in
 * a list. Everything here is authoritative; measurements computed from the
 * extracted geometry are derived at runtime instead, and the UI distinguishes
 * the two.
 */
export const Dimension = z.object({
  level: z.string(),
  /** Exact span in feet, as stored. `label` is the rounded form. */
  valueFt: z.number().positive(),
  /**
   * What the sheet prints: `11'-6 1/8"`, rounded to 1/8" to match the
   * architect's dimension style — or the sheet's own override string.
   */
  label: z.string(),
  /** The two points spanned, PLAN coordinates. */
  a: Point,
  b: Point,
  /** Where the sheet draws the text, PLAN coordinates. */
  textAt: Point.nullable().default(null),
  /** The sheet replaced the number with its own text ("EQ", "V.I.F."). */
  overridden: z.boolean().default(false),
});

export const HouseModel = z
  .object({
    units: z.literal("feet"),
    /**
     * Deliberately just a name.
     *
     * The street address and permit number used to live here, on the reasoning
     * that the repo was private. That premise ended when the app was published
     * to Vercel and embedded on a public site: anything in the model ships in
     * the JS bundle, readable whether or not it is rendered.
     *
     * The floor plan itself is public by choice — it is the whole point of the
     * app. Publishing it *tied to a street address* is the part worth avoiding,
     * and the app never needed the address to work.
     */
    project: z.object({
      name: z.string(),
      /** Optional and omitted from the published model. See above. */
      address: z.string().optional(),
      permit: z.string().optional(),
    }),
    levels: z.array(Level).min(1),
    /** The architect's dimensions, from A101/A102. Empty until re-extracted. */
    dimensions: z.array(Dimension).default([]),
    /**
     * Site paving from A002, as rectangles in PLAN coordinates.
     *
     * Placed at `level`'s floor because that is where it meets the garage, the
     * only elevation the set fixes — A002 defers grading to civil and carries
     * no spot elevations, so the driveway is flat rather than sloped.
     */
    driveway: z
      .object({
        level: z.string(),
        rects: z.array(z.tuple([z.number(), z.number(), z.number(), z.number()])).default([]),
      })
      .default({ level: "L2", rects: [] }),
    frames: z.array(Frame).min(1),
    openings: z.record(z.string(), Opening),
    walls: z.array(Wall),
    rooms: z.array(Room),
    /** Room floor areas as rectangles in PLAN coordinates, shared by index. */
    roomRegions: z
      .array(z.array(z.tuple([z.number(), z.number(), z.number(), z.number()])))
      .default([]),
    roof: z.array(Roof).default([]),
    railings: z.array(Railing).default([]),
    stairs: z.array(Stair).default([]),
    stairConnections: z.array(StairConnection).default([]),
    pads: z.array(Pad).default([]),
  })
  // Referential integrity is part of parsing, not a later step. A dangling
  // reference is a transcription mistake from A501 and must fail loudly.
  .superRefine((m, ctx) => {
    const levels = new Set(m.levels.map((l) => l.id));
    const frames = new Set(m.frames.map((f) => f.id));
    const fail = (path: (string | number)[], message: string): void => {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path, message });
    };

    m.dimensions.forEach((d, i) => {
      if (!levels.has(d.level)) fail(["dimensions", i, "level"], `unknown level "${d.level}"`);
    });

    m.walls.forEach((w, i) => {
      if (!levels.has(w.level)) fail(["walls", i, "level"], `unknown level "${w.level}"`);
      if (!frames.has(w.frame)) fail(["walls", i, "frame"], `unknown frame "${w.frame}"`);

      const length = Math.hypot(w.end[0] - w.start[0], w.end[1] - w.start[1]);
      w.openings.forEach((o, j) => {
        const spec = m.openings[o.ref];
        if (!spec) {
          fail(["walls", i, "openings", j, "ref"], `unknown opening mark "${o.ref}"`);
          return;
        }
        // The check most likely to catch a real mistake: an opening that does
        // not fit the wall it is placed in.
        if (o.offset + spec.width > length + 1e-6) {
          fail(
            ["walls", i, "openings", j],
            `opening "${o.ref}" (${spec.width} ft at offset ${o.offset} ft) ` +
              `overruns wall "${w.id}" of length ${length.toFixed(2)} ft`,
          );
        }
      });
    });

    m.rooms.forEach((r, i) => {
      if (!levels.has(r.level)) fail(["rooms", i, "level"], `unknown level "${r.level}"`);
      if (!frames.has(r.frame)) fail(["rooms", i, "frame"], `unknown frame "${r.frame}"`);
      if (r.regionIndex !== null && r.regionIndex >= m.roomRegions.length) {
        fail(["rooms", i, "regionIndex"], `region ${r.regionIndex} does not exist`);
      }
    });

    m.roof.forEach((r, i) => {
      if (!levels.has(r.level)) fail(["roof", i, "level"], `unknown level "${r.level}"`);
    });
    m.railings.forEach((r, i) => {
      if (!levels.has(r.level)) fail(["railings", i, "level"], `unknown level "${r.level}"`);
    });
    m.stairs.forEach((s, i) => {
      if (!levels.has(s.level)) fail(["stairs", i, "level"], `unknown level "${s.level}"`);
    });
    m.stairConnections.forEach((c, i) => {
      if (!levels.has(c.fromLevel))
        fail(["stairConnections", i, "fromLevel"], `unknown level "${c.fromLevel}"`);
      if (!levels.has(c.toLevel))
        fail(["stairConnections", i, "toLevel"], `unknown level "${c.toLevel}"`);
    });
    m.pads.forEach((p, i) => {
      if (!levels.has(p.level)) fail(["pads", i, "level"], `unknown level "${p.level}"`);
    });
  });

export type Dimension = z.infer<typeof Dimension>;
export type Point = z.infer<typeof Point>;
export type Level = z.infer<typeof Level>;
export type Frame = z.infer<typeof Frame>;
export type Opening = z.infer<typeof Opening>;
export type Wall = z.infer<typeof Wall>;
export type Room = z.infer<typeof Room>;
export type Roof = z.infer<typeof Roof>;
export type Railing = z.infer<typeof Railing>;
export type Stair = z.infer<typeof Stair>;
export type StairConnection = z.infer<typeof StairConnection>;
export type Pad = z.infer<typeof Pad>;
export type OpeningRef = z.infer<typeof OpeningRef>;
export type HouseModel = z.infer<typeof HouseModel>;

/**
 * Sill this placement actually sits at, feet above its wall's floor.
 *
 * One function rather than `ref.sill ?? spec.sill` at each call site, because
 * there are four — the hole in `wallShape`, the glass in `buildGlazing`, and
 * the wall-height check in the extraction tool — and a site that forgets the
 * override reads the type's sill instead, which is a wrong answer that renders
 * without complaint. `null` still means "no position known", and stays null.
 */
export function effectiveSill(
  spec: Pick<Opening, "sill">,
  ref: Pick<OpeningRef, "sill">,
): number | null {
  return ref.sill ?? spec.sill;
}

/** Whether a placement carries glass: its own word, else its type's. */
export function effectiveGlazed(
  spec: Pick<Opening, "glazed">,
  ref: Pick<OpeningRef, "glazed">,
): boolean {
  return ref.glazed ?? spec.glazed;
}
