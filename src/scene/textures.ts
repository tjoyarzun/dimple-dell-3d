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
  const at = (x: number, y: number): number =>
    height[((y + h) % h) * w + ((x + w) % w)] ?? 0;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx =
        at(x - 1, y - 1) + 2 * at(x - 1, y) + at(x - 1, y + 1) -
        (at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1));
      const dy =
        at(x - 1, y - 1) + 2 * at(x, y - 1) + at(x + 1, y - 1) -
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
  return {
    id,
    family: "Painted timber",
    label,
    tileFt: [6, 6 / 12],
    roughness: 0.9,
    metalness: 0,
    swatch: colour,
    draw: (ctx, w, h) => {
      ctx.fillStyle = colour;
      ctx.fillRect(0, 0, w, h);
      // A narrow shadow at the board joint, not a deep lap.
      ctx.fillStyle = "rgba(0,0,0,0.20)";
      ctx.fillRect(0, 0, w, Math.max(1, h * 0.10));
      ctx.fillStyle = "rgba(255,255,255,0.05)";
      ctx.fillRect(0, h * 0.10, w, Math.max(1, h * 0.08));
      grain(ctx, w, h, 6, seed);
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
): Finish {
  return {
    id,
    family: "Timber",
    label,
    tileFt: [boardFt, 8],
    roughness: 0.88,
    metalness: 0,
    swatch: colour,
    draw: (ctx, w, h) => {
      ctx.fillStyle = colour;
      ctx.fillRect(0, 0, w, h);
      const rnd = mulberry32(seed);
      ctx.strokeStyle = grainColour;
      ctx.globalAlpha = grainAlpha;
      for (let i = 0; i < 18; i++) {
        ctx.lineWidth = 0.5 + rnd() * 1.4;
        const x = rnd() * w;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.bezierCurveTo(
          x + (rnd() - 0.5) * w * 0.35,
          h / 3,
          x + (rnd() - 0.5) * w * 0.35,
          (2 * h) / 3,
          x,
          h,
        );
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      // The joint between boards.
      ctx.fillStyle = "rgba(0,0,0,0.30)";
      ctx.fillRect(0, 0, Math.max(1, w * 0.05), h);
      grain(ctx, w, h, 8, seed + 1);
    },
  };
}

export const FINISHES: Finish[] = [
  {
    id: "siding-lap",
    family: "Siding",
    label: 'Lap siding 8"',
    // Courses every 8"; the horizontal repeat only needs to break up butt joints.
    tileFt: [8, 8 / 12],
    roughness: 0.85,
    metalness: 0,
    swatch: "#cfcbc4",
    draw: (ctx, w, h) => {
      ctx.fillStyle = "#cfcbc4";
      ctx.fillRect(0, 0, w, h);
      // Shadow line under each course, and a highlight on the exposed face.
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, "rgba(0,0,0,0.16)");
      g.addColorStop(0.12, "rgba(255,255,255,0.06)");
      g.addColorStop(1, "rgba(0,0,0,0.03)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = "rgba(0,0,0,0.28)";
      ctx.lineWidth = Math.max(1, h * 0.045);
      ctx.beginPath();
      ctx.moveTo(0, 0.5);
      ctx.lineTo(w, 0.5);
      ctx.stroke();
      grain(ctx, w, h, 10, 1);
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
    family: "Render",
    label: "Stucco",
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
  verticalBoards("timber-larch", "Natural larch", "#c9a878", "#8a6a44", 0.30, 0.5, 25),
  verticalBoards("timber-ash", "Thermo ash, dark", "#6b5646", "#3a2c22", 0.40, 0.5, 27),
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
    family: "Render",
    label: "Lime render, white",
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
    family: "Render",
    label: "Render, greige",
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
    label: "Fibre cement panel",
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
    label: "Zinc, pale grey",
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
  paintedShiplap("paint-olive", "Olive grey", "#7d8271", 57),
  paintedShiplap("paint-slate", "Slate blue", "#8395a0", 59),
  paintedShiplap("paint-charcoal", "Charcoal", "#3b3f42", 61),
  paintedShiplap("paint-black", "Soft black", "#24262a", 63),
  paintedShiplap("paint-falu", "Falu red", "#8a4438", 65),
  paintedShiplap("paint-clay", "Clay", "#b98a76", 67),
];

export const FINISH_BY_ID = new Map(FINISHES.map((f) => [f.id, f]));

/** Families in the order they are declared, so the picker is stable. */
export const FINISH_FAMILIES = [...new Set(FINISHES.map((f) => f.family))];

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
