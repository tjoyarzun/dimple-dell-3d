/**
 * Furniture as assembled shapes rather than single boxes.
 *
 * Procedural, for the same three reasons the wall finishes are: the app stays
 * self-contained, there is nothing to licence, and — the one that matters —
 * every part is expressed as a FRACTION of the piece's own footprint, so one
 * recipe fits a king bed and a twin, and a resized sofa stays a sofa. A
 * downloaded model would have its proportions baked in and would have to be
 * fought every time a piece is resized, which any piece can be.
 *
 * ## The invariant that matters
 *
 * Nothing may leave the unit box: x and z in [-0.5, 0.5], y in [0, 1]. The
 * point of putting furniture in an unbuilt house is "does a king bed fit in
 * there, with room to walk round it", and that answer is only worth having if
 * the piece occupies exactly the footprint the catalogue declares. A sofa whose
 * arms poked half an inch past its own outline would quietly make the tool lie.
 * `shapes.test.ts` asserts it for every kind in the catalogue.
 *
 * ## Coordinates
 *
 *   x  across the width, -0.5 left to +0.5 right
 *   y  up from the floor, 0 to 1
 *   z  through the depth, -0.5 BACK to +0.5 front
 *
 * The back at -z is a convention worth stating: a bed's headboard, a sofa's
 * back and a toilet's cistern all sit at -z, so a piece dropped at rotation 0
 * has its back to plan north, and rotating it behaves the way you expect.
 */

/** One primitive in a piece, in normalised coordinates. */
export interface Part {
  /** Centre. */
  at: [number, number, number];
  /** Extent. */
  size: [number, number, number];
  /**
   * Tone against the piece's own colour: negative darker, positive lighter.
   *
   * Baked into vertex colours rather than separate materials, so a sofa with
   * a paler cushion and darker legs is still ONE mesh and one draw call. With
   * a material per part, thirty pieces of furniture would have cost more draw
   * calls than the entire rest of the house.
   */
  shade?: number;
  /**
   * A rounded primitive rather than a box: a cylinder about the named axis, or
   * an ellipsoid.
   *
   * The ellipsoid exists because stacked cylinders cannot make a blob. A
   * narrower disc above a wider one always leaves its rim exposed as a ledge,
   * however deeply they overlap, so the bean bag built from five discs read as
   * a tiered cake no matter how the tones were tuned. Overlapping ellipsoids
   * have curved silhouettes and no rims, so they merge into one mass.
   */
  round?: "x" | "y" | "z" | "blob";
  /**
   * An absolute color for this part, instead of a shade of the piece's own.
   *
   * `shade` can only mix the piece's color toward black or white, which is
   * enough for a sofa's darker legs but cannot express a part made of a
   * DIFFERENT material — a white quartzite slab on a light oak cabinet comes
   * out as bleached oak, not stone. Vertex colors already carry arbitrary RGB,
   * so this costs nothing: the piece is still one mesh and one draw call.
   *
   * Use it only where the part is genuinely another material. Everything that
   * is the same material in a different light should stay on `shade`, so a
   * recolored piece still recolors as a whole.
   */
  color?: string;
}

/** A piece's real plan dimensions in feet, `[width, depth]`. */
export type Footprint = readonly [number, number];

/**
 * Swap a part's x and z.
 *
 * Because normalised space is square — both axes run -0.5 to 0.5 — this is a
 * legal transform that preserves the footprint invariant, and it is what lets
 * ONE L-sectional recipe serve both the landscape and portrait catalogue
 * entries. The real dimensions are applied afterwards by `partGeometry`, so
 * transposing here rotates the shape onto the other axis and the arm that was
 * long stays long.
 */
function transpose(p: Part): Part {
  return {
    ...p,
    at: [p.at[2], p.at[1], p.at[0]],
    size: [p.size[2], p.size[1], p.size[0]],
    round: p.round === "x" ? "z" : p.round === "z" ? "x" : p.round,
  };
}

/** Reflect a part left-to-right. */
function mirrorX(p: Part): Part {
  return { ...p, at: [-p.at[0], p.at[1], p.at[2]] };
}

/* ── recipe builders ──────────────────────────────────────────────────────
 * Each returns parts for one family. Shared across kinds, so the sofa, the
 * loveseat and the sectional cannot drift apart.
 */

/** Frame, mattress, headboard at the back, and pillows on it. */
function bed(pillows: number): Part[] {
  const out: Part[] = [
    { at: [0, 0.18, 0.02], size: [0.98, 0.36, 0.94], shade: -0.15 },
    { at: [0, 0.55, 0.04], size: [0.94, 0.42, 0.9], shade: 0.3 },
    { at: [0, 0.7, -0.47], size: [1, 0.6, 0.06], shade: -0.25 },
  ];
  for (let i = 0; i < pillows; i++) {
    const x = pillows === 1 ? 0 : -0.24 + i * 0.48;
    out.push({ at: [x, 0.83, -0.3], size: [0.42, 0.14, 0.24], shade: 0.5 });
  }
  return out;
}

/** Plinth, seat cushions, a back at -z, and optional arms. */
function seating(arms: boolean, backFraction = 0.78): Part[] {
  const out: Part[] = [
    { at: [0, 0.13, 0.06], size: [0.98, 0.26, 0.86], shade: -0.12 },
    { at: [0, 0.38, 0.1], size: [0.9, 0.24, 0.74], shade: 0.22 },
    { at: [0, 1 - backFraction / 2, -0.42], size: [1, backFraction, 0.16] },
  ];
  if (arms) {
    for (const x of [-0.45, 0.45]) {
      out.push({ at: [x, 0.46, 0.02], size: [0.1, 0.52, 0.94], shade: -0.08 });
    }
  }
  return out;
}

/**
 * Seating depth in feet. A sofa is about this deep whether it is 6 ft or 9 ft
 * long, which is exactly why the sectional cannot be pure fractions.
 */
const SEAT_DEPTH_FT = 3.2;

/** Thickness of a back rest in feet, matching the fraction `seating` uses. */
const BACK_THICKNESS_FT = 1.1;

/**
 * An L-sectional: a long arm along the back and a chaise return down one side,
 * leaving the far quadrant of the footprint OPEN.
 *
 * The open quadrant is the whole point. A sectional's catalogue size is its
 * bounding box, and drawing it as a filled rectangle made the room look a
 * third more furnished than it is — the corner it does not occupy is where a
 * coffee table or a walking route actually goes.
 *
 * This is the one recipe that needs the piece's real dimensions. Both arms are
 * a real seat deep, not a fraction of the box: at 8.8 × 7.1 the return takes
 * 36% of the width and the back arm 45% of the depth, and those two numbers
 * have to come out different or the L is not an L. Everything downstream still
 * works in fractions, so a resized sectional keeps its seat depth and only its
 * arms get longer.
 */
