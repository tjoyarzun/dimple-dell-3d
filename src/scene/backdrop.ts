/**
 * The lot's own view, painted as a watercolour panorama.
 *
 * Drawn rather than photographed, for the same three reasons the wall finishes
 * are: the app stays self-contained, there is nothing to licence, and — the one
 * that matters here — **the photograph itself never enters the repository.** It
 * is a picture of Tommy's land with GPS in its EXIF, and this repo is a
 * searchable floor plan of an occupied home already. What crosses into the code
 * is a palette and a description of the horizon, which is all a backdrop needs.
 *
 * ## Where the colours come from
 *
 * Sampled from a construction photo taken from the lot at 19:59 in August,
 * looking north-northeast with the foundation poured (`IMG_2919.jpg`, kept
 * outside the repo). Averaged over 2% patches so a single bright pixel cannot
 * set a hue:
 *
 * | Sampled | Hex | Painted as |
 * |---|---|---|
 * | sky zenith | `#8ba2c3` | the top of the wash |
 * | sky at mid height | `#a4bcd2` | the body of it |
 * | sky at the eastern horizon | `#c3d8dc` | the pale band under the peaks |
 * | sky at the western horizon | `#ccc6a4` | the warm one opposite |
 * | Wasatch massif | `#a9aeb2` | the near ridge |
 * | ridges receding into haze | `#adaf9e` | the far ones |
 * | dry grass | `#827356` | the middle ground |
 * | scrub oak | `#6c643d` | the thickets |
 * | conifer | `#272e20` | the darkest greens |
 * | cut earth | `#b58b56` | below the horizon |
 *
 * Everything is lifted toward the light end of those samples. The photo is shot
 * into low evening sun and reads dark and olive; the app's palette is
 * deliberately bright, and a watercolour is luminous by nature — its lights are
 * the paper showing through, not pigment.
 *
 * Lifted AGAIN, and by more than the samples suggest, because the first pass
 * came out dull on screen for two compounding reasons. The values were mid-tone
 * to begin with, and the dome was being tone-mapped: an ACES curve at 1.15
 * exposure pulls a pale image toward grey and takes most of the blue out of the
 * sky with it. The curve is right for the building, which is lit; it is wrong
 * for a painting, whose values are already final. So the dome now renders
 * untone-mapped (`toneMapped: false` in Scene.tsx).
 *
 * The palette that goes with that is MORE SATURATED, not brighter — which was
 * the second thing to get wrong. Lifting the values further with the curve gone
 * took the warm western sky to near-white cream and made the whole thing paler
 * than before. "Dull" is a want of colour, not of light: the sky is a proper
 * blue now, the middle ground carries some green-gold rather than one beige,
 * and the values sit where the photograph put them.
 *
 * ## Why an equirectangular panorama
 *
 * Because then the mountains are in the right PLACE. An equirectangular image
 * is addressed by direction, `u = atan2(z, x) / 2π + 0.5`, so the middle of it
 * is +X — and +X is east in this model's world space, since `planToWorldXZ`
 * maps plan north to −Z. The Wasatch front is east of Dimple Dell, so painting
 * the massif at the middle of the canvas puts it east of the house, and it
 * stays there as the camera orbits. A flat backdrop would swing around with the
 * view and read as wallpaper.
 *
 * ⚠️ This texture is NOT usable as `scene.background` directly. three only
 * skyboxes a cube texture; an equirectangular one falls through to a flat
 * screen-space quad, which ignores direction entirely and squashes the whole
 * 360° across the viewport. It fails quietly — a stretched picture, no error.
 * `Backdrop` in Scene.tsx renders this into a cube once, at mount, and that
 * conversion is what makes any of the above true.
 *
 * ## What it is not
 *
 * The warm glow sits in the west because that is where the sun was in the
 * photograph, and it does NOT follow the sun slider — the texture is baked
 * once. Redrawing a 2048 x 1024 canvas per frame to chase a slider is not worth
 * it, and the glow is gentle enough that the mismatch reads as haze.
 */
