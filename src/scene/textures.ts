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
  /** Size of one tile in feet: [along the wall, up the wall]. */
  tileFt: [number, number];
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void;
  roughness: number;
  metalness: number;
  /** Shown in the palette before the texture renders. */
  swatch: string;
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
export const FINISHES: Finish[] = [
  {
    id: "siding-lap",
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
  },
  {
    id: "stucco",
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
    label: "Standing seam",
    // 16" pans, the spacing A103 calls for.
    tileFt: [16 / 12, 8],
    roughness: 0.5,
    metalness: 0.4,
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
  },
];

export const FINISH_BY_ID = new Map(FINISHES.map((f) => [f.id, f]));

/**
 * Render a finish to a repeating texture.
 *
 * `repeat` is set from the tile size in feet, which is what makes the pattern
 * land at true scale given ExtrudeGeometry's feet-valued UVs. Returns null off
 * the main thread or wherever canvas is unavailable, so callers fall back to a
 * flat colour rather than throwing.
 */
export function makeTexture(finish: Finish): THREE.Texture | null {
  if (typeof document === "undefined") return null;
  const [tw, th] = finish.tileFt;
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(8, Math.round(tw * PX_PER_FT));
  canvas.height = Math.max(8, Math.round(th * PX_PER_FT));
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  finish.draw(ctx, canvas.width, canvas.height);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1 / tw, 1 / th);
  tex.anisotropy = 4;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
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
  if (tex) mat.map = tex;
  else mat.color.set(finish.swatch);
  cache.set(id, mat);
  return mat;
}

export function disposeFinishes(): void {
  for (const m of cache.values()) {
    m.map?.dispose();
    m.dispose();
  }
  cache.clear();
}