function sectional(size: Footprint, mirrored: boolean): Part[] {
  /*
   * Build canonically in landscape — long arm along -z, return down -x, corner
   * at back-left — then transpose for a portrait footprint so the long arm
   * always follows the long axis, and mirror for the right-hand variant.
   */
  const portrait = size[1] > size[0];
  const long = portrait ? size[1] : size[0];
  const short = portrait ? size[0] : size[1];

  // Fractions of the canonical box. Clamped so a sectional someone has resized
  // down to loveseat proportions degrades to a filled rectangle rather than
  // folding inside out.
  const d = Math.min(0.62, SEAT_DEPTH_FT / short);
  const w = Math.min(0.62, SEAT_DEPTH_FT / long);
  const back = 0.78;
  const bz = BACK_THICKNESS_FT / short; // back rest thickness, across the depth
  const bx = BACK_THICKNESS_FT / long; //  and the same real thickness across the width

  const canonical: Part[] = [
    // Plinths: the long arm full width, the return filling the depth in front of it.
    { at: [0, 0.13, -0.5 + d / 2], size: [0.98, 0.26, d - 0.02], shade: -0.12 },
    { at: [-0.5 + w / 2, 0.13, d / 2], size: [w - 0.02, 0.26, 1 - d - 0.01], shade: -0.12 },
    // Seat cushions, one per arm, meeting at a seam across the corner.
    {
      at: [(w - 0.08) / 2, 0.38, -0.5 + (bz + 0.04 + d - 0.03) / 2],
      size: [0.88 - w, 0.24, d - bz - 0.07],
      shade: 0.22,
    },
    {
      at: [-0.5 + (bx + 0.02 + w - 0.03) / 2, 0.38, (bz + 0.04 + 0.47 - 0.5) / 2],
      size: [w - bx - 0.05, 0.24, 0.93 - bz],
      shade: 0.22,
    },
    // Backs down both walls, meeting in the corner.
    { at: [0, 1 - back / 2, -0.5 + bz / 2], size: [1, back, bz] },
    {
      at: [-0.5 + bx / 2, 1 - back / 2, (bz - 0.5 + 0.5) / 2],
      size: [bx, back, 1 - bz],
    },
    // One arm, at the long run's open end. The chaise nose stays open, which
    // is what tells it apart from a plain sofa at a glance.
    { at: [0.46, 0.46, -0.5 + d / 2], size: [0.08, 0.52, d - 0.02], shade: -0.08 },
  ];

  const oriented = portrait ? canonical.map(transpose) : canonical;
  return mirrored ? oriented.map(mirrorX) : oriented;
}

/**
 * A slumped bean bag: broad at the floor, a bulge for a back, nothing square.
 *
 * Round parts throughout, sized as ellipses in plan, because the one thing a
 * bean bag is not is a box — and a box is what it was.
 */
function beanbag(): Part[] {
  /*
   * Three overlapping ellipsoids over a flat disc: the mass, a bulge for the
   * back, and a base so it sits on the floor instead of resting on a point.
   *
   * The base is deliberately NARROWER than the mass at the height where they
   * meet, which is what keeps its rim inside and out of sight. Five stacked
   * cylinders is what this was, and it read as a tiered cake.
   */
  return [
    { at: [0, 0.11, 0], size: [0.8, 0.22, 0.8], round: "y", shade: -0.08 },
    { at: [0, 0.46, 0], size: [1, 0.9, 1], round: "blob" },
    { at: [0, 0.62, -0.13], size: [0.78, 0.72, 0.66], round: "blob", shade: 0.05 },
    { at: [0, 0.3, 0.24], size: [0.66, 0.34, 0.46], round: "blob", shade: -0.1 },
  ];
}

/**
 * Segments in the hammock bed. Five is plenty because the bed is nearly FLAT
 * — see `hammock` for why that is the accurate shape, not a simplification.
 */
const HAMMOCK_SEGMENTS = 5;

/** Stand tube and hammock fabric, in feet. */
const HAMMOCK_TUBE_FT = 0.42;
const HAMMOCK_FABRIC_FT = 0.14;

/** Height of the bed, as a fraction of the stand. */
const BED_Y = 0.5;

/**
 * A freestanding hammock: a stand, and a bed that sags between its posts.
 *
 * `Part` carries no rotation — every primitive is axis-aligned — so the sag is
 * approximated by a run of short segments whose height follows a parabola and
 * whose width narrows toward the ends, the way the fabric gathers into the
 * ropes. Same approach as the stair rake, and for the same reason: nine
 * straight pieces read as a curve, and adding rotation to Part would cost the
 * footprint invariant its simple axis-aligned check.
 *
 * The posts are vertical rather than raked. A real stand's are canted inward,
 * which cannot be expressed here; the honest trade is a stand that reads as a
 * frame instead of one that reads as wrong.
 */
function hammock(size: Footprint): Part[] {
  /*
   * Real feet, converted per axis. A hammock is more than twice as long as it
   * is wide, so the SAME fraction is a different real size on each axis — the
   * first version's posts came out 6 in by 3 in. Anything that should be
   * square has to be expressed in feet and divided by the axis it lies on.
   */
  const fx = 1 / size[0];
  const fz = 1 / size[1];
  const tube = HAMMOCK_TUBE_FT;
  const capX = tube * 1.7 * fx;
  const post = 0.5 - capX / 2;

  const out: Part[] = [
    // Spine rail on the floor, and a foot across each end.
    { at: [0, tube / 2, 0], size: [0.96, tube, tube * fz], round: "x", shade: -0.45 },
  ];
  for (const side of [-1, 1]) {
    const x = side * post;
    out.push({
      at: [side * (post - capX / 2), tube / 2, 0],
      size: [tube * fx, tube, 1],
      round: "z",
      shade: -0.45,
    });
    out.push({ at: [x, 0.49, 0], size: [tube * fx, 0.98, tube * fz], shade: -0.4 });
    out.push({
      at: [x, 1 - (tube * 0.7) / 2, 0],
      size: [capX, tube * 0.7, tube * 1.7 * fz],
      round: "y",
      shade: -0.3,
    });
    // A spreader bar across each end, and the rope up to the post's cap.
    out.push({ at: [x, BED_Y, 0], size: [tube * fx, tube * 0.6, 0.88], round: "z", shade: -0.2 });
    out.push({
      at: [x, (BED_Y + 0.93) / 2, 0],
      size: [tube * 0.35 * fx, 0.93 - BED_Y, tube * 0.35 * fz],
      shade: -0.35,
    });
  }

  /*
   * The bed, between the spreader bars.
   *
   * A FREESTANDING indoor hammock is a spreader-bar hammock, and a spreader
   * bar is what makes it lie almost flat — which is lucky, because `Part` has
   * no rotation and a deep catenary can only be approximated by a staircase of
   * axis-aligned boxes. The first attempt used the real 1.6 ft sag of a
   * rope-hung hammock across nine segments and read unmistakably as a flight
   * of stairs. A 3 in dip over nine feet is both the right shape for this kind
   * of hammock and one that a handful of boxes can actually express.
   *
   * Each segment still SPANS the curve over its own x-interval rather than
   * sitting at one height, so there is no gap between neighbours at any count.
   */
  const sag = (t: number): number => BED_Y - 0.1 + 0.1 * t * t;
  const segment = (2 * post) / (HAMMOCK_SEGMENTS - 1);
  const span = post - segment / 2;
  const fabric = HAMMOCK_FABRIC_FT / size[1];
  for (let i = 0; i < HAMMOCK_SEGMENTS; i++) {
    const t = -1 + (2 * i) / (HAMMOCK_SEGMENTS - 1);
    const half = segment / (2 * span);
    const lo = sag(Math.min(1, Math.abs(t) - half)) - fabric / 2;
    const hi = sag(Math.min(1, Math.abs(t) + half)) + fabric / 2;
    out.push({
      at: [t * span, (lo + hi) / 2, 0],
      size: [segment + 0.01, hi - lo, 0.86 - 0.02 * t * t],
      shade: 0.18,
    });
  }
  return out;
}

/** A top on four legs. `apron` adds a rail under the top, as a dining table has. */
function table(topFraction = 0.1, legFraction = 0.05, apron = false): Part[] {
  const out: Part[] = [{ at: [0, 1 - topFraction / 2, 0], size: [1, topFraction, 1], shade: 0.1 }];
  const legH = 1 - topFraction;
  const inset = 0.5 - legFraction;
  for (const x of [-inset, inset]) {
    for (const z of [-inset, inset]) {
      out.push({
        at: [x, legH / 2, z],
        size: [legFraction * 2, legH, legFraction * 2],
        shade: -0.25,
      });
    }
  }
  if (apron) {
    out.push({ at: [0, 1 - topFraction - 0.06, 0], size: [0.9, 0.08, 0.9], shade: -0.15 });
  }
  return out;
}

