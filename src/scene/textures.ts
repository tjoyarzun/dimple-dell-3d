/**
 * Exterior finishes, drawn to a canvas at real-world scale.
 *
 * Why procedural rather than photographs: the question these are meant to
 * answer is "does 8-inch lap siding look right on this wall", and that is a
 * question about SCALE. A photograph has its scale baked in and has to be
 * fought to match; a drawn pattern is specified in feet, so an 8" course is
 * exactly 8" on the building. It also keeps the app self-contained — no image
 * files, no licences, no bundle growth.
 *
 * How the scale actually lands. `ExtrudeGeometry` generates UVs from the shape's
 * own coordinates, which for a wall are FEET along its length and up its
 * height. So setting `repeat = 1 / patternSizeFt` makes one tile span exactly
 * that many feet of wall, with no per-wall UV work at all.
 */
import * as THREE from "three";

/** Pixels per foot in the generated bitmap. 128 keeps a 1 ft tile crisp. */
const PX_PER_FT = 128;

export interface Finish {
  id: string;
  label: string;
  /** Groups the picker. Without it 20 finishes are an undifferentiated grid. */
  family: string;
  /** Size of one tile in feet: [along the wall, up the wall]. */
  tileFt: [number, number];
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void;
  roughness: number;
  metalness: number;
  /** Shown in the palette before the texture renders. */
  swatch: string;
  /**
   * How much relief the surface has, 0 flat to 1 deep. Default `DEFAULT_RELIEF`.
   *
   * This is what makes a finish respond to the sun slider rather than looking
   * printed on. A colour map alone cannot: lap siding gets its character from
   * the shadow each course casts on the one below, and that shadow has to come
   * from the light, not from a painted line that stays put when the sun moves.
   */
  relief?: number;
  /**
   * A grayscale height field for the relief, drawn like `draw`.
   *
   * Optional because for most finishes the albedo IS the height field — a
   * drawn joint line is dark BECAUSE it is recessed — so luminance stands in
   * for depth and nothing extra needs writing. Supply this where colour and
   * depth disagree: stone veneer, whose stones vary in tone at a constant
   * plane, would otherwise get a dent per dark stone.
   */
  bump?: (ctx: CanvasRenderingContext2D, w: number, h: number) => void;
}

/** Relief for a finish that does not state one. */
const DEFAULT_RELIEF = 0.6;

/**
 * Height field from an RGBA bitmap's luminance, 0..1.
 *
 * Rec. 709 weights, because a green joint line and a blue one of the same
 * lightness should read as the same depth.
 */
export function heightFromLuminance(rgba: Uint8ClampedArray | number[]): Float32Array {
  const out = new Float32Array(rgba.length / 4);
  for (let i = 0, j = 0; i < rgba.length; i += 4, j++) {
    out[j] = (0.2126 * rgba[i]! + 0.7152 * rgba[i + 1]! + 0.0722 * rgba[i + 2]!) / 255;
  }
  return out;
}

/**
 * Tangent-space normal map from a height field, as RGBA bytes.
 *
 * Sobel gradients, WRAPPED at the edges. Wrapping is not a detail: these tiles
 * repeat every few feet, so clamping instead would draw a crease down every
 * tile boundary — dozens of them across one wall.
 */
export function normalFromHeight(
  height: Float32Array,
  w: number,
  h: number,
  strength: number,
): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(new ArrayBuffer(w * h * 4));
  const at = (x: number, y: number): number => height[((y + h) % h) * w + ((x + w) % w)] ?? 0;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx =
        at(x - 1, y - 1) +
        2 * at(x - 1, y) +
        at(x - 1, y + 1) -
        (at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1));
      const dy =
        at(x - 1, y - 1) +
        2 * at(x, y - 1) +
        at(x + 1, y - 1) -
        (at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1));
      // Y is flipped: image y grows downward, tangent space grows up.
      const nx = dx * strength;
      const ny = -dy * strength;
      const len = Math.hypot(nx, ny, 1);
      const i = (y * w + x) * 4;
      out[i] = ((nx / len) * 0.5 + 0.5) * 255;
      out[i + 1] = ((ny / len) * 0.5 + 0.5) * 255;
      out[i + 2] = (1 / len) * 0.5 * 255 + 127.5;
      out[i + 3] = 255;
    }
  }
  return out;
}

/**
 * Roughness map from the same height field, as RGBA bytes.
 *
 * Recesses are rougher than faces, which is true of nearly every real
 * assembly: mortar against stone, the shadow gap between boards, weathering
 * that collects in a joint. Without it a stone wall has one roughness value
 * across mortar and stone alike and reads as moulded plastic.
 */
export function roughnessFromHeight(
  height: Float32Array,
  base: number,
  spread: number,
): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(new ArrayBuffer(height.length * 4));

  /*
   * Normalised over the tile, because what matters is RELATIVE recess.
   *
   * The height field usually comes from the albedo's luminance, so an absolute
   * reading would make soft black paint rougher than off-white everywhere —
   * dark is not rough. Rescaling to the tile's own range asks "how recessed is
   * this pixel compared with the rest of this surface", which is the question.
   * A tile with almost no variation, like stucco, gets its base value flat.
   */
  let lo = Infinity;
  let hi = -Infinity;
  for (const v of height) {
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  const range = hi - lo;
  const flat = range < 0.05;

  for (let j = 0; j < height.length; j++) {
    const rel = flat ? 1 : (height[j]! - lo) / range;
    const r = Math.max(0, Math.min(1, base + (1 - rel) * spread));
    const v = r * 255;
    const i = j * 4;
    out[i] = v;
    out[i + 1] = v;
    out[i + 2] = v;
    out[i + 3] = 255;
  }
  return out;
}

/** Deterministic noise, so a rebuild produces the identical texture. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function grain(ctx: CanvasRenderingContext2D, w: number, h: number, amount: number, seed: number) {
  const rnd = mulberry32(seed);
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (rnd() - 0.5) * amount;
    d[i] = Math.max(0, Math.min(255, d[i]! + n));
    d[i + 1] = Math.max(0, Math.min(255, d[i + 1]! + n));
    d[i + 2] = Math.max(0, Math.min(255, d[i + 2]! + n));
  }
  ctx.putImageData(img, 0, 0);
}

/** Mix a hex colour toward black (t < 0) or white (t > 0). |t| <= 1. */
function shade(hex: string, t: number): string {
  const n = parseInt(hex.slice(1), 16);
  const to = t >= 0 ? 255 : 0;
  const k = Math.min(1, Math.abs(t));
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.round(v + (to - v) * k));
  return `rgb(${ch[0]},${ch[1]},${ch[2]})`;
}

/**
 * Bezier grain lines, drawn the same way for the albedo and the height field.
 *
 * Shared so the two agree. `wander` is how far a line strays sideways and must
 * be a fraction of ONE BOARD, not of the tile: grain does not cross a joint,
 * and once a tile holds five boards a tile-relative wander smears every line
 * across its neighbours.
 */