import * as THREE from "three";

/** 2:1, as an equirectangular panorama must be. */
const WIDTH = 2048;
const HEIGHT = 1024;

/** Fraction of the height the horizon sits at. Half is the true eye level. */
const HORIZON = 0.5;

/**
 * How much v one degree of elevation is worth.
 *
 * An equirectangular image maps its vertical axis linearly to latitude, so its
 * full height is 180° and one degree is 1/180 of it. Every height below is
 * written in DEGREES for that reason, and the reason is not tidiness:
 *
 * The first pass wrote them as fractions of the canvas, chosen by eye, and
 * painted the Wasatch **28.8° tall** — nearly three times the real range, which
 * from this lot subtends 10.4° (Lone Peak at 11,253 ft, the valley at ~4,500,
 * about seven miles out). The scrub oak came out at 9.4°, as tall as the whole
 * mountain front. Nothing looked wrong in isolation; the proportions were
 * simply never checked against the place.
 */
const V_PER_DEG = 1 / 180;
const deg = (d: number): number => d * V_PER_DEG;

/*
 * Lifted from the photo's samples, with the sky kept SATURATED.
 *
 * That last part is the difference between a mountain and nothing. The first
 * attempt desaturated the low sky toward grey and the massif then sat within
 * three values of it — the fill was there and invisible. In the photograph the
 * separation is not lightness at all: the sky is blue (#a1c2e1) and the rock is
 * neutral (#a9aeb2) at almost the same value, and hue alone does the work.
 */
const PALETTE = {
  zenith: "#6fa8e0",
  skyMid: "#93c4ec",
  skyPale: "#c4dfef",
  skyLow: "#dcebf2",
  skyWarm: "#f0dcaa",
  massif: "#9fadb6",
  massifLit: "#cfd0c6",
  ridgeFar: "#bcc4c0",
  ridgeFarthest: "#ccd5d5",
  grass: "#b0a273",
  grassLit: "#cdbf8e",
  scrub: "#9c9a68",
  oak: "#7c7c52",
  conifer: "#46543c",
  earth: "#c0ad8c",
  earthDeep: "#a4926f",
} as const;

/** Deterministic noise, so the backdrop is the same every reload. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A wet wash: soft overlapping blooms of one colour.
 *
 * What makes a watercolour sky read as watercolour rather than as a gradient is
 * that the pigment settles unevenly — blooms with soft centres and no edge at
 * all. Radial gradients at low alpha, many of them, do that convincingly.
 */