/** A round top on a pedestal. */
function pedestal(topFraction = 0.09): Part[] {
  const legH = 1 - topFraction;
  return [
    { at: [0, 1 - topFraction / 2, 0], size: [1, topFraction, 1], shade: 0.1, round: "y" },
    { at: [0, legH / 2, 0], size: [0.16, legH, 0.16], shade: -0.25, round: "y" },
    { at: [0, 0.025, 0], size: [0.55, 0.05, 0.55], shade: -0.25, round: "y" },
  ];
}

/** A carcass with `fronts` drawer or door faces proud of it. */
function caseGoods(fronts: number, plinth = true): Part[] {
  const out: Part[] = [{ at: [0, 0.5, -0.02], size: [1, 1, 0.96], shade: -0.1 }];
  const top = plinth ? 0.94 : 1;
  const bottom = plinth ? 0.08 : 0;
  const each = (top - bottom) / fronts;
  for (let i = 0; i < fronts; i++) {
    out.push({
      at: [0, bottom + each * (i + 0.5), 0.47],
      size: [0.9, each * 0.84, 0.06],
      shade: 0.16,
    });
  }
  if (plinth) out.push({ at: [0, 0.04, 0], size: [0.92, 0.08, 0.92], shade: -0.3 });
  return out;
}

/** Open shelves: a carcass with recessed shelf lines. */
function shelving(shelves: number): Part[] {
  const out: Part[] = [
    { at: [0, 0.5, -0.1], size: [1, 1, 0.8], shade: -0.15 },
    { at: [-0.47, 0.5, 0], size: [0.06, 1, 1] },
    { at: [0.47, 0.5, 0], size: [0.06, 1, 1] },
  ];
  for (let i = 0; i <= shelves; i++) {
    out.push({ at: [0, (i / shelves) * 0.96 + 0.02, 0.02], size: [0.94, 0.04, 0.96], shade: 0.12 });
  }
  return out;
}

/** A cabinet with a door face and a handle. `split` gives it two doors. */
function appliance(split: 1 | 2, handle: "bar" | "port" = "bar"): Part[] {
  const out: Part[] = [{ at: [0, 0.5, -0.03], size: [1, 1, 0.94], shade: -0.18 }];
  for (let i = 0; i < split; i++) {
    const h = 1 / split;
    // Every front feature is placed so its FAR face lands exactly on z = 0.5.
    // Written as centre = 0.5 - depth/2 rather than eyeballed, because a
    // handle 0.04 past the front is a handle through the wall behind it.
    out.push({ at: [0, h * (i + 0.5), 0.5 - 0.05], size: [0.96, h * 0.94, 0.1], shade: 0.12 });
    if (handle === "bar") {
      out.push({
        at: [0.36, h * (i + 0.5), 0.5 - 0.0225],
        size: [0.05, h * 0.7, 0.045],
        shade: -0.4,
      });
    } else {
      out.push({
        at: [0, h * (i + 0.5), 0.5 - 0.02],
        size: [0.62, 0.62 * h, 0.04],
        shade: -0.45,
        round: "z",
      });
    }
  }
  return out;
}

/**
 * Taj Mahal quartzite: a warm creamy white.
 *
 * Absolute rather than a shade, because a worktop is the one part of a cabinet
 * run that is not made of the cabinet. See `Part.color`.
 */
export const QUARTZITE = "#f1ece1";

/** A worktop overhanging a base, as an island does. */
function counter(): Part[] {
  return [
    { at: [0, 0.46, 0], size: [0.92, 0.92, 0.9], shade: -0.12 },
    { at: [0, 0.96, 0], size: [1, 0.08, 1], color: QUARTZITE },
    { at: [0, 0.04, 0], size: [0.86, 0.08, 0.84], shade: -0.35 },
  ];
}

/**
 * Handleless slab fronts spread across a run's width.
 *
 * The count comes from the run's REAL width, not from a fixed number, so a
 * 96 in run reads as four doors and a 36 in one as two — rather than a single
 * enormous door stretched to whatever length the run happens to be. `each` is
 * the target width of one front in feet.
 *
 * No handles, deliberately: that is what the Scandinavian look turns on, and
 * it is also the only detail at this scale that would read as clutter.
 */
function frontsAcross(width: number, y: number, h: number, each: number): Part[] {
  const n = Math.max(1, Math.min(6, Math.round(width / each)));
  const out: Part[] = [];
  for (let i = 0; i < n; i++) {
    out.push({
      at: [-0.5 + (i + 0.5) / n, y, 0.47],
      size: [(1 / n) * 0.94, h, 0.06],
      shade: 0.16,
    });
  }
  return out;
}

/*
 * Cabinetry runs.
 *
 * Unlike every other recipe here, cabinetry is NOT purely proportional, and it
 * is the one place where that would be wrong. A toe kick is 4 in in a 36 in
 * base run and 4 in in an 11 ft pantry; a wall cabinet's underside sits 54 in
 * off the floor — 18 in of backsplash over a 36 in counter — whether the run
 * stops at 7 ft or carries on to the ceiling. Scaling those with the piece
 * would float the toe kick and lift the counter clearance out of reach.
 *
 * So these recipes take the piece's real height and convert real inches into
 * the fraction that height makes them. Raising a wall run's height therefore
 * extends it UPWARD, leaving the bottom where it belongs.
 */

/** Real inches as a fraction of a piece's real height. */
function frac(inches: number, heightFt: number): number {
  return inches / Math.max(heightFt * 12, 1);
}

/** Toe kick, and the stone slab on a base run. */
const KICK_IN = 4;
const SLAB_IN = 1.5;

/**
 * Clear wall under a wall cabinet: an 18 in backsplash over a 36 in counter.
 * The one dimension in the kitchen you cannot scale — it is set by the counter
 * it has to clear and by what a person can reach over it.
 */
const WALL_CLEAR_IN = 54;

/**
 * The door head line cabinetry aligns to.
 *
 * Runs taller than this are built as two banks with a reveal here, not as one
 * very tall door — which is what makes an 11 ft kitchen read as cabinetry
 * rather than as a wall of veneer.
 */
const HEAD_IN = 84;

/** The shortest band worth giving its own doors; below this, don't split. */
const MIN_BAND_IN = 10;

/**
 * Door bands between `lo` and `hi`, split on the head line when there is room
 * for a real bank above it.
 */
function bands(lo: number, hi: number, heightFt: number): [number, number][] {
  const head = frac(HEAD_IN, heightFt);
  const min = frac(MIN_BAND_IN, heightFt);
  return head > lo + min && hi - head >= min
    ? [
        [lo, head],
        [head, hi],
      ]
    : [[lo, hi]];
}

/** A run of base cabinets under a stone worktop. 36 in high, 24 in deep. */
function baseRun(size: Footprint, heightFt: number): Part[] {
  const kick = frac(KICK_IN, heightFt);
  const slab = frac(SLAB_IN, heightFt);
  const face = 1 - kick - slab;
  return [
    { at: [0, kick / 2, -0.06], size: [0.88, kick, 0.88], shade: -0.4 },
    { at: [0, kick + face / 2, -0.02], size: [1, face, 0.96], shade: -0.1 },
    ...frontsAcross(size[0], kick + face / 2, face * 0.97, 2),
    { at: [0, 1 - slab / 2, 0], size: [1, slab, 1], color: QUARTZITE },
  ];
}

/**
 * A run of wall cabinets, hung clear of the counter below.
 *
 * The declared height is floor to the TOP of the run, not the cabinet's own
 * height, so the box the piece occupies is honest about the wall it needs.
 * Raise it and the run grows upward from a fixed 54 in underside: set 11 ft
 * and you get a 78 in run to the ceiling, banked at the head line.
 */