function woodGrain(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  stroke: string,
  alpha: number,
  count: number,
  wander: number,
  seed: number,
): void {
  const rnd = mulberry32(seed);
  ctx.strokeStyle = stroke;
  ctx.globalAlpha = alpha;
  for (let i = 0; i < count; i++) {
    ctx.lineWidth = 0.5 + rnd() * 1.4;
    const x = rnd() * w;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.bezierCurveTo(
      x + (rnd() - 0.5) * wander,
      h / 3,
      x + (rnd() - 0.5) * wander,
      (2 * h) / 3,
      x,
      h,
    );
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

/**
 * Boards or courses to a tile.
 *
 * Five, because one was the single most synthetic thing in the library. With
 * a one-board tile every board on a forty-foot wall is the identical colour,
 * and sawn cladding never is — a run of cedar varies board to board more than
 * it varies along any one board. Five gives enough spread that the repeat is
 * not readable at the distance you look at a wall from.
 */
const BOARDS_PER_TILE = 5;

/**
 * The finishes named in the A201/A202 leader notes, plus the roof and deck.
 *
 * Which wall gets which is NOT in the drawings — the notes name the materials
 * but never tag a wall, and the `A-WALL-PATT` hatches carry Revit's generic
 * `FP_1`/`FP_2` ids rather than material names. That is exactly why this is a
 * thing you assign by hand rather than something the extraction infers.
 */

/**
 * Painted horizontal shiplap in any colour.
 *
 * A factory rather than seven near-identical entries: the drawing is the same
 * every time and only the colour changes, so duplicating it would be seven
 * chances to fix a shadow line in six places.
 *
 * 6" boards with a shadowed reveal — the flat, tight-jointed look of painted
 * Nordic cladding rather than the thick shadow of American lap siding.
 */
function paintedShiplap(id: string, label: string, colour: string, seed: number): Finish {
  /** Each course, with its own random value. Shared by both passes. */
  const courses = (h: number, cell: (y: number, ch: number, t: number) => void): void => {
    const rnd = mulberry32(seed);
    const ch = h / BOARDS_PER_TILE;
    for (let i = 0; i < BOARDS_PER_TILE; i++) cell(i * ch, ch, rnd());
  };
  return {
    id,
    family: "Painted timber",
    label,
    // Five 6" courses to a tile, so the courses can differ from one another.
    tileFt: [6, (6 / 12) * BOARDS_PER_TILE],
    roughness: 0.9,
    metalness: 0,
    swatch: colour,
    draw: (ctx, w, h) => {
      ctx.fillStyle = colour;
      ctx.fillRect(0, 0, w, h);
      courses(h, (y, ch, t) => {
        /*
         * Each course a shade off its neighbours.
         *
         * Paint is far more even than bare timber, so this is a third of the
         * spread the natural boards get — enough that a wall reads as boards
         * rather than as one flat plane, not enough to look patchy.
         */
        ctx.fillStyle = shade(colour, (t - 0.5) * 0.08);
        ctx.fillRect(0, y, w, ch);
        // A narrow shadow at the joint, not a deep lap.
        ctx.fillStyle = "rgba(0,0,0,0.20)";
        ctx.fillRect(0, y, w, Math.max(1, ch * 0.1));
        ctx.fillStyle = "rgba(255,255,255,0.05)";
        ctx.fillRect(0, y + ch * 0.1, w, Math.max(1, ch * 0.08));
      });
      grain(ctx, w, h, 6, seed);
    },
    /*
     * Only the joints are recessed.
     *
     * Needed the moment the courses stopped being identical: luminance stands
     * in for depth by default, so a course painted a shade darker would read
     * as a course pressed into the wall, and a run of boards would come out as
     * a flight of soft steps.
     */
    bump: (ctx, w, h) => {
      ctx.fillStyle = "#d8d8d8";
      ctx.fillRect(0, 0, w, h);
      courses(h, (y, ch) => {
        ctx.fillStyle = "#101010";
        ctx.fillRect(0, y, w, Math.max(1, ch * 0.1));
      });
    },
  };
}

/**
 * Vertical timber boards, colour and grain strength given.
 *
 * `grainAlpha` is what separates charred timber from whitewashed: the same
 * board layout reads completely differently depending on how much grain shows
 * through the finish.
 */
function verticalBoards(
  id: string,
  label: string,
  colour: string,
  grainColour: string,
  grainAlpha: number,
  boardFt: number,
  seed: number,
  /**
   * Board-to-board tonal spread. Sawn timber varies by about a quarter stop —
   * heartwood against sapwood, boards off different logs. An extruded board
   * does not: near-zero variation is the single clearest way composite reads
   * as composite rather than as wood.
   */
  variation = 0.24,
  family = "Timber",
): Finish {
  /** Each board, with its own random value. Shared by both passes. */
  const boards = (w: number, cell: (x: number, bw: number, t: number) => void): void => {
    const rnd = mulberry32(seed);
    const bw = w / BOARDS_PER_TILE;
    for (let i = 0; i < BOARDS_PER_TILE; i++) cell(i * bw, bw, rnd());
  };
  const jointPx = (bw: number): number => Math.max(1, bw * 0.05);
  return {
    id,
    family,
    label,
    tileFt: [boardFt * BOARDS_PER_TILE, 8],
    roughness: 0.88,
    metalness: 0,
    swatch: colour,
    draw: (ctx, w, h) => {
      ctx.fillStyle = colour;
      ctx.fillRect(0, 0, w, h);
      /*
       * Every board a different shade.
       *
       * This is what separates a timber wall from a coloured plane. Sawn
       * cladding varies more from board to board than it does along any one
       * board — heartwood against sapwood, and boards off different logs — and
       * with a one-board tile every board on a forty-foot wall was identical.
       * A quarter of a stop either way is enough to see and not enough to look
       * like a fault.
       */
      boards(w, (x, bw, t) => {
        ctx.fillStyle = shade(colour, (t - 0.5) * variation);
        ctx.fillRect(x, 0, bw, h);
      });
      // Grain, wandering only within a board.
      woodGrain(
        ctx,
        w,
        h,
        grainColour,
        grainAlpha,
        18 * BOARDS_PER_TILE,
        (w / BOARDS_PER_TILE) * 0.3,
        seed + 7,
      );
      boards(w, (x, bw) => {
        ctx.fillStyle = "rgba(0,0,0,0.30)";
        ctx.fillRect(x, 0, jointPx(bw), h);
      });
      grain(ctx, w, h, 8, seed + 1);
    },
    /*
     * The joints and the grain are recessed; the board TONE is not.
     *
     * Without this the per-board shade would be read as depth, and a run of
     * cladding would come out as a set of shallow steps in and out of the
     * wall — the same trap the stone veneer documents, arriving here the
     * moment the boards stopped being identical.
     */
    bump: (ctx, w, h) => {
      ctx.fillStyle = "#d4d4d4";
      ctx.fillRect(0, 0, w, h);
      woodGrain(
        ctx,
        w,
        h,
        "#8a8a8a",
        0.5,
        18 * BOARDS_PER_TILE,
        (w / BOARDS_PER_TILE) * 0.3,
        seed + 7,
      );
      boards(w, (x, bw) => {
        ctx.fillStyle = "#101010";
        ctx.fillRect(x, 0, jointPx(bw), h);
      });
    },
  };
}

/**
 * Coursed stone, parameterised.
 *
 * One layout walker feeds both the colour pass and the height field, and it
 * hands each stone its own random value rather than letting the two passes
 * draw from the generator themselves. That is the whole point: if the two
 * disagree by even one call the bump lands on the wrong stones, and the wall
 * gets dents that have nothing to do with its joints.
 */
interface StoneSpec {
  mortar: string;
  /** Stone face lightness: [darkest, span]. */
  tone: [number, number];
  /** Per-channel multipliers on that lightness, so stone has a hue. */
  tint: [number, number, number];
  courses: number;
  /** Stone width as a fraction of the tile: [least, span]. */
  width: [number, number];
  tileFt: [number, number];
  /** Joint width in pixels. Wider reads as a deeper bed. */
  joint: number;
  swatch: string;
  seed: number;
}

function stoneLayout(
  w: number,
  h: number,
  s: StoneSpec,
  cell: (x: number, y: number, cw: number, ch: number, t: number) => void,
): void {
  const rnd = mulberry32(s.seed);
  const ch = h / s.courses;
  for (let c = 0; c < s.courses; c++) {
    let x = -rnd() * w * 0.35;
    while (x < w) {
      const cw = w * (s.width[0] + rnd() * s.width[1]);
      cell(x, c * ch, cw, ch, rnd());
      x += cw;
    }
  }
}

function coursedStone(id: string, label: string, s: StoneSpec): Finish {
  const clamp = (v: number): number => Math.max(0, Math.min(255, Math.round(v)));
  return {
    id,
    family: "Stone",
    label,
    tileFt: s.tileFt,
    roughness: 0.92,
    metalness: 0,
    swatch: s.swatch,
    draw: (ctx, w, h) => {
      ctx.fillStyle = s.mortar;
      ctx.fillRect(0, 0, w, h);
      stoneLayout(w, h, s, (x, y, cw, ch, t) => {
        const v = s.tone[0] + t * s.tone[1];
        ctx.fillStyle = `rgb(${clamp(v * s.tint[0])},${clamp(v * s.tint[1])},${clamp(v * s.tint[2])})`;
        ctx.fillRect(x + s.joint, y + s.joint, cw - s.joint * 2, ch - s.joint * 2);
      });
      grain(ctx, w, h, 20, s.seed + 1);
    },
    /*
     * The stones sit in ONE plane; only the joints are recessed.
     *
     * This is the case luminance gets wrong. Coursed stone varies in tone
     * stone to stone by design, and reading that as depth dents every dark
     * stone and bulges every pale one — a wall of pillows.
     */
    bump: (ctx, w, h) => {
      ctx.fillStyle = "#000000";
      ctx.fillRect(0, 0, w, h);
      stoneLayout(w, h, s, (x, y, cw, ch, t) => {
        // Every face at nearly one height; a little variation for bedding.
        const face = 214 + Math.round(t * 26);
        ctx.fillStyle = `rgb(${face},${face},${face})`;
        ctx.fillRect(x + s.joint, y + s.joint, cw - s.joint * 2, ch - s.joint * 2);
      });
    },
  };
}

/** Running-bond brick, parameterised the same way and for the same reason. */
function brickBond(
  id: string,
  label: string,
  mortar: string,
  tone: [number, number],
  tint: [number, number, number],
  swatch: string,
  seed: number,
): Finish {
  const clamp = (v: number): number => Math.max(0, Math.min(255, Math.round(v)));
  const layout = (
    w: number,
    h: number,
    cell: (x: number, y: number, bw: number, bh: number, t: number) => void,
  ): void => {
    const rnd = mulberry32(seed);
    const rows = 2;
    const rh = h / rows;
    for (let r = 0; r < rows; r++) {
      const offset = r % 2 === 0 ? 0 : -w / 8;
      for (let i = -1; i < 5; i++) cell(offset + (i * w) / 4, r * rh, w / 4, rh, rnd());
    }
  };
  return {
    id,
    family: "Masonry",
    label,
    // A brick course is 8" including its bed joint; two courses per tile.
    tileFt: [2, 8 / 12],
    roughness: 0.9,
    metalness: 0,
    swatch,
    draw: (ctx, w, h) => {
      ctx.fillStyle = mortar;
      ctx.fillRect(0, 0, w, h);
      layout(w, h, (x, y, bw, bh, t) => {
        const v = tone[0] + t * tone[1];
        ctx.fillStyle = `rgb(${clamp(v * tint[0])},${clamp(v * tint[1])},${clamp(v * tint[2])})`;
        ctx.fillRect(x + 1.5, y + 1.5, bw - 3, bh - 3);
      });
      grain(ctx, w, h, 14, seed + 1);
    },
    // Mortar recessed, brick faces level. Same reasoning as the stone.
    bump: (ctx, w, h) => {
      ctx.fillStyle = "#101010";
      ctx.fillRect(0, 0, w, h);
      layout(w, h, (x, y, bw, bh, t) => {
        const face = 220 + Math.round(t * 20);
        ctx.fillStyle = `rgb(${face},${face},${face})`;
        ctx.fillRect(x + 1.5, y + 1.5, bw - 3, bh - 3);
      });
    },
  };
}

/**
 * Flat render or stucco: one colour and a tooth.
 *
 * `grainAmount` is the whole character. Lime render is almost smooth; a
 * sand-float stucco is coarse enough to read across a room.
 */
function flatRender(
  id: string,
  label: string,
  colour: string,
  grainAmount: number,
  seed: number,
): Finish {
  return {
    id,
    family: "Stucco",
    label,
    tileFt: [3, 3],
    roughness: 0.95,
    metalness: 0,
    swatch: colour,
    relief: 0.3,
    draw: (ctx, w, h) => {
      ctx.fillStyle = colour;
      ctx.fillRect(0, 0, w, h);
      grain(ctx, w, h, grainAmount, seed);
    },
  };
}

/**
 * Large-format panel with an open reveal joint on two edges.
 *
 * Two edges only, so joints do not double up where tiles meet: each panel
 * draws its own left and top shadow and inherits its neighbours' for the
 * other two.
 */
function flushPanel(
  id: string,
  label: string,
  colour: string,
  tileFt: [number, number],
  seed: number,
): Finish {
  return {
    id,
    family: "Panel",
    label,
    tileFt,
    roughness: 0.88,
    metalness: 0,
    swatch: colour,
    draw: (ctx, w, h) => {
      ctx.fillStyle = colour;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = "rgba(0,0,0,0.30)";
      ctx.fillRect(0, 0, Math.max(1, w * 0.012), h);
      ctx.fillRect(0, 0, w, Math.max(1, h * 0.008));
      grain(ctx, w, h, 7, seed);
    },
  };
}

/**
 * Vertical ribbed metal panel.
 *
 * The rib pitch is the thing to get right — a 7/8" corrugation and a 2"
 * box rib are different buildings — so it is stated in feet and the tile is
 * one rib wide. Shading across the rib rather than a drawn line, because a rib
 * is a curved surface and its highlight moves with the sun.
 */
function ribbedMetal(
  id: string,
  label: string,
  colour: string,
  ribFt: number,
  swatch: string,
  seed: number,
): Finish {
  return {
    id,
    family: "Metal",
    label,
    tileFt: [ribFt, 4],
    roughness: 0.42,
    metalness: 0.55,
    swatch,
    relief: 0.9,
    draw: (ctx, w, h) => {
      const g = ctx.createLinearGradient(0, 0, w, 0);
      g.addColorStop(0, "rgba(0,0,0,0.34)");
      g.addColorStop(0.22, "rgba(255,255,255,0.10)");
      g.addColorStop(0.5, "rgba(255,255,255,0.20)");
      g.addColorStop(0.78, "rgba(255,255,255,0.06)");
      g.addColorStop(1, "rgba(0,0,0,0.30)");
      ctx.fillStyle = colour;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      grain(ctx, w, h, 5, seed);
    },
  };
}

/**
 * Soft mottling, for surfaces whose colour is patchy rather than patterned.
 *
 * Weathering steel and board-formed concrete both need this: the pattern is
 * real but it has no edges, so overlapping soft blooms read better than any
 * drawn shape. Same idea as the backdrop's washes.
 */
function mottle(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  colours: string[],
  count: number,
  radius: [number, number],
  alpha: number,
  seed: number,
): void {
  const rnd = mulberry32(seed);
  for (let i = 0; i < count; i++) {
    const x = rnd() * w;
    const y = rnd() * h;
    const r = (radius[0] + rnd() * (radius[1] - radius[0])) * Math.min(w, h);
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, colours[Math.floor(rnd() * colours.length)]!);
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.globalAlpha = alpha * (0.4 + rnd() * 0.6);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

/**
 * A standing-seam metal roof: flat pans with a raised seam between them.
 *
 * Different from `ribbedMetal`, which corrugates continuously. A standing seam
 * is mostly FLAT — a 16" pan with a single upstand at each edge — and that is
 * the whole character of it: the pan takes the sky evenly and the seams draw
 * two bright lines as the sun crosses. Corrugating it instead reads as an
 * agricultural shed.
 *
 * Seams run up the slope, so the tile is one pan wide and long up the roof.
 */
function standingSeam(
  id: string,
  label: string,
  colour: string,
  swatch: string,
  panFt = 16 / 12,
): Finish {
  return {
    id,
    label,
    family: "Roofing",
    tileFt: [panFt, 6],
    roughness: 0.42,
    metalness: 0.5,
    swatch,
    relief: 0.85,
    draw: (ctx, w, h) => {
      ctx.fillStyle = colour;
      ctx.fillRect(0, 0, w, h);
      // The pan: a wide, very shallow crown, so it is not a flat colour.
      const pan = ctx.createLinearGradient(0, 0, w, 0);
      pan.addColorStop(0, "rgba(0,0,0,0.16)");
      pan.addColorStop(0.5, "rgba(255,255,255,0.07)");
      pan.addColorStop(1, "rgba(0,0,0,0.16)");
      ctx.fillStyle = pan;
      ctx.fillRect(0, 0, w, h);
      // The seam, at the tile edge so adjacent tiles share one upstand.
      const seam = Math.max(1, w * 0.055);
      const rib = ctx.createLinearGradient(0, 0, seam, 0);
      rib.addColorStop(0, "rgba(255,255,255,0.30)");
      rib.addColorStop(0.55, "rgba(255,255,255,0.10)");
      rib.addColorStop(1, "rgba(0,0,0,0.34)");
      ctx.fillStyle = rib;
      ctx.fillRect(0, 0, seam, h);
    },
  };
}

/**
 * A single-ply membrane: what a nearly flat roof is actually covered in.
 *
 * Almost no relief — a lap seam every few feet and nothing else. Included
 * because five of this roof's six planes fall at 1:12, which is membrane
 * territory, and a standing seam is the only metal that belongs at that pitch.
 */
function membrane(id: string, label: string, colour: string, swatch: string): Finish {
  return {
    id,
    label,
    family: "Roofing",
    tileFt: [6, 6],
    roughness: 0.78,
    metalness: 0.05,
    swatch,
    relief: 0.25,
    draw: (ctx, w, h) => {
      ctx.fillStyle = colour;
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = "rgba(0,0,0,0.16)";
      ctx.lineWidth = Math.max(1, h * 0.012);
      ctx.beginPath();
      ctx.moveTo(0, h - ctx.lineWidth);
      ctx.lineTo(w, h - ctx.lineWidth);
      ctx.stroke();
    },
  };
}

export const FINISHES: Finish[] = [
  {
    id: "siding-lap",
    family: "Siding",
    label: 'Lap siding 8"',
    // Five 8" courses to a tile. The horizontal repeat only needs to break up
    // butt joints; the vertical one has to be more than one course, or every
    // course on the wall is the identical colour.
    tileFt: [8, (8 / 12) * BOARDS_PER_TILE],
    roughness: 0.85,
    metalness: 0,
    swatch: "#cfcbc4",
    draw: (ctx, w, h) => {
      const base = "#cfcbc4";
      ctx.fillStyle = base;
      ctx.fillRect(0, 0, w, h);
      const rnd = mulberry32(1);
      const ch = h / BOARDS_PER_TILE;
      for (let i = 0; i < BOARDS_PER_TILE; i++) {
        const y = i * ch;
        ctx.fillStyle = shade(base, (rnd() - 0.5) * 0.09);
        ctx.fillRect(0, y, w, ch);
        // Shadow under the course above, highlight on the exposed face.
        const g = ctx.createLinearGradient(0, y, 0, y + ch);
        g.addColorStop(0, "rgba(0,0,0,0.16)");
        g.addColorStop(0.12, "rgba(255,255,255,0.06)");
        g.addColorStop(1, "rgba(0,0,0,0.03)");
        ctx.fillStyle = g;
        ctx.fillRect(0, y, w, ch);
        ctx.fillStyle = "rgba(0,0,0,0.28)";
        ctx.fillRect(0, y, w, Math.max(1, ch * 0.045));
      }
      grain(ctx, w, h, 10, 1);
    },
    // Only the laps are recessed — see paintedShiplap.
    bump: (ctx, w, h) => {
      const ch = h / BOARDS_PER_TILE;
      for (let i = 0; i < BOARDS_PER_TILE; i++) {
        const y = i * ch;
        // Each course stands proud of the one above it, which is what a lap is.
        const g = ctx.createLinearGradient(0, y, 0, y + ch);
        g.addColorStop(0, "#202020");
        g.addColorStop(0.14, "#c8c8c8");
        g.addColorStop(1, "#ffffff");
        ctx.fillStyle = g;
        ctx.fillRect(0, y, w, ch);
      }
    },
  },
  {
    id: "siding-fc-charcoal",
    family: "Siding",
    label: "Fiber cement lap siding, charcoal",
    /*
     * Replaces painted timber shiplap without changing the colour.
     *
     * `paint-charcoal` is `paintedShiplap`: 6" courses of painted board. Fibre
     * cement is the same charcoal (#3b3f42, unchanged on purpose — the
     * substitution is of material, not of colour) in an 8" exposure, and it is
     * factory-finished, so course-to-course variation is a third of painted
     * timber's and the surface is flatter and more matte. The lap shadow is
     * crisper too: a machine-made butt edge, not a hand-nailed one.
     */
    tileFt: [8, (8 / 12) * BOARDS_PER_TILE],
    roughness: 0.93,
    metalness: 0,
    swatch: "#3b3f42",
    draw: (ctx, w, h) => {
      const base = "#3b3f42";
      ctx.fillStyle = base;
      ctx.fillRect(0, 0, w, h);
      const rnd = mulberry32(157);
      const ch = h / BOARDS_PER_TILE;
      for (let i = 0; i < BOARDS_PER_TILE; i++) {
        const y = i * ch;
        // A third of the painted board's spread: this is a factory finish.
        ctx.fillStyle = shade(base, (rnd() - 0.5) * 0.03);
        ctx.fillRect(0, y, w, ch);
        const g = ctx.createLinearGradient(0, y, 0, y + ch);
        g.addColorStop(0, "rgba(0,0,0,0.22)");
        g.addColorStop(0.1, "rgba(255,255,255,0.035)");
        g.addColorStop(1, "rgba(0,0,0,0.02)");
        ctx.fillStyle = g;
        ctx.fillRect(0, y, w, ch);
        ctx.fillStyle = "rgba(0,0,0,0.4)";
        ctx.fillRect(0, y, w, Math.max(1, ch * 0.035));
      }
      // Fibre cement is embossed rather than grained; keep it faint.
      grain(ctx, w, h, 6, 159);
    },
    bump: (ctx, w, h) => {
      const ch = h / BOARDS_PER_TILE;
      for (let i = 0; i < BOARDS_PER_TILE; i++) {
        const y = i * ch;
        const g = ctx.createLinearGradient(0, y, 0, y + ch);
        g.addColorStop(0, "#1a1a1a");
        g.addColorStop(0.11, "#cccccc");
        g.addColorStop(1, "#ffffff");
        ctx.fillStyle = g;
        ctx.fillRect(0, y, w, ch);
      }
    },
  },
  {
    id: "siding-board-batten",
    family: "Timber",
    label: "Board & batten",
    tileFt: [1, 4],
    roughness: 0.88,
    metalness: 0,
    swatch: "#3f4a44",
    draw: (ctx, w, h) => {
      ctx.fillStyle = "#3f4a44";
      ctx.fillRect(0, 0, w, h);
      // One batten per foot, standing proud of the board behind it.
      const bw = w * 0.16;
      ctx.fillStyle = "rgba(0,0,0,0.22)";
      ctx.fillRect(0, 0, bw * 1.6, h);
      ctx.fillStyle = "rgba(255,255,255,0.10)";
      ctx.fillRect(bw * 0.25, 0, bw, h);
      grain(ctx, w, h, 8, 2);
    },
  },
  {
    id: "stone-veneer",
    family: "Stone",
    label: "Stone veneer",
    tileFt: [4, 2.5],
    roughness: 0.92,
    metalness: 0,
    swatch: "#8a8279",
    draw: (ctx, w, h) => {
      const rnd = mulberry32(7);
      ctx.fillStyle = "#6f6862";
      ctx.fillRect(0, 0, w, h);
      // Coursed ashlar: even bed joints, staggered head joints.
      const courses = 6;
      const ch = h / courses;
      for (let c = 0; c < courses; c++) {
        let x = -rnd() * w * 0.3;
        while (x < w) {
          const bw = w * (0.14 + rnd() * 0.16);
          const tone = 118 + Math.floor(rnd() * 46);
          ctx.fillStyle = `rgb(${tone},${tone - 6},${tone - 14})`;
          ctx.fillRect(x + 1.5, c * ch + 1.5, bw - 3, ch - 3);
          x += bw;
        }
      }
      grain(ctx, w, h, 26, 3);
    },
    /*
     * The stones sit in ONE plane; only the joints are recessed.
     *
     * This is the case luminance gets wrong. Coursed ashlar varies in tone
     * stone to stone by design, and reading that as depth dents every dark
     * stone and bulges every pale one — a wall of pillows. Drawing the joint
     * grid on its own gives the flat faces and deep beds the real thing has.
     */
    bump: (ctx, w, h) => {
      const rnd = mulberry32(7);
      ctx.fillStyle = "#000000";
      ctx.fillRect(0, 0, w, h);
      const courses = 6;
      const ch = h / courses;
      for (let c = 0; c < courses; c++) {
        let x = -rnd() * w * 0.3;
        while (x < w) {
          const bw = w * (0.14 + rnd() * 0.16);
          // Every face at the same height; a touch of variation for bedding.
          const face = 216 + Math.floor(rnd() * 24);
          ctx.fillStyle = `rgb(${face},${face},${face})`;
          ctx.fillRect(x + 1.5, c * ch + 1.5, bw - 3, ch - 3);
          x += bw;
        }
      }
    },
  },
  {
    id: "stucco",
    family: "Stucco",
    label: "Stucco, textured",
    tileFt: [3, 3],
    roughness: 0.95,
    metalness: 0,
    swatch: "#e2ddd4",
    draw: (ctx, w, h) => {
      ctx.fillStyle = "#e2ddd4";
      ctx.fillRect(0, 0, w, h);
      grain(ctx, w, h, 22, 4);
    },
  },
  {
    id: "wood-vertical",
    family: "Timber",
    label: "Cedar, vertical",
    tileFt: [0.5, 6],
    roughness: 0.8,
    metalness: 0,
    swatch: "#9b6a3f",
    draw: (ctx, w, h) => {
      ctx.fillStyle = "#9b6a3f";
      ctx.fillRect(0, 0, w, h);
      const rnd = mulberry32(11);
      ctx.strokeStyle = "rgba(60,34,14,0.30)";
      for (let i = 0; i < 14; i++) {
        ctx.lineWidth = 0.6 + rnd() * 1.6;
        const x = rnd() * w;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.bezierCurveTo(
          x + (rnd() - 0.5) * w * 0.3,
          h / 3,
          x + (rnd() - 0.5) * w * 0.3,
          (2 * h) / 3,
          x,
          h,
        );
        ctx.stroke();
      }
      // Board edges.
      ctx.strokeStyle = "rgba(0,0,0,0.35)";
      ctx.lineWidth = Math.max(1, w * 0.05);
      ctx.beginPath();
      ctx.moveTo(0.5, 0);
      ctx.lineTo(0.5, h);
      ctx.stroke();
      grain(ctx, w, h, 12, 5);
    },
  },
  {
    id: "metal-standing-seam",
    family: "Metal",
    label: "Standing seam",
    // 16" pans, the spacing A103 calls for.
    tileFt: [16 / 12, 8],
    roughness: 0.5,
    metalness: 0.4,
    // Sharp ribs, and a little deeper than most finishes: a standing seam is
    // 1 1/2" proud of the pan, which is real geometry rather than a texture.
    relief: 0.85,
    bump: (ctx, w, h) => {
      ctx.fillStyle = "#303030";
      ctx.fillRect(0, 0, w, h);
      // The pan, flat across most of its width.
      ctx.fillStyle = "#9a9a9a";
      ctx.fillRect(w * 0.1, 0, w * 0.8, h);
      // The seam itself, standing proud at the pan edge.
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, Math.max(1, w * 0.06), h);
    },
    swatch: "#3a3d40",
    draw: (ctx, w, h) => {
      ctx.fillStyle = "#3a3d40";
      ctx.fillRect(0, 0, w, h);
      const g = ctx.createLinearGradient(0, 0, w, 0);
      g.addColorStop(0, "rgba(255,255,255,0.13)");
      g.addColorStop(0.5, "rgba(0,0,0,0.05)");
      g.addColorStop(1, "rgba(0,0,0,0.22)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      // The raised seam itself.
      ctx.fillStyle = "rgba(255,255,255,0.16)";
      ctx.fillRect(0, 0, Math.max(1, w * 0.06), h);
      grain(ctx, w, h, 5, 6);
    },
  },
  {
    id: "brick",
    family: "Masonry",
    label: "Brick",
    tileFt: [2, 8 / 12 / 1],
    roughness: 0.9,
    metalness: 0,
    swatch: "#8d4f3c",
    draw: (ctx, w, h) => {
      const rnd = mulberry32(13);
      ctx.fillStyle = "#cfc7bb";
      ctx.fillRect(0, 0, w, h);
      // Running bond: two courses per tile, offset half a brick.
      const rows = 2;
      const rh = h / rows;
      for (let r = 0; r < rows; r++) {
        const offset = r % 2 === 0 ? 0 : -w / 8;
        for (let i = -1; i < 5; i++) {
          const tone = 128 + Math.floor(rnd() * 40);
          ctx.fillStyle = `rgb(${tone},${Math.floor(tone * 0.56)},${Math.floor(tone * 0.46)})`;
          ctx.fillRect(offset + (i * w) / 4 + 1.5, r * rh + 1.5, w / 4 - 3, rh - 3);
        }
      }
      grain(ctx, w, h, 14, 7);
    },
    // Mortar recessed, brick faces level — the tone variation between bricks
    // is colour, not depth. Same reasoning as the stone veneer above.
    bump: (ctx, w, h) => {
      const rnd = mulberry32(13);
      ctx.fillStyle = "#101010";
      ctx.fillRect(0, 0, w, h);
      const rows = 2;
      const rh = h / rows;
      for (let r = 0; r < rows; r++) {
        const offset = r % 2 === 0 ? 0 : -w / 8;
        for (let i = -1; i < 5; i++) {
          const face = 220 + Math.floor(rnd() * 20);
          ctx.fillStyle = `rgb(${face},${face},${face})`;
          ctx.fillRect(offset + (i * w) / 4 + 1.5, r * rh + 1.5, w / 4 - 3, rh - 3);
        }
      }
    },
  },

  // ── Scandinavian contemporary ───────────────────────────────────────────
  // Charred, whitewashed and pale-natural timber, flat white and greige
  // render, large-format fibre cement, pale coursed stone and light zinc.
  verticalBoards("timber-charred", "Charred timber", "#26262a", "#000000", 0.55, 0.5, 21),
  verticalBoards("timber-whitewashed", "Whitewashed pine", "#e6e2da", "#b9b0a2", 0.35, 0.55, 23),
  verticalBoards("timber-larch", "Natural larch", "#c9a878", "#8a6a44", 0.3, 0.5, 25),
  verticalBoards("timber-ash", "Thermo ash, dark", "#6b5646", "#3a2c22", 0.4, 0.5, 27),
  /*
   * Six more timber tones, chosen to fill the gaps rather than to crowd.
   *
   * The four above run near-black, near-white, warm tan and dark brown, with
   * an orange cedar elsewhere in the family — so the ramp had a hole in the
   * middle and nothing grey at all. Silvered cedar is the biggest omission:
   * untreated cedar and larch go that colour within a couple of seasons on a
   * west-facing Utah wall, so it is what this house would actually look like
   * in five years if the timber is left alone.
   *
   * Wider boards on the pale ones, narrower on the dark: an 8" board reads
   * generous in a light finish and heavy in a dark one.
   */
  verticalBoards("timber-silvered", "Silvered cedar", "#9a9691", "#78746f", 0.28, 0.5, 141),
  verticalBoards("timber-bleached-oak", "Bleached oak", "#d9cdb6", "#b2a58c", 0.3, 0.667, 143),
  verticalBoards("timber-teak", "Oiled teak", "#a97a41", "#734d22", 0.32, 0.5, 145),
  verticalBoards("timber-redwood", "Redwood, deep red", "#8a4a33", "#5a2b1c", 0.32, 0.583, 147),
  verticalBoards("timber-walnut", "Walnut, dark", "#55402e", "#32241a", 0.35, 0.5, 149),
  // Charred BROWN rather than black — the same treatment burnt less deeply,
  // and a different building from the near-black above.
  verticalBoards("timber-sugiban", "Shou sugi ban, brown", "#43362c", "#241b14", 0.45, 0.5, 151),
  /*
   * Composite cladding, and it has to LOOK extruded.
   *
   * Same vertical board format as the timbers above, but with the board-to-
   * board variation almost switched off (0.06 against sawn timber's 0.24) and
   * a fainter, more even grain. That uniformity is what tells a composite
   * board from a real one at twenty feet, and getting it wrong would show a
   * substitution as though it were the original.
   */
  verticalBoards(
    "timber-composite",
    "Composite wood cladding, teak-matched",
    // Teak's own colour, deliberately. The specification is that the composite
    // MATCHES the oiled teak kept at the front door and the garage, so the two
    // read as one material across the building; only the substrate differs.
    "#a97a41",
    "#734d22",
    // Fainter and more even than the real teak's 0.32: an extruded grain is
    // printed, not grown.
    0.22,
    0.583,
    153,
    0.06,
    "Composite",
  ),
  {
    id: "batten-screen",
    family: "Timber",
    label: "Batten screen",
    // 2" battens at 3" centres, the open rainscreen rhythm.
    tileFt: [3 / 12, 8],
    roughness: 0.85,
    metalness: 0,
    swatch: "#b08d5f",
    draw: (ctx, w, h) => {
      // The dark gap BEHIND the battens is what makes this read as a screen.
      ctx.fillStyle = "#2a2622";
      ctx.fillRect(0, 0, w, h);
      const batten = w * 0.66;
      ctx.fillStyle = "#b08d5f";
      ctx.fillRect(0, 0, batten, h);
      // Round the batten with a light edge and a shadow at the gap.
      const g = ctx.createLinearGradient(0, 0, batten, 0);
      g.addColorStop(0, "rgba(0,0,0,0.28)");
      g.addColorStop(0.4, "rgba(255,255,255,0.10)");
      g.addColorStop(1, "rgba(0,0,0,0.35)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, batten, h);
      grain(ctx, w, h, 9, 29);
    },
  },
  {
    id: "render-white",
    family: "Stucco",
    label: "Smooth stucco, off-white",
    tileFt: [4, 4],
    roughness: 0.96,
    metalness: 0,
    swatch: "#f2f0eb",
    draw: (ctx, w, h) => {
      ctx.fillStyle = "#f2f0eb";
      ctx.fillRect(0, 0, w, h);
      grain(ctx, w, h, 13, 31);
    },
  },
  {
    id: "render-greige",
    family: "Stucco",
    label: "Stucco, greige",
    tileFt: [4, 4],
    roughness: 0.96,
    metalness: 0,
    swatch: "#ded8cd",
    draw: (ctx, w, h) => {
      ctx.fillStyle = "#ded8cd";
      ctx.fillRect(0, 0, w, h);
      grain(ctx, w, h, 15, 33);
    },
  },
  {
    id: "panel-fibre-cement",
    family: "Panel",
    label: "Fiber cement panel",
    // 4 ft x 8 ft sheets with an open reveal joint — the flat modern surface.
    tileFt: [4, 8],
    roughness: 0.9,
    metalness: 0,
    swatch: "#d6d5d0",
    draw: (ctx, w, h) => {
      ctx.fillStyle = "#d6d5d0";
      ctx.fillRect(0, 0, w, h);
      // Shadow reveal on two edges only, so joints do not double up.
      ctx.fillStyle = "rgba(0,0,0,0.30)";
      ctx.fillRect(0, 0, Math.max(1, w * 0.012), h);
      ctx.fillRect(0, 0, w, Math.max(1, h * 0.008));
      grain(ctx, w, h, 7, 35);
    },
  },
  {
    id: "stone-pale",
    family: "Stone",
    label: "Pale limestone",
    tileFt: [4, 2],
    roughness: 0.9,
    metalness: 0,
    swatch: "#cfc7b8",
    draw: (ctx, w, h) => {
      const rnd = mulberry32(37);
      ctx.fillStyle = "#c2b9a8";
      ctx.fillRect(0, 0, w, h);
      // Long thin courses: the stacked, almost linear look, not rubble.
      const courses = 8;
      const ch = h / courses;
      for (let c = 0; c < courses; c++) {
        let x = -rnd() * w * 0.4;
        while (x < w) {
          const bw = w * (0.2 + rnd() * 0.3);
          const tone = 196 + Math.floor(rnd() * 34);
          ctx.fillStyle = `rgb(${tone},${tone - 5},${tone - 16})`;
          ctx.fillRect(x + 1, c * ch + 1, bw - 2, ch - 2);
          x += bw;
        }
      }
      grain(ctx, w, h, 14, 39);
    },
  },
  {
    id: "metal-zinc",
    family: "Metal",
    label: "Zinc, pale gray",
    tileFt: [16 / 12, 8],
    roughness: 0.45,
    metalness: 0.55,
    swatch: "#b6bcbf",
    draw: (ctx, w, h) => {
      ctx.fillStyle = "#b6bcbf";
      ctx.fillRect(0, 0, w, h);
      const g = ctx.createLinearGradient(0, 0, w, 0);
      g.addColorStop(0, "rgba(255,255,255,0.20)");
      g.addColorStop(0.5, "rgba(0,0,0,0.03)");
      g.addColorStop(1, "rgba(0,0,0,0.16)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = "rgba(255,255,255,0.22)";
      ctx.fillRect(0, 0, Math.max(1, w * 0.055), h);
      grain(ctx, w, h, 4, 41);
    },
  },
  // Painted timber, the colour range Scandinavian cladding actually uses:
  // off-white, warm chalk, muted sage, slate, deep charcoal, and Falu red.
  paintedShiplap("paint-offwhite", "Off-white", "#eeece5", 51),
  paintedShiplap("paint-chalk", "Warm chalk", "#e0d7c6", 53),
  paintedShiplap("paint-sage", "Muted sage", "#9aa694", 55),
  paintedShiplap("paint-olive", "Olive gray", "#7d8271", 57),
  paintedShiplap("paint-slate", "Slate blue", "#8395a0", 59),
  paintedShiplap("paint-charcoal", "Charcoal", "#3b3f42", 61),
  paintedShiplap("paint-black", "Soft black", "#24262a", 63),
  paintedShiplap("paint-falu", "Falu red", "#8a4438", 65),
  paintedShiplap("paint-clay", "Clay", "#b98a76", 67),

  // ── Mountain modern ────────────────────────────────────────────────────
  // The palette this house is actually likely to be built from: dark stone
  // and charcoal render against warm sandstone and timber, weathering steel,
  // ribbed metal, and board-formed concrete at the retaining walls.
  coursedStone("stone-basalt", "Basalt, charcoal", {
    mortar: "#2c2e30",
    tone: [58, 46],
    tint: [1, 1.02, 1.06],
    courses: 7,
    width: [0.12, 0.16],
    tileFt: [4, 2.5],
    joint: 1.5,
    swatch: "#4a4d51",
    seed: 71,
  }),
  coursedStone("stone-sandstone", "Utah sandstone", {
    mortar: "#b8a68c",
    tone: [150, 52],
    tint: [1.12, 0.98, 0.8],
    courses: 6,
    width: [0.16, 0.2],
    tileFt: [4, 2.5],
    joint: 2,
    swatch: "#c39a6b",
    seed: 73,
  }),
  coursedStone("stone-ledge", "Split-face ledgestone", {
    mortar: "#8e8b84",
    tone: [140, 60],
    tint: [1, 1, 0.97],
    // Thin courses: the stacked, almost linear look rather than rubble.
    courses: 12,
    width: [0.22, 0.3],
    tileFt: [4, 3],
    joint: 1.2,
    swatch: "#9a978f",
    seed: 79,
  }),
  /*
   * Sawn ashlar: big squared blocks, tight joints, one flat plane.
   *
   * The library had no stone of this kind. `stone-ledge` is thin split-face
   * courses — a stacked, linear, textured wall — and `stone-pale` is a lighter,
   * warmer limestone. This is the opposite read: few courses, long blocks, a
   * sawn face with almost no relief, which is what makes it look cut rather
   * than gathered.
   *
   * Colour measured off Walton Architecture's Fallen Leaf house at Martis Camp
   * (photographs by Paul Dyer) rather than chosen: #8c8984 from a sunlit
   * exterior course and #aaa492 from the same stone indoors, both from daylight
   * frames with a tight spread. The swatch sits between them. The first attempt
   * sampled a dusk photograph and produced a tan-pink stone — the purple sky
   * and the interior lamps had tinted every surface in the frame.
   *
   * Four courses to 3 ft is a 9" bed, and blocks 1.4-3.1 ft long, which is what
   * the coursing in those photographs measures.
   */
  coursedStone("stone-ashlar-sawn", "Sawn ashlar limestone", {
    mortar: "#8e897f",
    tone: [138, 46],
    tint: [1.019, 0.981, 0.901],
    courses: 4,
    width: [0.28, 0.34],
    tileFt: [5, 3],
    // Tight enough to read as cut stone; ledgestone's own joint is the widest
    // this should ever be.
    joint: 1.2,
    swatch: "#a49e91",
    seed: 91,
  }),

  ribbedMetal("metal-ribbed-dark", "Ribbed metal, dark", "#3e4347", 0.5, "#43484c", 83),
  ribbedMetal("metal-ribbed-silver", "Ribbed metal, silver", "#a9b0b4", 0.5, "#aeb5b9", 85),
  {
    id: "metal-corten",
    family: "Metal",
    // Named the way people ask for it; the id stays, since saves store ids.
    label: "Corten steel sheets",
    // Delivered in sheets, and the plate joints stay visible for good.
    tileFt: [4, 8],
    roughness: 0.72,
    metalness: 0.25,
    swatch: "#8a4f2f",
    relief: 0.35,
    draw: (ctx, w, h) => {
      ctx.fillStyle = "#7d4527";
      ctx.fillRect(0, 0, w, h);
      /*
       * Corten's colour is patchy, not patterned.
       *
       * The rust runs in soft overlapping fields with no edges anywhere, so
       * blooms read far better than any drawn shape. A regular pattern is the
       * one thing weathering steel never has.
       */
      mottle(
        ctx,
        w,
        h,
        ["#9c5a30", "#6a3a22", "#a86b3c", "#5c3520", "#b07a45"],
        // Many, weak, and over a wide range of sizes. Fewer and stronger read
        // as spots, and corten has no spots — it has fields running into one
        // another with no edge anywhere.
        160,
        [0.03, 0.55],
        0.3,
        87,
      );
      ctx.fillStyle = "rgba(0,0,0,0.34)";
      ctx.fillRect(0, 0, Math.max(1, w * 0.01), h);
      ctx.fillRect(0, 0, w, Math.max(1, h * 0.006));
      grain(ctx, w, h, 16, 89);
    },
  },
  {
    id: "metal-bronze-panel",
    family: "Metal",
    label: "Patinated steel panel",
    /*
     * Not corten, and the difference is the whole reason this exists.
     *
     * `metal-corten` is rust: #8a4f2f, orange, and mottled with no edges
     * anywhere because that is how weathering steel actually goes. The panels
     * on Walton Architecture's Fallen Leaf are a different material doing a
     * different job — large flat sheets that have gone BROWN rather than
     * orange, hung with open reveals so the grid of plates is the pattern, and
     * smooth enough to hold a sheen the rusted surface cannot.
     *
     * Measured off two daylight frames: #91643f on a sunlit face (spread 31)
     * and #5b4e50 on the same cladding in shadow (spread 24). The swatch is
     * the mean of those, which is why it reads browner and quieter than
     * corten's. Three other patches in that pass were thrown away — they had
     * caught sky, a window reflection and a glass sculpture, and their numbers
     * looked exactly as authoritative as the two that survived.
     */
    tileFt: [4, 8],
    // Smoother and shinier than rust, which is what separates them at a
    // glance when the sun moves across a facade.
    roughness: 0.62,
    metalness: 0.3,
    swatch: "#765947",
    // Flat plate, so far less relief than corten's pitted surface.
    relief: 0.22,
    draw: (ctx, w, h) => {
      ctx.fillStyle = "#6d5240";
      ctx.fillRect(0, 0, w, h);
      /*
       * Patina, not rust: browner, tighter in range, and pulled toward the
       * dark. Corten's palette runs to #b07a45; this one stops well short,
       * because a panel that has darkened evenly is the look being matched.
       */
      mottle(
        ctx,
        w,
        h,
        ["#8a6242", "#5a4433", "#97724b", "#4e3c33", "#7b5a3e"],
        120,
        [0.05, 0.6],
        0.26,
        93,
      );
      /*
       * The reveal, on two edges only.
       *
       * Same reason `flushPanel` does it: each plate draws its own left and top
       * shadow and inherits its neighbours' for the other two, so joints do not
       * double up where tiles meet. Deeper than a panel joint because these are
       * open reveals with shadow behind them, not butted sheets.
       */
      ctx.fillStyle = "rgba(0,0,0,0.42)";
      ctx.fillRect(0, 0, Math.max(1, w * 0.014), h);
      ctx.fillRect(0, 0, w, Math.max(1, h * 0.009));
      grain(ctx, w, h, 12, 95);
    },
  },

  {
    id: "concrete-board-formed",
    family: "Concrete",
    label: "Board-formed concrete",
    /*
     * SIX 6" boards to a tile, not one.
     *
     * A one-board tile is 6" tall, so everything drawn in it repeats every 6"
     * up the wall — the pour's cloudiness came out as a regular grid of
     * identical smudges, which is the one thing board-formed concrete never
     * has. Six boards to a tile puts the repeat at 3 ft and lets each board
     * take its own tone, which is what the real thing does: form lumber is
     * not uniform and the concrete records that.
     */
    tileFt: [8, 3],
    roughness: 0.93,
    metalness: 0,
    swatch: "#b9b6ae",
    relief: 0.7,
    draw: (ctx, w, h) => {
      ctx.fillStyle = "#bcb9b1";
      ctx.fillRect(0, 0, w, h);
      mottle(ctx, w, h, ["#c7c4bc", "#aeaba3"], 26, [0.05, 0.3], 0.22, 91);

      const rnd = mulberry32(93);
      const boards = 6;
      const bh = h / boards;
      for (let i = 0; i < boards; i++) {
        const y = i * bh;
        // This board's own tone.
        ctx.globalAlpha = 0.1 + rnd() * 0.12;
        ctx.fillStyle = rnd() > 0.5 ? "#cdcac2" : "#adaaa2";
        ctx.fillRect(0, y, w, bh);
        ctx.globalAlpha = 1;
        // The joint: a shadow at the top of each board and a light lip below.
        ctx.fillStyle = "rgba(0,0,0,0.26)";
        ctx.fillRect(0, y, w, Math.max(1, bh * 0.07));
        ctx.fillStyle = "rgba(255,255,255,0.10)";
        ctx.fillRect(0, y + bh * 0.07, w, Math.max(1, bh * 0.05));
      }

      // Grain telegraphed out of the formwork — the reason to board-form at all.
      ctx.globalAlpha = 0.12;
      for (let i = 0; i < 90; i++) {
        ctx.fillStyle = rnd() > 0.5 ? "#8f8c85" : "#d2cfc7";
        ctx.fillRect(rnd() * w, rnd() * h, w * (0.04 + rnd() * 0.22), 1);
      }
      ctx.globalAlpha = 1;
      grain(ctx, w, h, 10, 95);
    },
  },
  {
    id: "concrete-smooth",
    family: "Concrete",
    label: "Cast-in-place concrete, smooth",
    // 4 x 8 form panels, with the tie holes they leave behind.
    tileFt: [4, 8],
    roughness: 0.88,
    metalness: 0,
    swatch: "#c4c1ba",
    relief: 0.4,
    draw: (ctx, w, h) => {
      ctx.fillStyle = "#c4c1ba";
      ctx.fillRect(0, 0, w, h);
      // Barely there: off-form concrete is even, with only a faint cloudiness
      // from the pour. At 0.3 over a half-tile radius it looked stained.
      mottle(ctx, w, h, ["#cecbc4", "#b6b3ac"], 46, [0.04, 0.2], 0.13, 97);
      // Panel joints on two edges, as with any large-format sheet.
      ctx.fillStyle = "rgba(0,0,0,0.22)";
      ctx.fillRect(0, 0, Math.max(1, w * 0.008), h);
      ctx.fillRect(0, 0, w, Math.max(1, h * 0.004));
      // Four tie holes per panel, plugged and slightly darker.
      ctx.fillStyle = "rgba(0,0,0,0.30)";
      for (const [fx, fy] of [
        [0.25, 0.25],
        [0.75, 0.25],
        [0.25, 0.75],
        [0.75, 0.75],
      ] as const) {
        ctx.beginPath();
        ctx.arc(fx * w, fy * h, Math.max(1.5, w * 0.012), 0, Math.PI * 2);
        ctx.fill();
      }
      grain(ctx, w, h, 12, 99);
    },
  },

  brickBond(
    "brick-whitewashed",
    "Whitewashed brick",
    "#e8e5dd",
    [196, 40],
    [1.02, 1, 0.98],
    "#ddd9d0",
    101,
  ),
  brickBond("brick-charcoal", "Charcoal brick", "#4a4b4d", [70, 40], [1, 1, 1.04], "#4f5052", 103),

  flatRender("render-charcoal", "Stucco, charcoal", "#4c4e50", 16, 105),
  flatRender("render-sand", "Stucco, warm sand", "#d8c8ad", 20, 107),
  flatRender("render-taupe", "Stucco, taupe", "#a89c8d", 18, 109),

  flushPanel("panel-graphite", "Graphite panel", "#4b4f52", [4, 8], 111),
  flushPanel("panel-warm-grey", "Warm gray panel", "#b7b2a8", [4, 8], 113),
  flushPanel("panel-sage", "Sage panel", "#9fa896", [4, 8], 115),

  paintedShiplap("paint-forest", "Forest green", "#4a5a4c", 121),
  paintedShiplap("paint-denim", "Denim blue", "#5f7285", 123),
  paintedShiplap("paint-terracotta", "Terracotta", "#b06a4c", 125),
  paintedShiplap("paint-cream", "Cream", "#f0e7d4", 127),
  paintedShiplap("paint-fog", "Fog gray", "#b4b3ad", 129),
  paintedShiplap("paint-bronze", "Bronze brown", "#6b5a48", 131),

  /*
   * Roofing.
   *
   * Deliberately no asphalt shingle. Five of this roof's six planes fall at
   * 1:12 and shingle wants 4:12 at the very least, so offering it would let the
   * viewer put a covering on the house that could not be built — the same class
   * of mistake as a wrong dimension, and this app exists to avoid those.
   */
  standingSeam("roof-zinc", "Standing seam, light zinc", "#8f979b", "#8f979b"),
  standingSeam("roof-charcoal", "Standing seam, charcoal", "#4a4e52", "#4a4e52"),
  standingSeam("roof-black", "Standing seam, soft black", "#33363a", "#33363a"),
  standingSeam("roof-bronze", "Standing seam, dark bronze", "#5b4f43", "#5b4f43"),
  standingSeam("roof-copper", "Standing seam, weathered copper", "#7d8f7e", "#7d8f7e"),
  standingSeam("roof-galv", "Standing seam, galvanized", "#a8adaa", "#a8adaa", 12 / 12),
  membrane("roof-membrane-grey", "Membrane, light gray", "#b9bcb8", "#b9bcb8"),
  membrane("roof-membrane-white", "Membrane, white", "#dcdcd6", "#dcdcd6"),
];

export const FINISH_BY_ID = new Map(FINISHES.map((f) => [f.id, f]));

/** Families in the order they are declared, so the picker is stable. */
export const FINISH_FAMILIES = [...new Set(FINISHES.map((f) => f.family))];

/** The family that covers a roof rather than a wall. */
export const ROOF_FAMILY = "Roofing";
export const ROOF_FINISHES = FINISHES.filter((f) => f.family === ROOF_FAMILY);
export const ROOF_FINISH_IDS = new Set(ROOF_FINISHES.map((f) => f.id));
/**
 * Finishes offered for WALLS — everything that is not roofing.
 *
 * Separated because a standing seam on a wall would be wrong here (the
 * elevations call for siding, render and stone) and a wall finish on a 1:12
 * roof would not shed water. Two lists, so neither picker can offer the other's
 * materials.
 */
export const WALL_FINISHES = FINISHES.filter((f) => f.family !== ROOF_FAMILY);
export const WALL_FINISH_FAMILIES = [...new Set(WALL_FINISHES.map((f) => f.family))];

/**
 * Render a finish to a repeating texture.
 *
 * `repeat` is set from the tile size in feet, which is what makes the pattern
 * land at true scale given ExtrudeGeometry's feet-valued UVs. Returns null off
 * the main thread or wherever canvas is unavailable, so callers fall back to a
 * flat colour rather than throwing.
 */
export function makeTexture(finish: Finish): THREE.Texture | null {
  const canvas = paint(finish, finish.draw);
  if (!canvas) return null;
  return wrap(canvas, finish, THREE.SRGBColorSpace);
}

/** A canvas at this finish's tile size, with `render` run over it. */
function paint(
  finish: Finish,
  render: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
  const [tw, th] = finish.tileFt;
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(8, Math.round(tw * PX_PER_FT));
  canvas.height = Math.max(8, Math.round(th * PX_PER_FT));
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  render(ctx, canvas.width, canvas.height);
  return canvas;
}

/**
 * Common texture setup: true-scale repeat, and the right colour space.
 *
 * `colorSpace` is the part worth being careful about. An albedo map is sRGB and
 * must be decoded; a normal or roughness map is DATA and must not be. Decoding
 * a normal map bends every normal toward the surface and the relief mostly
 * disappears.
 */
function wrap(canvas: HTMLCanvasElement, finish: Finish, space: THREE.ColorSpace): THREE.Texture {
  const [tw, th] = finish.tileFt;
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1 / tw, 1 / th);
  // 16 rather than 4: siding is most often seen at a grazing angle down a
  // wall, which is exactly where anisotropic filtering earns its keep.
  tex.anisotropy = 16;
  tex.colorSpace = space;
  return tex;
}

/**
 * The height field behind a finish's relief, or null without a canvas.
 *
 * From `bump` when the finish draws one, otherwise from the albedo's own
 * luminance — see `Finish.bump` for why that stands in for depth.
 */
function heightOf(finish: Finish): { data: Float32Array; w: number; h: number } | null {
  const canvas = paint(finish, finish.bump ?? finish.draw);
  if (!canvas) return null;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return { data: heightFromLuminance(img.data), w: canvas.width, h: canvas.height };
}

/** Sobel strength. Tuned once so a 6" shiplap reveal reads at 20 ft. */
const NORMAL_STRENGTH = 3.5;

/** Rougher in the recesses than on the faces — see `roughnessFromHeight`. */
const ROUGHNESS_SPREAD = 0.18;

function bake(
  finish: Finish,
  make: (field: { data: Float32Array; w: number; h: number }) => Uint8ClampedArray<ArrayBuffer>,
  space: THREE.ColorSpace,
): THREE.Texture | null {
  const field = heightOf(finish);
  if (!field || typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = field.w;
  canvas.height = field.h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.putImageData(new ImageData(make(field), field.w, field.h), 0, 0);
  return wrap(canvas, finish, space);
}

export function makeNormalMap(finish: Finish): THREE.Texture | null {
  return bake(
    finish,
    (f) => normalFromHeight(f.data, f.w, f.h, NORMAL_STRENGTH),
    THREE.NoColorSpace,
  );
}

export function makeRoughnessMap(finish: Finish): THREE.Texture | null {
  return bake(
    finish,
    (f) => roughnessFromHeight(f.data, finish.roughness, ROUGHNESS_SPREAD),
    THREE.NoColorSpace,
  );
}

const cache = new Map<string, THREE.MeshStandardMaterial>();

/** One material per finish, shared across every wall that uses it. */
export function finishMaterialFor(id: string): THREE.MeshStandardMaterial | null {
  const cached = cache.get(id);
  if (cached) return cached;
  const finish = FINISH_BY_ID.get(id);
  if (!finish) return null;

  const mat = new THREE.MeshStandardMaterial({
    color: "#ffffff",
    roughness: finish.roughness,
    metalness: finish.metalness,
  });
  const tex = makeTexture(finish);
  if (tex) {
    mat.map = tex;
    const relief = finish.relief ?? DEFAULT_RELIEF;
    if (relief > 0) {
      const normal = makeNormalMap(finish);
      if (normal) {
        mat.normalMap = normal;
        mat.normalScale = new THREE.Vector2(relief, relief);
      }
      const rough = makeRoughnessMap(finish);
      if (rough) mat.roughnessMap = rough;
    }
  } else {
    mat.color.set(finish.swatch);
  }
  cache.set(id, mat);
  return mat;
}

export function disposeFinishes(): void {
  for (const m of cache.values()) {
    m.map?.dispose();
    m.normalMap?.dispose();
    m.roughnessMap?.dispose();
    m.dispose();
  }
  cache.clear();
}