function wash(
  ctx: CanvasRenderingContext2D,
  colour: string,
  count: number,
  band: [number, number],
  radius: [number, number],
  alpha: number,
  seed: number,
): void {
  const rnd = rng(seed);
  for (let i = 0; i < count; i++) {
    const x = rnd() * WIDTH;
    const y = (band[0] + rnd() * (band[1] - band[0])) * HEIGHT;
    const r = (radius[0] + rnd() * (radius[1] - radius[0])) * HEIGHT;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, colour);
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.globalAlpha = alpha * (0.5 + rnd() * 0.5);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

/**
 * Wrapped value noise across the panorama, 0..1.
 *
 * `steps` control points with cosine interpolation between them, and the last
 * wraps to the first — which it must, or the seam at due west gets a crease.
 */
export function noise(steps: number, seed: number): (u: number) => number {
  const rnd = rng(seed);
  const pts = Array.from({ length: steps }, () => rnd());
  return (u: number) => {
    const x = ((u % 1) + 1) % 1;
    const f = x * steps;
    const i = Math.floor(f);
    const t = f - i;
    const a = pts[i % steps]!;
    const b = pts[(i + 1) % steps]!;
    // Cosine rather than linear: linear leaves visible kinks at every control
    // point, and a mountain made of kinks reads as a sawtooth.
    const w = (1 - Math.cos(t * Math.PI)) / 2;
    return a + (b - a) * w;
  };
}

/**
 * A horizon line as summed octaves of that noise.
 *
 * The first attempt summed a handful of wide cosine bumps, and the result was
 * one smooth dome — the Wasatch is not a dome. Octaves give a range: the low
 * ones make shoulders and saddles, the high ones the crags along the top, and
 * the ratio between them is what separates a mountain from a hill.
 */
export function fbm(
  octaves: { steps: number; weight: number; seed: number }[],
): (u: number) => number {
  const layers = octaves.map((o) => ({ n: noise(o.steps, o.seed), weight: o.weight }));
  const total = octaves.reduce((sum, o) => sum + o.weight, 0);
  return (u: number) => layers.reduce((sum, l) => sum + l.n(u) * l.weight, 0) / total;
}

/**
 * Fill everything below a horizon line, and rim its top edge.
 *
 * The rim is the watercolour part: a wash dries with its pigment pushed to the
 * edge, so a ridge carries a crisp darker line on top and pales downward. An
 * airbrushed gradient does the opposite, and looks like it.
 */
function band(
  ctx: CanvasRenderingContext2D,
  heightAt: (u: number) => number,
  fill: string | CanvasGradient,
  edge: string | null,
  edgeWidth = 2.5,
): void {
  const step = 4;
  const top: [number, number][] = [];
  for (let x = 0; x <= WIDTH; x += step) {
    top.push([x, (HORIZON - heightAt(x / WIDTH)) * HEIGHT]);
  }

  ctx.beginPath();
  ctx.moveTo(0, HEIGHT);
  for (const [x, y] of top) ctx.lineTo(x, y);
  ctx.lineTo(WIDTH, HEIGHT);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();

  if (edge) {
    ctx.beginPath();
    ctx.moveTo(top[0]![0], top[0]![1]);
    for (const [x, y] of top) ctx.lineTo(x, y);
    ctx.strokeStyle = edge;
    ctx.lineWidth = edgeWidth;
    ctx.stroke();
  }
}

/**
 * Clip everything drawn by `inside` to the region below a horizon line.
 *
 * Needed because a `wash` is scattered across the full width by construction,
 * and the light on a mountain's upper faces must fall ON the mountain. Without
 * this, the massif's sunlit wash laid sixteen warm-grey discs across the whole
 * 360° of sky — including due west, where there is no mountain at all — and
 * they read as smudges of dirt on the paper rather than as light on rock. It
 * was the single worst thing in the painting and it was invisible in the code:
 * a plausible call to a plausible helper, in the right place, doing the right
 * thing to the wrong area.
 */
function clipBelow(
  ctx: CanvasRenderingContext2D,
  heightAt: (u: number) => number,
  inside: () => void,
): void {
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(0, HEIGHT);
  for (let x = 0; x <= WIDTH; x += 4) {
    ctx.lineTo(x, (HORIZON - heightAt(x / WIDTH)) * HEIGHT);
  }
  ctx.lineTo(WIDTH, HEIGHT);
  ctx.closePath();
  ctx.clip();
  inside();
  ctx.restore();
}

/**
 * The range's envelope: tall in the east, shouldering away to the north.
 *
 * Asymmetric on purpose. From this lot the Wasatch rises steeply to the
 * east-southeast and the ridges run away north, falling and hazing as they go,
 * which is what the photograph shows. A symmetric range would read as scenery
 * rather than as this place.
 */
export function massifEnvelope(u: number): number {
  // Distance east, wrapped, signed so north and south differ.
  let d = u - 0.5;
  if (d > 0.5) d -= 1;
  if (d < -0.5) d += 1;
  const reach = d > 0 ? 0.36 : 0.17; // long shoulder north, short fall south
  const t = Math.min(1, Math.abs(d) / reach);
  // A PLATEAU, not a bell. Raised to 1.6 this was a dome, and the Wasatch is
  // not a dome — a range has a broad jagged top and steep ends.
  return Math.min(1, Math.cos((t * Math.PI) / 2) ** 0.55);
}

function paint(ctx: CanvasRenderingContext2D): void {
  /*
   * The sky, kept LIGHT.
   *
   * The first pass laid a blue wash over a blue gradient and came out murky.
   * Watercolour is luminous because its lights are the paper, not pigment — so
   * the gradient is pale, and the washes over it are few and weak.
   */
  const sky = ctx.createLinearGradient(0, 0, 0, HORIZON * HEIGHT);
  sky.addColorStop(0, PALETTE.zenith);
  sky.addColorStop(0.5, PALETTE.skyMid);
  sky.addColorStop(0.88, PALETTE.skyPale);
  sky.addColorStop(1, PALETTE.skyLow);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, WIDTH, HORIZON * HEIGHT);

  /*
   * Pigment settling, and almost nothing of it.
   *
   * At 0.10 these read as dirty grey cloud rather than as a wash. A watercolour
   * sky is mostly untouched paper; the marks are what you notice only after the
   * fact.
   */
  wash(ctx, PALETTE.skyMid, 8, [0.0, 0.2], [0.16, 0.34], 0.025, 17);
  // Haze gathering at the horizon, which is what sells distance. Wide and
  // weak: at 0.18 with a tight radius each bloom read as a disc.
  wash(ctx, "#dfeae6", 20, [0.4, 0.5], [0.09, 0.2], 0.07, 11);

  /*
   * The warm horizon, strongest in the WEST.
   *
   * u = 0.5 is east, so west is the seam — drawn at both edges and just past
   * them, so the glow crosses it without a join. Painting it once in the middle
   * would put the sunset behind the mountains.
   */
  for (const cx of [-0.06, 0.94, 1.06]) {
    const g = ctx.createRadialGradient(
      cx * WIDTH,
      HORIZON * HEIGHT,
      0,
      cx * WIDTH,
      HORIZON * HEIGHT,
      0.3 * WIDTH,
    );
    g.addColorStop(0, PALETTE.skyWarm);
    g.addColorStop(0.55, "rgba(230,220,192,0.35)");
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.globalAlpha = 0.8;
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, WIDTH, HORIZON * HEIGHT);
  }
  ctx.globalAlpha = 1;

  /*
   * Three ranges, palest first, each hazier than the one in front.
   *
   * Aerial perspective is the whole reason a range reads as deep rather than
   * as a cutout, and on this site it is dramatic: the far ridges in the
   * photograph are barely darker than the sky behind them.
   */
  const crags = fbm([
    { steps: 7, weight: 1, seed: 61 },
    { steps: 17, weight: 0.6, seed: 67 },
    { steps: 41, weight: 0.34, seed: 71 },
    { steps: 97, weight: 0.16, seed: 73 },
    { steps: 190, weight: 0.07, seed: 79 },
  ]);
  const farCrags = fbm([
    { steps: 5, weight: 1, seed: 83 },
    { steps: 13, weight: 0.5, seed: 89 },
    { steps: 31, weight: 0.2, seed: 97 },
  ]);

  // Furthest: a pale suggestion, low and wide.
  band(
    ctx,
    (u) => (deg(2.2) + deg(2.8) * farCrags(u)) * (0.3 + 0.7 * massifEnvelope(u)),
    PALETTE.ridgeFarthest,
    null,
  );
  // Middle: hazy grey-green, the ridges receding north.
  band(
    ctx,
    (u) => (deg(2.6) + deg(4.0) * farCrags(u + 0.3)) * (0.28 + 0.72 * massifEnvelope(u)),
    PALETTE.ridgeFar,
    "rgba(158,161,150,0.47)",
    2,
  );
  /*
   * The massif: the envelope shapes the BASE, and the crags are added on top.
   *
   * Multiplying the whole height by the envelope — the obvious way — scaled the
   * detail down toward the ends along with everything else, which flattened the
   * crags away and left a smooth dome again.
   */
  // Peaks at about 10.5 degrees, against the range's measured 10.4. Named
  // because the sunlit wash below has to be clipped to this same silhouette.
  const massifTop = (u: number): number =>
    massifEnvelope(u) * (deg(3.4) + deg(6.4) * crags(u)) + deg(0.7) * crags(u * 3 + 0.2);
  band(ctx, massifTop, PALETTE.massif, "rgba(108,113,114,0.8)", 2.5);
  /*
   * Evening light catching the upper faces, from the west — ON the rock.
   *
   * Clipped to the silhouette, and at a much lower alpha than the 0.42 that
   * first shipped. Light on a distant range is a shift in value, not a set of
   * highlights: at 0.42 each bloom kept its own edge and the range looked
   * blotchy even where the blooms landed correctly.
   */
  clipBelow(ctx, massifTop, () => {
    wash(ctx, PALETTE.massifLit, 22, [0.4, 0.475], [0.015, 0.045], 0.16, 31);
  });

  /*
   * Haze at the FEET of the range.
   *
   * Aerial perspective, and the thing the photograph shows most plainly: the
   * mountains' bases dissolve into pale sky rather than meeting the ground.
   * Also softens where the range runs into the scrub country in front of it.
   */
  /*
   * Four degrees, not six, and thinner.
   *
   * The range only stands 10.5° tall, so six degrees of haze at 0.62 was
   * bleaching well over half its body — the mountains came out as a faint lump
   * with no mass under the ridgeline. Aerial perspective dissolves the FEET of
   * a range, not its flanks.
   */
  const hazeTop = HORIZON - deg(4);
  const haze = ctx.createLinearGradient(0, hazeTop * HEIGHT, 0, HORIZON * HEIGHT);
  haze.addColorStop(0, "rgba(195,216,220,0)");
  haze.addColorStop(0.55, "rgba(195,216,220,0.14)");
  haze.addColorStop(1, "rgba(195,216,220,0.5)");
  ctx.fillStyle = haze;
  ctx.fillRect(0, hazeTop * HEIGHT, WIDTH, deg(4) * HEIGHT);

  /*
   * The rolling scrub country between the lot and the range.
   *
   * Two bands of dry hill and one of oak. Noise again rather than rows of
   * blobs: the first attempt scattered discs along the horizon and read as a
   * dotted line, because evenly spaced marks of one size always do.
   */
  const hills = fbm([
    { steps: 6, weight: 1, seed: 101 },
    { steps: 15, weight: 0.5, seed: 103 },
    { steps: 37, weight: 0.22, seed: 107 },
  ]);
  band(ctx, (u) => deg(1.4) + deg(2.6) * hills(u), PALETTE.grassLit, "rgba(176,160,124,0.47)", 2);
  band(
    ctx,
    (u) => deg(0.8) + deg(2.1) * hills(u + 0.45),
    PALETTE.grass,
    "rgba(148,134,103,0.47)",
    2,
  );
  const scrub = fbm([
    { steps: 11, weight: 1, seed: 149 },
    { steps: 27, weight: 0.5, seed: 151 },
  ]);
  band(ctx, (u) => deg(0.7) + deg(1.9) * scrub(u), PALETTE.scrub, "rgba(146,132,100,0.43)", 2);

  /*
   * Oak, in CLUMPS.
   *
   * Gambel oak grows in discrete mounds with dry grass between, so the band is
   * noise multiplied by a coarser mask — thick in places and absent in others,
   * rather than a continuous hedge.
   */
  const oakMask = noise(17, 109);
  const oakTop = fbm([
    { steps: 23, weight: 1, seed: 113 },
    { steps: 57, weight: 0.55, seed: 127 },
  ]);
  band(
    ctx,
    (u) => deg(0.4) + deg(2.6) * oakTop(u) * (Math.max(0, oakMask(u) - 0.18) / 0.82),
    PALETTE.oak,
    "rgba(94,88,60,0.43)",
    2,
  );
  // A handful of conifers standing over the oak, as on the lot's west side.
  const firMask = noise(31, 131);
  const firTop = fbm([
    { steps: 47, weight: 1, seed: 137 },
    { steps: 120, weight: 0.6, seed: 139 },
  ]);
  band(
    ctx,
    (u) => deg(3.4) * firTop(u) * (Math.max(0, firMask(u) - 0.66) / 0.34),
    PALETTE.conifer,
    null,
  );

  /*
   * BELOW the horizon: the gully.
   *
   * This is the correction that matters most for this lot. The house looks
   * DOWNHILL over Dimple Dell — the photograph is taken over a fall of a
   * hundred-odd feet — so the scrub country is below the skyline, not on it.
   * Painted with everything crammed above the horizon, the default view showed
   * a third of the frame as bare tan between the ground pad's far edge and the
   * horizon, which is precisely the band the gully should fill.
   *
   * Drawn far to near: each band fills from the bottom of the canvas up to its
   * own edge, so a nearer band drawn later covers the one beyond it.
   */
  band(
    ctx,
    (u) => -deg(1.6) + deg(2.2) * hills(u + 0.2),
    PALETTE.grassLit,
    "rgba(176,160,124,0.4)",
    2,
  );
  band(ctx, (u) => -deg(6) + deg(3.0) * scrub(u + 0.6), PALETTE.grass, "rgba(150,136,105,0.4)", 2);
  band(
    ctx,
    (u) => -deg(11) + deg(3.4) * oakTop(u + 0.3) * (0.35 + 0.65 * oakMask(u + 0.5)),
    PALETTE.oak,
    "rgba(94,88,60,0.4)",
    2,
  );

  /*
   * And the ground under all of it.
   *
   * Mostly hidden by the site's own pad, so this only has to be right where a
   * sliver shows past it: dry earth, warm, darkening downward.
   */
  const ground = ctx.createLinearGradient(0, (HORIZON + deg(14)) * HEIGHT, 0, HEIGHT);
  ground.addColorStop(0, PALETTE.earth);
  ground.addColorStop(1, PALETTE.earthDeep);
  ctx.fillStyle = ground;
  ctx.fillRect(0, (HORIZON + deg(14)) * HEIGHT, WIDTH, HEIGHT);

  /*
   * Paper, last and over everything.
   *
   * A wash sits IN paper rather than on it, and without some tooth the whole
   * thing reads as a gradient mesh. Two scales: broad mottling, then a fine
   * speckle.
   */
  wash(ctx, "#ffffff", 46, [0.0, 0.62], [0.03, 0.1], 0.05, 47);
  const rnd = rng(53);
  ctx.globalAlpha = 0.035;
  for (let i = 0; i < 5000; i++) {
    ctx.fillStyle = rnd() > 0.5 ? "#ffffff" : "#8a8378";
    ctx.fillRect(rnd() * WIDTH, rnd() * HEIGHT, 2, 2);
  }
  ctx.globalAlpha = 1;
}

/**
 * The backdrop as an equirectangular texture, or null without a canvas.
 *
 * Returns null off the main thread so callers fall back to a flat colour rather
 * than throwing — the same contract `makeTexture` uses for the wall finishes.
 */
export function makeBackdrop(): THREE.Texture | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  paint(ctx);

  const tex = new THREE.CanvasTexture(canvas);
  /*
   * Left on the default UVMapping, and wrapped in u.
   *
   * `mapping` is only consulted for environment maps; this is used as a plain
   * `map` on a sky dome, whose own UVs are equirectangular. Wrapping in u
   * matters at the seam due west, where u passes 1 back to 0.
   */
  tex.wrapS = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