function wallRun(size: Footprint, heightFt: number): Part[] {
  // Never let the clearance eat the whole piece, however short it is declared.
  const bottom = Math.min(frac(WALL_CLEAR_IN, heightFt), 0.8);
  const out: Part[] = [
    { at: [0, (bottom + 1) / 2, -0.02], size: [1, 1 - bottom, 0.96], shade: -0.1 },
  ];
  for (const [lo, hi] of bands(bottom, 1, heightFt)) {
    out.push(...frontsAcross(size[0], (lo + hi) / 2, (hi - lo) * 0.94, 2));
  }
  return out;
}

/** Floor-to-ceiling pantry cabinets: a drawer bank under tall doors. */
function tallRun(size: Footprint, heightFt: number): Part[] {
  const kick = frac(KICK_IN, heightFt);
  const drawers = Math.min(kick + frac(26, heightFt), 0.5);
  const out: Part[] = [
    { at: [0, kick / 2, -0.06], size: [0.88, kick, 0.88], shade: -0.4 },
    { at: [0, kick + (1 - kick) / 2, -0.02], size: [1, 1 - kick, 0.96], shade: -0.1 },
    ...frontsAcross(size[0], (kick + drawers) / 2, (drawers - kick) * 0.94, 1.6),
  ];
  for (const [lo, hi] of bands(drawers, 1, heightFt)) {
    out.push(...frontsAcross(size[0], (lo + hi) / 2, (hi - lo) * 0.97, 1.6));
  }
  return out;
}

/** Cabinet, worktop, and a basin sunk into it. */
function vanity(basins: number): Part[] {
  const out: Part[] = [
    { at: [0, 0.44, -0.02], size: [1, 0.88, 0.96], shade: -0.12 },
    { at: [0, 0.92, 0], size: [1, 0.08, 1], shade: 0.3 },
  ];
  for (let i = 0; i < basins; i++) {
    const x = basins === 1 ? 0 : -0.25 + i * 0.5;
    out.push({ at: [x, 0.94, 0.02], size: [0.34, 0.06, 0.5], shade: 0.5, round: "y" });
  }
  out.push({ at: [0, 0.04, 0], size: [0.9, 0.08, 0.9], shade: -0.3 });
  return out;
}

/** Four rims round a sunken floor. */
function tub(): Part[] {
  const wall = 0.08;
  return [
    { at: [0, 0.5, -0.5 + wall / 2], size: [1, 1, wall], shade: 0.1 },
    { at: [0, 0.5, 0.5 - wall / 2], size: [1, 1, wall], shade: 0.1 },
    { at: [-0.5 + wall / 2, 0.5, 0], size: [wall, 1, 1], shade: 0.1 },
    { at: [0.5 - wall / 2, 0.5, 0], size: [wall, 1, 1], shade: 0.1 },
    { at: [0, 0.09, 0], size: [1 - wall * 2, 0.18, 1 - wall * 2], shade: -0.12 },
  ];
}

/** A tray with glass on two sides. */
function shower(): Part[] {
  return [
    { at: [0, 0.03, 0], size: [1, 0.06, 1], shade: -0.15 },
    { at: [0, 0.53, 0.48], size: [1, 0.94, 0.04], shade: 0.55 },
    { at: [0.48, 0.53, 0], size: [0.04, 0.94, 1], shade: 0.55 },
    { at: [0, 0.98, 0], size: [1, 0.04, 1], shade: -0.2 },
  ];
}

/** Bowl, seat and cistern. */
function toilet(): Part[] {
  return [
    { at: [0, 0.22, 0.12], size: [0.62, 0.44, 0.66], shade: -0.05, round: "y" },
    { at: [0, 0.48, 0.12], size: [0.68, 0.08, 0.72], shade: 0.2, round: "y" },
    { at: [0, 0.68, -0.36], size: [0.64, 0.64, 0.26], shade: 0.05 },
  ];
}

/** A screen on a stand. */
function television(): Part[] {
  return [
    { at: [0, 0.72, 0.1], size: [1, 0.54, 0.05], shade: -0.75 },
    { at: [0, 0.3, 0.1], size: [0.1, 0.34, 0.06], shade: -0.5 },
    { at: [0, 0.03, 0.1], size: [0.44, 0.06, 0.6], shade: -0.5 },
  ];
}

/** Base, stem and shade. */
function lamp(): Part[] {
  return [
    { at: [0, 0.02, 0], size: [0.7, 0.04, 0.7], shade: -0.35, round: "y" },
    { at: [0, 0.42, 0], size: [0.09, 0.8, 0.09], shade: -0.35, round: "y" },
    { at: [0, 0.9, 0], size: [1, 0.2, 1], shade: 0.55, round: "y" },
  ];
}

/**
 * Body, cabin and four wheels.
 *
 * The catalogue's `size` is [width, LENGTH], so a car is long in z and the
 * wheels sit fore and aft of centre rather than left and right.
 */
function car(pickup = false): Part[] {
  // A pickup's cabin is short and set forward, with an open bed behind it.
  const cabinDepth = pickup ? 0.34 : 0.52;
  const cabinAt = pickup ? -0.2 : -0.04;
  const out: Part[] = [
    { at: [0, 0.36, 0], size: [1, 0.32, 0.98], shade: 0 },
    { at: [0, 0.62, cabinAt], size: [0.9, 0.26, cabinDepth], shade: 0.22 },
    { at: [0, 0.16, 0], size: [0.92, 0.16, 0.9], shade: -0.3 },
  ];
  if (pickup) {
    // Bed sides, so the tray reads as open rather than as more cabin.
    for (const x of [-0.46, 0.46]) {
      out.push({ at: [x, 0.58, 0.24], size: [0.08, 0.18, 0.48], shade: -0.1 });
    }
    out.push({ at: [0, 0.58, 0.47], size: [0.96, 0.18, 0.06], shade: -0.1 });
  }
  for (const z of [-0.3, 0.3]) {
    for (const x of [-0.47, 0.47]) {
      out.push({ at: [x, 0.15, z], size: [0.06, 0.3, 0.3], shade: -0.75, round: "x" });
    }
  }
  return out;
}

/** An upright piano: body, keybed, lid. */
function pianoUpright(): Part[] {
  return [
    { at: [0, 0.55, -0.12], size: [1, 0.9, 0.76], shade: -0.1 },
    { at: [0, 0.42, 0.3], size: [0.96, 0.08, 0.4], shade: 0.55 },
    { at: [0, 0.98, -0.1], size: [1, 0.04, 0.8], shade: 0.15 },
  ];
}

/** A grand: body, raised lid, three legs. */
function pianoGrand(): Part[] {
  const out: Part[] = [
    { at: [0, 0.62, -0.05], size: [0.96, 0.24, 0.9], shade: -0.1 },
    { at: [0, 0.78, -0.05], size: [0.9, 0.06, 0.84], shade: 0.15 },
    { at: [0, 0.52, 0.44], size: [0.96, 0.08, 0.12], shade: 0.55 },
  ];
  for (const [x, z] of [
    [-0.4, 0.4],
    [0.4, 0.4],
    [0, -0.42],
  ] as [number, number][]) {
    out.push({ at: [x, 0.25, z], size: [0.07, 0.5, 0.07], shade: -0.3 });
  }
  return out;
}

/**
 * A deck, uprights, a console, and the two handrails that make it legible.
 *
 * Without the rails it read as an empty rectangular frame: the deck is under a
 * foot tall against an overall height of nearly five, so the uprights and the
 * console alone enclose mostly air. The rails are what the eye recognises.
 */
function treadmill(): Part[] {
  return [
    { at: [0, 0.09, 0.06], size: [0.8, 0.18, 0.88], shade: -0.2 },
    { at: [0, 0.14, 0.06], size: [0.56, 0.06, 0.8], shade: -0.6 },
    { at: [-0.38, 0.5, -0.3], size: [0.1, 0.9, 0.1], shade: -0.15 },
    { at: [0.38, 0.5, -0.3], size: [0.1, 0.9, 0.1], shade: -0.15 },
    { at: [-0.38, 0.62, 0.02], size: [0.09, 0.08, 0.54], shade: -0.05 },
    { at: [0.38, 0.62, 0.02], size: [0.09, 0.08, 0.54], shade: -0.05 },
    { at: [0, 0.9, -0.3], size: [0.86, 0.2, 0.14], shade: 0.2 },
  ];
}

/** An exercise bike: base, post, saddle, bars. */
function bike(): Part[] {
  return [
    { at: [0, 0.05, 0], size: [0.5, 0.1, 0.96], shade: -0.25 },
    { at: [0, 0.42, 0.08], size: [0.12, 0.74, 0.12], shade: -0.1 },
    { at: [0, 0.82, 0.14], size: [0.3, 0.1, 0.4], shade: 0.2 },
    { at: [0, 0.7, -0.28], size: [0.14, 0.6, 0.14], shade: -0.1 },
    { at: [0, 0.97, -0.28], size: [0.7, 0.06, 0.1], shade: 0.15 },
    { at: [0, 0.3, -0.25], size: [0.08, 0.5, 0.5], shade: -0.55, round: "x" },
  ];
}

/** Two bunks with posts. */
function bunk(): Part[] {
  const out: Part[] = [];
  for (const y of [0.16, 0.62]) {
    out.push({ at: [0, y, 0], size: [0.94, 0.1, 0.94], shade: -0.15 });
    out.push({ at: [0, y + 0.1, 0.02], size: [0.9, 0.12, 0.88], shade: 0.3 });
  }
  for (const x of [-0.46, 0.46]) {
    for (const z of [-0.46, 0.46]) {
      out.push({ at: [x, 0.5, z], size: [0.08, 1, 0.08], shade: -0.25 });
    }
  }
  out.push({ at: [0.42, 0.86, 0], size: [0.1, 0.28, 0.9], shade: -0.05 });
  return out;
}

/** A cot: mattress low, slatted rails all round. */
function crib(): Part[] {
  const out: Part[] = [{ at: [0, 0.34, 0], size: [0.9, 0.1, 0.9], shade: 0.3 }];
  for (const z of [-0.47, 0.47]) {
    out.push({ at: [0, 0.62, z], size: [1, 0.72, 0.06], shade: -0.05 });
  }
  for (const x of [-0.47, 0.47]) {
    out.push({ at: [x, 0.62, 0], size: [0.06, 0.72, 1], shade: -0.05 });
  }
  for (const x of [-0.46, 0.46]) {
    for (const z of [-0.46, 0.46]) {
      out.push({ at: [x, 0.5, z], size: [0.08, 1, 0.08], shade: -0.25 });
    }
  }
  return out;
}

/** A bench with a back panel and a shelf over it. */
function hallTree(): Part[] {
  return [
    { at: [0, 0.55, -0.44], size: [1, 0.9, 0.12], shade: -0.1 },
    { at: [0, 0.24, 0.06], size: [1, 0.08, 0.8], shade: 0.15 },
    { at: [-0.46, 0.12, 0.06], size: [0.08, 0.24, 0.8], shade: -0.2 },
    { at: [0.46, 0.12, 0.06], size: [0.08, 0.24, 0.8], shade: -0.2 },
    { at: [0, 0.96, -0.3], size: [1, 0.06, 0.4], shade: 0.15 },
  ];
}

/** A slatted bench. */
function slatBench(slats: number): Part[] {
  const out: Part[] = [];
  const depth = 0.84 / slats - 0.04;
  // Spaced across the range the slats can occupy without their own half-depth
  // hanging off either end.
  const reach = 0.5 - depth / 2;
  for (let i = 0; i < slats; i++) {
    const z = -reach + (i / (slats - 1)) * reach * 2;
    out.push({ at: [0, 0.94, z], size: [1, 0.12, depth], shade: 0.15 });
  }
  for (const x of [-0.42, 0.42]) {
    out.push({ at: [x, 0.44, 0], size: [0.1, 0.88, 0.9], shade: -0.2 });
  }
  return out;
}

/** A games table: bed, rails, six legs. */
function gamesTable(): Part[] {
  const out: Part[] = [
    { at: [0, 0.86, 0], size: [0.9, 0.12, 0.9], shade: -0.55 },
    { at: [0, 0.92, 0], size: [1, 0.1, 1], shade: -0.1 },
  ];
  for (const x of [-0.42, 0, 0.42]) {
    for (const z of [-0.4, 0.4]) {
      out.push({ at: [x, 0.43, z], size: [0.1, 0.86, 0.12], shade: -0.3 });
    }
  }
  return out;
}

/** A single round mass, for a pouf. */
function drum(): Part[] {
  return [{ at: [0, 0.5, 0], size: [1, 1, 1], shade: 0.1, round: "y" }];
}

/* ── outdoor ─────────────────────────────────────────────────────────── */

/** Teak, the same as the house's composite cladding, for outdoor frames. */
const TEAK = "#a97a41";
/** Brushed stainless, for grill lids and doors. */
const STAINLESS = "#c7c9cc";

/**
 * A teak frame on legs with a seat and back cushion. `seatTop` is the cushion's
 * top as a fraction of the height: about 14 in on a 28 in lounge piece, 18 in
 * on a 32 in dining chair, which has no arms so it can pull in to the table.
 */
function teakChair(seatTop = 0.47, arms = true): Part[] {
  const frame = seatTop - 0.27;
  const legH = frame - 0.05;
  const back = 0.86 - legH;
  const out: Part[] = [
    { at: [0, frame, 0.04], size: [1, 0.1, 0.92], color: TEAK },
    { at: [0, seatTop - 0.11, 0.08], size: [0.84, 0.22, 0.76], shade: 0.15 },
    { at: [0, legH + back / 2, -0.46], size: [1, back, 0.08], color: TEAK },
    { at: [0, (seatTop + 0.88) / 2, -0.35], size: [0.84, 0.88 - seatTop, 0.14], shade: 0.25 },
  ];
  for (const x of [-0.46, 0.46]) {
    if (arms) out.push({ at: [x, seatTop - 0.05, 0.04], size: [0.08, 0.34, 0.92], color: TEAK });
    for (const z of [-0.42, 0.44])
      out.push({ at: [x, legH / 2, z], size: [0.06, legH, 0.06], color: TEAK });
  }
  return out;
}

/** All wood, no cushion: a slat seat, slat back, and legs that run up into the back. */
function foldingChair(): Part[] {
  const out: Part[] = [
    { at: [0, 0.55, 0.04], size: [0.88, 0.04, 0.76], shade: 0.1 },
    { at: [0, 0.12, 0], size: [0.84, 0.03, 0.03], shade: -0.2 },
  ];
  for (const y of [0.72, 0.82, 0.92])
    out.push({ at: [0, y, -0.42], size: [0.88, 0.06, 0.04], shade: 0.1 });
  for (const x of [-0.45, 0.45]) {
    out.push({ at: [x, 0.5, -0.42], size: [0.06, 1, 0.05], shade: -0.15 });
    out.push({ at: [x * 0.92, 0.27, 0.42], size: [0.05, 0.54, 0.05], shade: -0.15 });
    out.push({ at: [x * 0.94, 0.52, 0], size: [0.04, 0.04, 0.84], shade: -0.15 });
  }
  return out;
}

/** Flat on legs, with its back raised at -z in three steps. */
function sunLounger(): Part[] {
  const out: Part[] = [
    { at: [0, 0.34, 0], size: [1, 0.08, 1], color: TEAK },
    { at: [0, 0.44, 0.14], size: [0.9, 0.12, 0.7], shade: 0.2 },
  ];
  for (const [z, h] of [
    [-0.25, 0.18],
    [-0.34, 0.34],
    [-0.43, 0.52],
  ] as const) {
    out.push({ at: [0, 0.38 + h / 2, z], size: [0.9, h, 0.1], shade: 0.2 });
  }
  for (const x of [-0.44, 0.44]) {
    for (const z of [-0.44, 0.44])
      out.push({ at: [x, 0.15, z], size: [0.08, 0.3, 0.04], color: TEAK });
  }
  return out;
}

/** Cart, side shelves and a round stainless lid. */
function gasGrill(): Part[] {
  const out: Part[] = [
    { at: [0, 0.31, 0], size: [0.62, 0.54, 0.8], shade: -0.1 },
    { at: [0, 0.31, 0.41], size: [0.56, 0.46, 0.02], color: STAINLESS },
    { at: [0, 0.68, 0], size: [0.62, 0.2, 0.84], shade: -0.2 },
    { at: [0, 0.86, -0.02], size: [0.6, 0.26, 0.8], round: "x", color: STAINLESS },
    { at: [0, 0.83, 0.46], size: [0.4, 0.03, 0.04], round: "x", shade: -0.4 },
    { at: [0, 0.02, 0], size: [0.62, 0.04, 0.8], shade: -0.4 },
  ];
  for (const x of [-0.42, 0.42])
    out.push({ at: [x, 0.66, 0], size: [0.16, 0.04, 0.8], shade: 0.1 });
  return out;
}

/** A stone counter at 36 in with a built-in grill and its hood above it. */
function grillIsland(_size: Footprint, heightFt: number): Part[] {
  const counter = 3 / heightFt;
  return [
    { at: [0, (counter - 0.06) / 2, -0.02], size: [1, counter - 0.06, 0.96], shade: -0.05 },
    { at: [0, counter - 0.03, 0], size: [1, 0.06, 1], color: QUARTZITE },
    {
      at: [-0.12, counter + (1 - counter) / 2, -0.02],
      size: [0.36, 1 - counter, 0.7],
      round: "x",
      color: STAINLESS,
    },
    { at: [-0.12, counter * 0.5, 0.48], size: [0.34, counter * 0.6, 0.04], color: STAINLESS },
    { at: [0.3, counter * 0.5, 0.48], size: [0.3, counter * 0.6, 0.04], shade: 0.1 },
  ];
}

/** A low concrete block with a slab top. */
function plinthTable(): Part[] {
  return [
    { at: [0, 0.9, 0], size: [1, 0.2, 1], shade: 0.1 },
    { at: [0, 0.4, 0], size: [0.86, 0.8, 0.86], shade: -0.08 },
  ];
}

/** A low table with a burner of fire glass and a flame. */
function fireTable(): Part[] {
  return [
    { at: [0, 0.42, 0], size: [0.94, 0.84, 0.94], shade: -0.05 },
    { at: [0, 0.88, 0], size: [1, 0.12, 1], shade: 0.15 },
    { at: [0, 0.94, 0], size: [0.5, 0.02, 0.3], color: "#3b6e8f" },
    { at: [0, 0.97, 0], size: [0.4, 0.06, 0.16], round: "blob", color: "#f08a24" },
  ];
}

/** Weighted base to one side, a mast, and the canopy over the middle. */
function cantileverUmbrella(): Part[] {
  return [
    { at: [-0.4, 0.02, 0], size: [0.2, 0.04, 0.2], shade: -0.5 },
    { at: [-0.44, 0.45, 0], size: [0.02, 0.86, 0.02], round: "y", color: "#3a3d40" },
    { at: [-0.22, 0.88, 0], size: [0.44, 0.02, 0.02], round: "x", color: "#3a3d40" },
    { at: [0, 0.92, 0], size: [1, 0.16, 1], round: "blob" },
  ];
}

/** A tall concrete planter with a plant in it. */
function planter(): Part[] {
  return [
    { at: [0, 0.3, 0], size: [1, 0.6, 1] },
    { at: [0, 0.8, 0], size: [0.9, 0.4, 0.9], round: "blob", color: "#5f7d4e" },
  ];
}

/** A square shell with water inset in its top. */
function hotTub(): Part[] {
  return [
    { at: [0, 0.48, 0], size: [1, 0.96, 1], shade: -0.1 },
    { at: [0, 0.98, 0], size: [0.84, 0.04, 0.84], color: "#7fb6c9" },
  ];
}

/*
 * ── Plants ───────────────────────────────────────────────────────────────
 *
 * Foliage is overlapping blobs, for the reason the bean bag is: ellipsoids
 * merge into one soft mass where stacked discs read as a tiered cake. Each
 * plant keeps to five blobs or fewer — a blob is ~200 triangles, and a
 * house full of plants should not cost more than its furniture.
 *
 * The piece's own color is the foliage, so the plan reads green; pots, bark
 * and flowers are other materials and carry absolute colors.
 */
const BARK = "#5a4636";
const ASPEN_BARK = "#e8e4da";
const TERRACOTTA = "#b5653e";
const CERAMIC = "#e6e2da";
const BLACK_POT = "#2f3133";
const CONCRETE = "#9d9891";

/** A round pot from the floor up to `top`, `wide` across. */
const pot = (top: number, wide: number, color: string): Part => ({
  at: [0, top / 2, 0],
  size: [wide, top, wide],
  round: "y",
  color,
});

/** Big glossy leaves stacked up a single trunk. */
function fiddleLeafFig(): Part[] {
  return [
    pot(0.2, 0.6, CERAMIC),
    { at: [0, 0.45, 0], size: [0.06, 0.5, 0.06], round: "y", color: BARK },
    { at: [0, 0.62, 0.1], size: [0.7, 0.3, 0.6], round: "blob" },
    { at: [-0.1, 0.78, -0.1], size: [0.8, 0.3, 0.7], round: "blob", shade: -0.06 },
    { at: [0.12, 0.92, 0.05], size: [0.6, 0.16, 0.55], round: "blob", shade: 0.05 },
  ];
}

/** A wide, low spread of split leaves from a short pot. */
function monstera(): Part[] {
  return [
    pot(0.3, 0.45, BLACK_POT),
    { at: [-0.2, 0.6, 0], size: [0.6, 0.5, 0.7], round: "blob" },
    { at: [0.2, 0.62, 0.1], size: [0.6, 0.5, 0.6], round: "blob", shade: -0.06 },
    { at: [0, 0.78, -0.15], size: [0.6, 0.42, 0.5], round: "blob", shade: 0.05 },
  ];
}

/** Upright blades of different heights. */
function snakePlant(): Part[] {
  const blade = (x: number, z: number, h: number, shade: number): Part => ({
    at: [x, 0.3 + h / 2, z],
    size: [0.14, h, 0.08],
    shade,
  });
  return [
    pot(0.3, 0.9, CONCRETE),
    blade(-0.22, 0.05, 0.55, 0),
    blade(0, -0.15, 0.7, -0.08),
    blade(0.2, 0.1, 0.5, 0.06),
    blade(0.05, 0.2, 0.62, -0.04),
    blade(-0.05, 0.02, 0.45, 0.1),
  ];
}

/** Tall paddle leaves held up on stems. */
function birdOfParadise(): Part[] {
  return [
    pot(0.16, 0.5, CERAMIC),
    { at: [-0.08, 0.4, 0], size: [0.04, 0.5, 0.04], round: "y", shade: -0.15 },
    { at: [0.1, 0.42, 0.05], size: [0.04, 0.52, 0.04], round: "y", shade: -0.15 },
    { at: [-0.2, 0.72, -0.05], size: [0.5, 0.36, 0.22], round: "blob" },
    { at: [0.2, 0.78, 0.1], size: [0.5, 0.36, 0.22], round: "blob", shade: -0.05 },
    { at: [0, 0.88, -0.1], size: [0.26, 0.24, 0.5], round: "blob", shade: 0.05 },
  ];
}

/** A small potted tree: bare trunk, airy silver-green crown. */
function pottedOlive(): Part[] {
  return [
    pot(0.22, 0.55, TERRACOTTA),
    { at: [0, 0.4, 0], size: [0.06, 0.4, 0.06], round: "y", color: BARK },
    { at: [-0.12, 0.72, 0], size: [0.6, 0.3, 0.6], round: "blob" },
    { at: [0.15, 0.8, 0.05], size: [0.55, 0.3, 0.55], round: "blob", shade: 0.06 },
    { at: [0, 0.88, -0.1], size: [0.5, 0.24, 0.5], round: "blob", shade: -0.05 },
  ];
}

/** Fronds arching out on four sides from a central stem. */
function kentiaPalm(): Part[] {
  return [
    pot(0.16, 0.4, BLACK_POT),
    { at: [0, 0.48, 0], size: [0.05, 0.64, 0.05], round: "y", shade: -0.2 },
    { at: [-0.28, 0.8, 0], size: [0.44, 0.12, 0.2], round: "blob" },
    { at: [0.28, 0.82, 0], size: [0.44, 0.12, 0.2], round: "blob", shade: -0.05 },
    { at: [0, 0.86, -0.28], size: [0.2, 0.12, 0.44], round: "blob", shade: 0.04 },
    { at: [0, 0.78, 0.28], size: [0.2, 0.12, 0.44], round: "blob", shade: -0.08 },
    { at: [0, 0.94, 0], size: [0.3, 0.12, 0.3], round: "blob", shade: 0.06 },
  ];
}

/** A dark mound with white flowers standing above it. */
function peaceLily(): Part[] {
  return [
    pot(0.3, 0.7, CERAMIC),
    { at: [0, 0.62, 0], size: [0.95, 0.6, 0.95], round: "blob" },
    { at: [0.15, 0.92, 0.05], size: [0.12, 0.16, 0.08], round: "blob", color: "#f4f1e8" },
    { at: [-0.12, 0.88, -0.1], size: [0.12, 0.16, 0.08], round: "blob", color: "#f4f1e8" },
  ];
}

/** A shallow bowl of rosettes, for a table or a sill. */
function succulentBowl(): Part[] {
  return [
    { at: [0, 0.25, 0], size: [1, 0.5, 1], round: "y", color: CONCRETE },
    { at: [-0.2, 0.65, 0], size: [0.45, 0.4, 0.45], round: "blob" },
    { at: [0.2, 0.62, 0.1], size: [0.4, 0.35, 0.4], round: "blob", color: "#9aa86a" },
    { at: [0, 0.7, -0.2], size: [0.35, 0.4, 0.35], round: "blob", shade: -0.1 },
  ];
}

/**
 * Hanging from the ceiling, so it occupies only the top of its height.
 *
 * The height is floor-to-hook: set it to the ceiling and the plant hangs
 * where it would. Everything below the trailing stems stays clear, which is
 * the point of hanging a plant — the floor and the counter stay usable.
 */
function hangingPothos(): Part[] {
  return [
    { at: [0, 0.89, 0], size: [0.02, 0.22, 0.02], round: "y", color: BLACK_POT },
    { at: [0, 0.72, 0], size: [0.5, 0.1, 0.5], round: "y", color: CERAMIC },
    { at: [0, 0.78, 0], size: [0.7, 0.08, 0.7], round: "blob" },
    { at: [-0.25, 0.6, 0], size: [0.18, 0.28, 0.18], round: "blob", shade: -0.05 },
    { at: [0.25, 0.57, 0.1], size: [0.18, 0.34, 0.18], round: "blob", shade: 0.05 },
    { at: [0.05, 0.62, -0.25], size: [0.18, 0.24, 0.18], round: "blob", shade: -0.08 },
  ];
}

/** A basket fern: a wide, drooping ball under a woven basket. */
function hangingFern(): Part[] {
  return [
    { at: [0, 0.89, 0], size: [0.02, 0.22, 0.02], round: "y", color: BLACK_POT },
    { at: [0, 0.73, 0], size: [0.55, 0.1, 0.55], round: "y", color: "#a07c4f" },
    { at: [0, 0.68, 0], size: [1, 0.24, 1], round: "blob" },
  ];
}

/** A tree: trunk to the crown, then the crown as a few overlapping masses. */
function tree(trunk: { w: number; top: number; color: string }, crown: Part[]): Part[] {
  return [
    {
      at: [0, trunk.top / 2, 0],
      size: [trunk.w, trunk.top, trunk.w],
      round: "y",
      color: trunk.color,
    },
    ...crown,
  ];
}

const aspen = (): Part[] =>
  tree({ w: 0.05, top: 0.72, color: ASPEN_BARK }, [
    { at: [-0.1, 0.56, 0.1], size: [0.5, 0.2, 0.5], round: "blob", shade: -0.06 },
    { at: [0, 0.68, 0], size: [0.7, 0.36, 0.7], round: "blob" },
    { at: [0.05, 0.86, -0.05], size: [0.55, 0.28, 0.55], round: "blob", shade: 0.06 },
  ]);

const shadeTree = (): Part[] =>
  tree({ w: 0.06, top: 0.5, color: BARK }, [
    { at: [0, 0.62, 0], size: [0.9, 0.45, 0.9], round: "blob" },
    { at: [-0.15, 0.8, 0.1], size: [0.6, 0.38, 0.6], round: "blob", shade: 0.05 },
    { at: [0.2, 0.78, -0.15], size: [0.55, 0.36, 0.55], round: "blob", shade: -0.06 },
    { at: [0, 0.9, 0], size: [0.5, 0.2, 0.5], round: "blob", shade: 0.08 },
  ]);

/** Low, wide and layered; the trunk splits near the ground. */
function japaneseMaple(): Part[] {
  return [
    { at: [-0.05, 0.2, 0], size: [0.05, 0.4, 0.05], round: "y", color: BARK },
    { at: [0.06, 0.22, 0.03], size: [0.05, 0.44, 0.05], round: "y", color: BARK },
    { at: [0, 0.58, 0], size: [1, 0.36, 0.9], round: "blob" },
    { at: [0.1, 0.78, 0.05], size: [0.7, 0.3, 0.7], round: "blob", shade: 0.06 },
    { at: [-0.15, 0.86, -0.1], size: [0.5, 0.28, 0.5], round: "blob", shade: -0.06 },
  ];
}

/** A narrow column of evergreen, foliage to the ground. */
function arborvitae(): Part[] {
  return [
    { at: [0, 0.3, 0], size: [1, 0.6, 1], round: "blob" },
    { at: [0, 0.62, 0], size: [0.85, 0.5, 0.85], round: "blob", shade: 0.05 },
    { at: [0, 0.88, 0], size: [0.5, 0.24, 0.5], round: "blob", shade: 0.08 },
  ];
}

/** A clipped ball. */
function boxwood(): Part[] {
  return [
    { at: [0, 0.5, 0], size: [1, 1, 1], round: "blob" },
    { at: [0.12, 0.62, 0.1], size: [0.6, 0.6, 0.6], round: "blob", shade: 0.06 },
  ];
}

/** A leafy mound with flower heads sitting on top. */
function hydrangea(): Part[] {
  const head = (x: number, y: number, z: number): Part => ({
    at: [x, y, z],
    size: [0.28, 0.2, 0.28],
    round: "blob",
    color: "#aab6dc",
  });
  return [
    { at: [0, 0.45, 0], size: [1, 0.9, 1], round: "blob" },
    head(-0.2, 0.85, 0.15),
    head(0.22, 0.8, -0.1),
    head(0, 0.9, -0.25),
    head(0.1, 0.86, 0.28),
  ];
}

/** A grass clump: green at the base, pale plumes above. */
function ornamentalGrass(): Part[] {
  const PLUME = "#c9b98a";
  return [
    { at: [0, 0.35, 0], size: [0.7, 0.7, 0.7], round: "blob" },
    { at: [-0.2, 0.7, 0], size: [0.2, 0.6, 0.25], round: "blob", color: PLUME },
    { at: [0.2, 0.72, 0.05], size: [0.2, 0.56, 0.25], round: "blob", color: PLUME },
    { at: [0, 0.75, -0.2], size: [0.25, 0.5, 0.2], round: "blob", color: PLUME },
    { at: [0.05, 0.78, 0.2], size: [0.22, 0.44, 0.2], round: "blob", color: PLUME },
  ];
}

/**
 * A climbing vine on a trellis, set against a wall.
 *
 * The trellis is at the back (-z) like a headboard, so dropped at rotation 0
 * it faces into the room with its back to the wall.
 */
function vineTrellis(): Part[] {
  const METAL = "#2f3133";
  return [
    { at: [0, 0.1, 0], size: [1, 0.2, 1], color: CONCRETE },
    { at: [-0.46, 0.6, -0.35], size: [0.04, 0.8, 0.1], color: METAL },
    { at: [0.46, 0.6, -0.35], size: [0.04, 0.8, 0.1], color: METAL },
    { at: [0, 0.98, -0.35], size: [0.96, 0.04, 0.1], color: METAL },
    { at: [-0.2, 0.5, -0.1], size: [0.5, 0.4, 0.6], round: "blob" },
    { at: [0.2, 0.72, -0.1], size: [0.5, 0.4, 0.6], round: "blob", shade: 0.06 },
    { at: [-0.1, 0.86, -0.15], size: [0.6, 0.24, 0.5], round: "blob", shade: -0.06 },
  ];
}

/** A cedar raised bed with three rows of planting. */
function raisedBed(): Part[] {
  const CEDAR = "#a97a41";
  const row = (x: number, shade: number): Part => ({
    at: [x, 0.8, 0],
    size: [0.3, 0.4, 0.86],
    round: "blob",
    shade,
  });
  return [
    { at: [0, 0.35, 0], size: [1, 0.7, 1], color: CEDAR },
    { at: [0, 0.69, 0], size: [0.92, 0.02, 0.92], color: "#4a3a2c" },
    row(-0.3, 0),
    row(0, 0.06),
    row(0.3, -0.06),
  ];
}

/**
 * Which recipe each kind uses.
 *
 * Grouped deliberately: the sofa and the loveseat differ only in the size the
 * catalogue gives them, so they share a recipe and cannot drift. A kind absent
 * from this table falls back to a plain box, which is the right answer for a
 * rug and an honest placeholder for anything new.
 */
const RECIPES: Record<string, (size: Footprint, heightFt: number) => Part[]> = {
  "bed-king": () => bed(2),
  "bed-cal-king": () => bed(2),
  "bed-queen": () => bed(2),
  "bed-full": () => bed(2),
  "bed-twin": () => bed(1),
  bunk,
  crib,
  nightstand: () => caseGoods(2),
  dresser: () => caseGoods(3),
  chest: () => caseGoods(5),
  "changing-table": () => caseGoods(2),
  wardrobe: () => caseGoods(2),
  sideboard: () => caseGoods(3),
  "media-console": () => caseGoods(2),
  console: () => table(0.1, 0.05, true),
  bookcase: () => shelving(5),

  sofa: () => seating(true),
  "sofa-96": () => seating(true),
  loveseat: () => seating(true),
  sectional: (size) => sectional(size, false),
  "sectional-r": (size) => sectional(size, true),
  chaise: () => seating(true, 0.6),
  beanbag,
  hammock: (size) => hammock(size),
  armchair: () => seating(true),
  "accent-chair": () => seating(true, 0.86),
  "dining-chair": () => seating(false, 0.62),
  "bar-stool": () => pedestal(),
  pouf: drum,

  "coffee-table": () => table(0.09),
  "side-table": () => table(0.1, 0.06),
  "dining-4": () => table(0.08, 0.05, true),
  "dining-6": () => table(0.08, 0.05, true),
  "dining-8": () => table(0.08, 0.05, true),
  "dining-10": () => table(0.08, 0.05, true),
  desk: () => table(0.08, 0.05, true),
  bench: () => table(0.14, 0.07),
  "dining-bench": () => table(0.14, 0.07),
  "dining-round": () => pedestal(),
  "sauna-bench": () => slatBench(4),
  "hall-tree": hallTree,

  fridge: () => appliance(2),
  "wine-fridge": () => appliance(1),
  dishwasher: () => appliance(1),
  range: () => appliance(1),
  "double-oven": () => appliance(2),
  washer: () => appliance(1, "port"),
  dryer: () => appliance(1, "port"),
  "stacked-wd": () => appliance(2, "port"),
  island: counter,
  peninsula: counter,
  "cabinet-base": baseRun,
  "cabinet-wall": wallRun,
  "cabinet-tall": tallRun,

  "vanity-48": () => vanity(1),
  "vanity-72": () => vanity(2),
  tub,
  shower,
  toilet,

  "tv-65": television,
  "floor-lamp": lamp,
  "piano-upright": pianoUpright,
  "piano-grand": pianoGrand,
  treadmill,
  bike,
  "pool-table": gamesTable,
  "ping-pong": gamesTable,

  "car-model-y": () => car(),
  "car-sedan": () => car(),
  "car-pilot-2008": () => car(),
  "car-4runner-2018": () => car(),
  "car-pickup": () => car(true),

  "out-grill": gasGrill,
  "out-grill-island": grillIsland,
  "out-sofa": () => teakChair(),
  "out-lounge-chair": () => teakChair(),
  "out-sun-lounger": sunLounger,
  "out-coffee-table": plinthTable,
  "out-side-table": drum,
  "out-fire-table": fireTable,
  "out-dining-6": () => table(0.06, 0.04),
  "out-dining-chair": () => teakChair(0.56, false),
  "out-folding-chair": foldingChair,
  "out-umbrella": cantileverUmbrella,
  "out-planter": planter,
  "out-hot-tub": hotTub,

  "plant-fiddle-leaf": fiddleLeafFig,
  "plant-monstera": monstera,
  "plant-snake": snakePlant,
  "plant-bird-of-paradise": birdOfParadise,
  "plant-olive": pottedOlive,
  "plant-palm": kentiaPalm,
  "plant-peace-lily": peaceLily,
  "plant-succulents": succulentBowl,
  "plant-hanging-pothos": hangingPothos,
  "plant-hanging-fern": hangingFern,
  "garden-aspen": aspen,
  "garden-shade-tree": shadeTree,
  "garden-japanese-maple": japaneseMaple,
  "garden-arborvitae": arborvitae,
  "garden-boxwood": boxwood,
  "garden-hydrangea": hydrangea,
  "garden-grass": ornamentalGrass,
  "garden-vine-trellis": vineTrellis,
  "garden-raised-bed": raisedBed,
};

/** The unit box, for anything without a recipe. */
export const PLAIN_BOX: Part[] = [{ at: [0, 0.5, 0], size: [1, 1, 1] }];

/**
 * Parts for a kind, or a plain box if it has no recipe.
 *
 * The footprint is passed in because a shape may legitimately depend on its
 * proportions — the L-sectional does, since both its arms have to be a real
 * seat deep. The height is passed for the same reason, and cabinetry is why:
 * a toe kick and a wall cabinet's 54 in clearance are real inches, not
 * fractions, so those recipes have to know what the fractions are OF.
 */
export function partsFor(kind: string, size: Footprint, heightFt: number): Part[] {
  const recipe = RECIPES[kind];
  return recipe ? recipe(size, heightFt) : PLAIN_BOX;
}

/** Kinds with a recipe of their own, for the tests and the catalogue audit. */
export const SHAPED_KINDS = Object.keys(RECIPES);
