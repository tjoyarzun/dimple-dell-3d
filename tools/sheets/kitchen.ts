/**
 * Kitchen soffit drawing set: framing intent for the drywall boxes above the
 * 11 ft cabinets, up to the 13 ft kitchen ceiling.
 *
 *   npx tsx tools/sheets/kitchen.ts <save.json> <out.html>
 *
 * Walls, windows and the pantry door come from the model (read off A102).
 * Cabinet and appliance positions come from a save exported from the app —
 * they are the owner's layout, not the drawings', and the cabinet sizes are
 * placeholders until the cabinet shop sizes them. Heights (11 ft cabinets,
 * 13 ft ceiling) are the owner's, given 2026-11-15.
 *
 * Everything is laid out in a frame aligned with the cabinet wall:
 *   u  along wall A (the appliance + cabinet wall), feet
 *   v  out from wall A into the kitchen, feet
 * Wall B (the window wall with the tall cabinet) runs along v at the end of A.
 */
import { readFileSync, writeFileSync } from "node:fs";

type P = [number, number];
type Frame = { id: string; origin: P; rotationDeg: number };
type Wall = {
  id: string;
  level: string;
  frame: string;
  start: P;
  end: P;
  thickness: number;
  openings: { ref: string; offset: number; sill?: number | null }[];
};
type Opening = {
  kind: "door" | "window";
  width: number;
  height: number;
  sill: number | null;
  a501Mark: string | null;
};

const [savePath, outPath] = process.argv.slice(2);
if (!savePath || !outPath) throw new Error("usage: kitchen.ts <save.json> <out.html>");
const model = JSON.parse(readFileSync("src/model/house.model.json", "utf8")) as {
  frames: Frame[];
  walls: Wall[];
  openings: Record<string, Opening>;
};
const save = JSON.parse(readFileSync(savePath, "utf8")) as {
  name?: string;
  scheme: { p: unknown[][] };
};

/* ---------- owner's heights, inches ---------- */
const COUNTER = 36;
const CAB_TOP = 132; // 11'-0"
const CEIL = 156; // 13'-0"
/** Placeholder depth of the tall cabinets over the fridge and oven: in line with the base run. */
const COLUMN_DEPTH_IN = 25;
/** Assumed: panel-ready built-in refrigerators run 80-84" tall and sit flush with 24" cabinets. */
const FRIDGE_H = 84;
/** Assumed: the double wall oven sits in a tall cabinet, drawer below, bottom at 20". Set by the oven's cutout spec. */
const OVEN_BOT = 20;
/** Where the panel fridge's door meets its freezer drawer, for drawing the panels. */
const FRIDGE_SPLIT = 30;

/* ---------- geometry ---------- */
const frames = new Map(model.frames.map((f) => [f.id, f]));
const toPage = (p: P, f: Frame): P => {
  const t = (f.rotationDeg * Math.PI) / 180;
  return [
    p[0] * Math.cos(t) - p[1] * Math.sin(t) + f.origin[0],
    p[0] * Math.sin(t) + p[1] * Math.cos(t) + f.origin[1],
  ];
};
const wallById = (id: string) => {
  const w = model.walls.find((x) => x.id === id);
  if (!w) throw new Error(`wall ${id} not in the model — ids changed? re-read A102`);
  const f = frames.get(w.frame)!;
  return { ...w, a: toPage(w.start, f), b: toPage(w.end, f) };
};

// Wall A's exterior run (window Q) defines the frame.
const A_EXT = wallById("W-L2-562x315-070");
const O = A_EXT.a;
const len = Math.hypot(A_EXT.b[0] - O[0], A_EXT.b[1] - O[1]);
const U: P = [(A_EXT.b[0] - O[0]) / len, (A_EXT.b[1] - O[1]) / len];
const N: P = [U[1], -U[0]]; // into the kitchen
const uv = (p: P): P => [
  (p[0] - O[0]) * U[0] + (p[1] - O[1]) * U[1],
  (p[0] - O[0]) * N[0] + (p[1] - O[1]) * N[1],
];
const angA = (Math.atan2(U[1], U[0]) * 180) / Math.PI;

type W2 = {
  id: string;
  a: P;
  b: P;
  th: number;
  ops: { o: Opening; from: number; to: number; sill: number }[];
};
const walls: W2[] = model.walls
  .filter((w) => w.level === "L2")
  .map((w) => {
    const f = frames.get(w.frame)!;
    const a = uv(toPage(w.start, f));
    const b = uv(toPage(w.end, f));
    return {
      id: w.id,
      a,
      b,
      th: w.thickness,
      ops: w.openings.map((r) => {
        const o = model.openings[r.ref]!;
        return { o, from: r.offset, to: r.offset + o.width, sill: r.sill ?? o.sill ?? 0 };
      }),
    };
  })
  .filter((w) => [w.a, w.b].some(([x, y]) => x > -13 && x < 10 && y > -1.5 && y < 14));

const W = (id: string) => walls.find((w) => w.id === id)!;
const aInt = W("W-L2-564x308-070"); // wall A, interior run behind the appliances
const aExt = W("W-L2-562x315-070");
const ret = W("W-L2-564x304-160"); // the return that closes the appliance alcove
const bWall = W("W-L2-554x317-160"); // wall B, window R
const pantryWall = W("W-L2-564x302-070");

const faceA = (u: number) =>
  u < 0 ? (aInt.a[1] + aInt.b[1]) / 2 + aInt.th / 2 : (aExt.a[1] + aExt.b[1]) / 2 + aExt.th / 2;
const uRet = Math.max(ret.a[0], ret.b[0]) + ret.th / 2; // kitchen face of the return
const uB = (bWall.a[0] + bWall.b[0]) / 2 - bWall.th / 2; // kitchen face of wall B
const vBend = Math.max(bWall.a[1], bWall.b[1]); // where wall B stops and the living room begins

/** An opening's extent along u (wall A) or v (wall B). */
const opSpan = (w: W2, k: number) => {
  const op = w.ops[k]!;
  const d: P = [w.b[0] - w.a[0], w.b[1] - w.a[1]];
  const L = Math.hypot(d[0], d[1]);
  const p0: P = [w.a[0] + (d[0] * op.from) / L, w.a[1] + (d[1] * op.from) / L];
  const p1: P = [w.a[0] + (d[0] * op.to) / L, w.a[1] + (d[1] * op.to) / L];
  return { ...op, p0, p1 };
};
const winQ = opSpan(aExt, 0);
const winR = opSpan(bWall, 0);
const pantryDoor = opSpan(pantryWall, 0);

/* ---------- the owner's layout ---------- */
type Piece = {
  kind: string;
  at: P;
  w: number;
  d: number;
  h: number;
  rot: number;
  corners: P[];
  u0: number;
  u1: number;
  v0: number;
  v1: number;
};
const pieces: Piece[] = save.scheme.p
  .filter((r) => r[2] === "L2")
  .map((r) => {
    const [, kind, , x, y, w, d, h, rot] = r as [
      string,
      string,
      string,
      number,
      number,
      number,
      number,
      number,
      number,
    ];
    const t = (rot * Math.PI) / 180;
    const corners = (
      [
        [-w / 2, -d / 2],
        [w / 2, -d / 2],
        [w / 2, d / 2],
        [-w / 2, d / 2],
      ] as P[]
    ).map(([lx, ly]) =>
      uv([x + lx * Math.cos(t) - ly * Math.sin(t), y + lx * Math.sin(t) + ly * Math.cos(t)]),
    );
    const us = corners.map((c) => c[0]);
    const vs = corners.map((c) => c[1]);
    return {
      kind,
      at: uv([x, y]),
      w,
      d,
      h,
      rot,
      corners,
      u0: Math.min(...us),
      u1: Math.max(...us),
      v0: Math.min(...vs),
      v1: Math.max(...vs),
    };
  })
  .filter((p) => p.at[0] > -13 && p.at[0] < 10 && p.at[1] > -1 && p.at[1] < 12.5);

const onA = (p: Piece) =>
  Math.abs((((p.rot - angA) % 180) + 180) % 180) < 10 ||
  Math.abs((((p.rot - angA) % 180) + 180) % 180) > 170;
const kitchen = pieces.filter((p) => /^(cabinet-|fridge|double-oven|island)/.test(p.kind));
const one = (pred: (p: Piece) => boolean, what: string) => {
  const m = kitchen.filter(pred);
  if (m.length !== 1) throw new Error(`expected one ${what} in the save, found ${m.length}`);
  return m[0]!;
};
const oven = one((p) => p.kind === "double-oven", "double oven");
const fridge = one((p) => p.kind === "fridge", "fridge");
const uppersA = one((p) => p.kind === "cabinet-wall" && onA(p), "tall cabinet run on wall A");
const tallB = one((p) => p.kind === "cabinet-wall" && !onA(p), "tall cabinet on wall B");
const baseA = one((p) => p.kind === "cabinet-base" && onA(p), "base run on wall A");
const baseB = one((p) => p.kind === "cabinet-base" && !onA(p), "base run on wall B");
const island = kitchen.find((p) => p.kind === "island");

// The soffits, in plan. Column = over the oven and fridge; uppers = over the 11 ft run.
const colU0 = uRet;
const colU1 = fridge.u1;
const colDepth = COLUMN_DEPTH_IN / 12;
const upU0 = uppersA.u0;
const upU1 = uppersA.u1;
const upDepth = uppersA.d; // soffit depth = the cabinet's own depth, measured from the wall face
const bV0 = tallB.v0;
const bV1 = tallB.v1;
const bDepth = tallB.d;

/* ---------- formatting ---------- */
const ftin = (inch: number) => {
  const q = Math.round(inch * 2) / 2;
  const f = Math.floor(q / 12 + 1e-9);
  const i = q - f * 12;
  const whole = Math.floor(i + 1e-9);
  return `${f}′-${whole}${i - whole > 0.25 ? "½" : ""}″`;
};
const ftinF = (ft: number) => ftin(ft * 12);
const inch = (ft: number) => `${Math.round(ft * 12)}″`;
const f1 = (n: number) => n.toFixed(1);

const ACC = "#1f7a6d"; // new drywall
const HALO = `paint-order="stroke" stroke="#fff" stroke-width="3.2" stroke-linejoin="round"`;
const ACC_FILL = "#a9dccf";
const ACC_HATCH = "url(#hatchAcc)";
const ORG = "#c4501a";
const BLU = "#2f6fb5";
const INK = "#2b2b2e";
const CAB = { top: "#e7d9bd", front: "#d9c49e", side: "#c8b186" };
const APP = { top: "#c9cdd2", front: "#b6bbc1", side: "#a3a9b0" };
const defs = `<defs>
  <pattern id="hatchAcc" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="7" height="7" fill="${ACC_FILL}"/><line x1="0" y1="0" x2="0" y2="7" stroke="${ACC}" stroke-width="1"/></pattern>
  <pattern id="wallHatch" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="5" height="5" fill="#6d7076"/><line x1="0" y1="0" x2="0" y2="5" stroke="#4d5056" stroke-width="1"/></pattern>
  <pattern id="assumed" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)"><rect width="6" height="6" fill="#f3ead8"/><line x1="0" y1="0" x2="0" y2="6" stroke="#d6c39c" stroke-width="1"/></pattern>
  <marker id="tk" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M2,8L8,2" stroke="${BLU}" stroke-width="1.6"/></marker>
  <marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0,0L10,5L0,10z" fill="${INK}"/></marker>
</defs>`;
const T = (x: number, y: number, s: string, o = "") =>
  `<text x="${f1(x)}" y="${f1(y)}" ${o}>${s}</text>`;
const poly = (pts: P[], fill: string, stroke = INK, sw = 0.8, extra = "") =>
  `<polygon points="${pts.map((p) => `${f1(p[0])},${f1(p[1])}`).join(" ")}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}" stroke-linejoin="round" ${extra}/>`;
const line = (a: P, b: P, stroke = INK, sw = 0.8, extra = "") =>
  `<line x1="${f1(a[0])}" y1="${f1(a[1])}" x2="${f1(b[0])}" y2="${f1(b[1])}" stroke="${stroke}" stroke-width="${sw}" ${extra}/>`;
/** A dimension line between two points, label centred, offset perpendicular. */
function dim(
  a: P,
  b: P,
  label: string,
  off: number,
  opts: { color?: string; size?: number; bold?: boolean } = {},
): string {
  const c = opts.color ?? BLU;
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const L = Math.hypot(dx, dy);
  const nx = -dy / L;
  const ny = dx / L;
  const A: P = [a[0] + nx * off, a[1] + ny * off];
  const B: P = [b[0] + nx * off, b[1] + ny * off];
  const ang = (Math.atan2(dy, dx) * 180) / Math.PI;
  const mid: P = [(A[0] + B[0]) / 2 + nx * 7, (A[1] + B[1]) / 2 + ny * 7];
  const rot = ang > 90 || ang < -90 ? ang + 180 : ang;
  return `${line(a, A, c, 0.5, 'stroke-dasharray="2 2"')}${line(b, B, c, 0.5, 'stroke-dasharray="2 2"')}
    <line x1="${f1(A[0])}" y1="${f1(A[1])}" x2="${f1(B[0])}" y2="${f1(B[1])}" stroke="${c}" stroke-width="0.8" marker-start="url(#tk)" marker-end="url(#tk)"/>
    <text x="${f1(mid[0])}" y="${f1(mid[1])}" font-size="${opts.size ?? 9}" fill="${c}" text-anchor="middle" dominant-baseline="middle" ${opts.bold ? 'font-weight="700"' : ""} transform="rotate(${f1(rot)} ${f1(mid[0])} ${f1(mid[1])})">${label}</text>`;
}
const svg = (w: number, h: number, body: string, x0 = 0, y0 = 0) =>
  `<svg viewBox="${f1(x0)} ${f1(y0)} ${f1(w)} ${f1(h)}" width="100%" font-family="Helvetica, Arial, sans-serif">${defs}${body}</svg>`;

/* =================== K-1  isometric =================== */
function iso(): string {
  const a = (28 * Math.PI) / 180;
  const phi = (30 * Math.PI) / 180;
  const k = 30;
  const Pj = (u: number, v: number, hIn: number): P => {
    const X = u * Math.cos(a) + v * Math.sin(a);
    const d = -u * Math.sin(a) + v * Math.cos(a);
    return [X * k, (d * Math.sin(phi) - (hIn / 12) * Math.cos(phi)) * k];
  };
  const out: string[] = [];
  const pts: P[] = [];
  const add = (ps: P[], fill: string, stroke = INK, sw = 0.7, extra = "") => {
    pts.push(...ps);
    out.push(poly(ps, fill, stroke, sw, extra));
  };
  /** Visible faces of a box: top, the +v face, the -u face. */
  const box = (
    u0: number,
    u1: number,
    v0: number,
    v1: number,
    h0: number,
    h1: number,
    c: { top: string; front: string; side: string },
    stroke = INK,
    extra = "",
  ) => {
    add(
      [Pj(u0, v1, h0), Pj(u1, v1, h0), Pj(u1, v1, h1), Pj(u0, v1, h1)],
      c.front,
      stroke,
      0.7,
      extra,
    );
    add(
      [Pj(u0, v0, h0), Pj(u0, v1, h0), Pj(u0, v1, h1), Pj(u0, v0, h1)],
      c.side,
      stroke,
      0.7,
      extra,
    );
    add(
      [Pj(u0, v0, h1), Pj(u1, v0, h1), Pj(u1, v1, h1), Pj(u0, v1, h1)],
      c.top,
      stroke,
      0.7,
      extra,
    );
  };
  const fA0 = faceA(-1);
  const fA1 = faceA(1);
  // floor
  add(
    [Pj(uRet, fA0, 0), Pj(uB, fA1, 0), Pj(uB, vBend, 0), Pj(uRet, vBend, 0)],
    "#f4f0e8",
    "#c9c4ba",
  );
  // wall A face (interior run, then exterior run with window Q), wall B face with window R
  add([Pj(uRet, fA0, 0), Pj(0, fA0, 0), Pj(0, fA0, CEIL), Pj(uRet, fA0, CEIL)], "#ecebe8");
  add([Pj(0, fA1, 0), Pj(uB, fA1, 0), Pj(uB, fA1, CEIL), Pj(0, fA1, CEIL)], "#ecebe8");
  add(
    [
      Pj(winQ.p0[0], fA1, winQ.sill * 12),
      Pj(winQ.p1[0], fA1, winQ.sill * 12),
      Pj(winQ.p1[0], fA1, (winQ.sill + winQ.o.height) * 12),
      Pj(winQ.p0[0], fA1, (winQ.sill + winQ.o.height) * 12),
    ],
    "#c9d6df",
    "#5f6b75",
  );
  add([Pj(uB, fA1, 0), Pj(uB, vBend, 0), Pj(uB, vBend, CEIL), Pj(uB, fA1, CEIL)], "#e2e1dd");
  const rv0 = Math.min(winR.p0[1], winR.p1[1]);
  const rv1 = Math.max(winR.p0[1], winR.p1[1]);
  add(
    [
      Pj(uB, rv0, winR.sill * 12),
      Pj(uB, rv1, winR.sill * 12),
      Pj(uB, rv1, (winR.sill + winR.o.height) * 12),
      Pj(uB, rv0, (winR.sill + winR.o.height) * 12),
    ],
    "#c3d1db",
    "#5f6b75",
  );
  // the return wall closing the appliance alcove
  box(uRet - ret.th, uRet, fA0, Math.max(ret.a[1], ret.b[1]), 0, CEIL, {
    top: "#d9d8d4",
    front: "#e6e5e1",
    side: "#dcdbd7",
  });
  // wall B pieces, far to near
  box(baseB.u0, uB, baseB.v0, baseB.v1, 0, COUNTER, CAB);
  box(uB - bDepth, uB, bV0, bV1, COUNTER, CAB_TOP, CAB);
  // wall A pieces, right to left (the left ones are nearer)
  box(baseA.u0, baseA.u1, fA1, baseA.v1, 0, COUNTER, CAB);
  box(upU0, upU1, fA1, fA1 + upDepth, COUNTER, CAB_TOP, CAB);
  const ovenTop = OVEN_BOT + oven.h * 12;
  const ASSUMED = { top: "#f3ead8", front: "url(#assumed)", side: "#eadfc6" };
  const dash = 'stroke-dasharray="3 2"';
  box(fridge.u0, fridge.u1, fA0, fA0 + colDepth, 0, FRIDGE_H, CAB);
  out.push(
    line(
      Pj(fridge.u0, fA0 + colDepth, FRIDGE_SPLIT),
      Pj(fridge.u1, fA0 + colDepth, FRIDGE_SPLIT),
      "#8f7a52",
      0.7,
    ),
  );
  box(fridge.u0, fridge.u1, fA0, fA0 + colDepth, FRIDGE_H, CAB_TOP, ASSUMED, "#9b8a66", dash);
  box(oven.u0, oven.u1, fA0, fA0 + colDepth, 0, OVEN_BOT, ASSUMED, "#9b8a66", dash);
  box(oven.u0, oven.u1, fA0, fA0 + colDepth, OVEN_BOT, ovenTop, APP);
  box(oven.u0, oven.u1, fA0, fA0 + colDepth, ovenTop, CAB_TOP, ASSUMED, "#9b8a66", dash);
  // soffits
  const sof = { top: "#cfeee6", front: ACC_HATCH, side: "#8fcbbd" };
  box(uB - bDepth, uB, bV0, bV1, CAB_TOP, CEIL, sof, ACC);
  box(upU0, upU1, fA1, fA1 + upDepth, CAB_TOP, CEIL, sof, ACC);
  box(colU0, colU1, fA0, fA0 + colDepth, CAB_TOP, CEIL, sof, ACC);
  // ceiling line along the walls
  out.push(
    line(Pj(uRet, fA0, CEIL), Pj(uB, fA1, CEIL), INK, 1.2),
    line(Pj(uB, fA1, CEIL), Pj(uB, vBend, CEIL), INK, 1.2),
  );

  // Labels sit in the margins, left or right of the drawing, with leaders in.
  const gx = pts.map((p) => p[0]);
  const gy = pts.map((p) => p[1]);
  const minX = Math.min(...gx);
  const maxX = Math.max(...gx);
  const minY = Math.min(...gy);
  type Lab = { at: P; side: "L" | "R" | "T"; text: string; color: string };
  const labs: Lab[] = [
    {
      at: Pj((upU0 + upU1) / 2, fA1 + upDepth, (CAB_TOP + CEIL) / 2),
      side: "T",
      text: "NEW DRYWALL SOFFIT — 11′-0″ to 13′-0″",
      color: ACC,
    },
    {
      at: Pj((colU0 + colU1) / 2, fA0 + colDepth, (CAB_TOP + CEIL) / 2),
      side: "L",
      text: "Soffit over the appliance column",
      color: ACC,
    },
    {
      at: Pj((oven.u0 + oven.u1) / 2, fA0 + colDepth, 105),
      side: "L",
      text: "Cabinets above + below (assumed)",
      color: "#7a6a48",
    },
    {
      at: Pj((oven.u0 + oven.u1) / 2, fA0 + colDepth, 45),
      side: "L",
      text: "Double oven in a tall cabinet",
      color: INK,
    },
    {
      at: Pj((fridge.u0 + fridge.u1) / 2, fA0 + colDepth, 15),
      side: "L",
      text: "Panel-ready fridge, flush with the cabinets",
      color: INK,
    },
    {
      at: Pj(uRet - ret.th / 2, Math.max(ret.a[1], ret.b[1]), 70),
      side: "L",
      text: "Existing wall · pantry door beyond",
      color: INK,
    },
    {
      at: Pj(tallB.u0, (bV0 + bV1) / 2, (CAB_TOP + CEIL) / 2),
      side: "R",
      text: "Box over the tall cabinet only",
      color: ACC,
    },
    {
      at: Pj(uB, (fA1 + vBend) / 2, CEIL),
      side: "R",
      text: "Ceiling line, 13′-0″ (ceiling not drawn)",
      color: INK,
    },
    {
      at: Pj(tallB.u0, (bV0 + bV1) / 2, 80),
      side: "R",
      text: "Tall cabinet to 11′-0″",
      color: INK,
    },
    {
      at: Pj((upU0 + upU1) / 2 + 1.2, fA1 + upDepth, 80),
      side: "R",
      text: "Tall cabinets to 11′-0″",
      color: INK,
    },
  ];
  const textW = (t: string) => t.length * 7.2;
  let x0 = minX;
  let x1 = maxX;
  let y0 = minY;
  for (const side of ["L", "R"] as const) {
    const mine = labs.filter((l) => l.side === side).sort((a, b) => a.at[1] - b.at[1]);
    let last = -Infinity;
    for (const l of mine) {
      const y = Math.max(l.at[1], last + 20);
      last = y;
      const tx = side === "L" ? minX - 18 : maxX + 18;
      out.push(
        `<polyline points="${f1(l.at[0])},${f1(l.at[1])} ${f1(tx + (side === "L" ? 6 : -6))},${f1(y)} ${f1(tx)},${f1(y)}" fill="none" stroke="${l.color}" stroke-width="0.6"/>`,
        `<circle cx="${f1(l.at[0])}" cy="${f1(l.at[1])}" r="1.8" fill="${l.color}"/>`,
        T(
          tx + (side === "L" ? -3 : 3),
          y + 3.5,
          l.text,
          `font-size="13" fill="${l.color}" font-weight="600" text-anchor="${side === "L" ? "end" : "start"}"`,
        ),
      );
      if (side === "L") x0 = Math.min(x0, tx - 6 - textW(l.text));
      else x1 = Math.max(x1, tx + 6 + textW(l.text));
    }
  }
  for (const l of labs.filter((q) => q.side === "T")) {
    const y = minY - 18;
    out.push(
      line(l.at, [l.at[0], y + 4], l.color, 0.6),
      `<circle cx="${f1(l.at[0])}" cy="${f1(l.at[1])}" r="1.8" fill="${l.color}"/>`,
      T(
        l.at[0],
        y,
        l.text,
        `font-size="14" fill="${l.color}" font-weight="700" text-anchor="middle"`,
      ),
    );
    y0 = Math.min(y0, y - 14);
  }
  return svg(x1 - x0 + 10, Math.max(...gy) - y0 + 10, out.join(""), x0 - 5, y0);
}

/* =================== K-2 / K-5  plan & ceiling plan =================== */
const PS = 34; // px per ft
const PU0 = -12.2;
const PU1 = uB + 1.6;
const PV0 = -1.2;
const PV1 = vBend + 1.8;
const X = (u: number) => (u - PU0) * PS;
const Y = (v: number) => (v - PV0) * PS;
const XY = (p: P): P => [X(p[0]), Y(p[1])];

function wallsPlan(light = false): string {
  const out: string[] = [];
  for (const w of walls) {
    const d: P = [w.b[0] - w.a[0], w.b[1] - w.a[1]];
    const L = Math.hypot(d[0], d[1]);
    const t: P = [d[0] / L, d[1] / L];
    const n: P = [-t[1], t[0]];
    const cuts = w.ops.map((o) => [o.from, o.to] as const).sort((p, q) => p[0] - q[0]);
    let s = 0;
    const seg = (s0: number, s1: number) => {
      if (s1 - s0 < 0.01) return;
      const p = (s: number, side: number): P =>
        XY([
          w.a[0] + t[0] * s + (n[0] * side * w.th) / 2,
          w.a[1] + t[1] * s + (n[1] * side * w.th) / 2,
        ]);
      out.push(
        poly(
          [p(s0, -1), p(s1, -1), p(s1, 1), p(s0, 1)],
          light ? "#9a9da2" : "url(#wallHatch)",
          light ? "#7d8086" : "#2b2b2e",
          0.6,
        ),
      );
    };
    for (const [a, b] of cuts) {
      seg(s, a);
      s = b;
    }
    seg(s, L);
    for (const o of w.ops) {
      const p = (s: number, side: number): P =>
        XY([
          w.a[0] + t[0] * s + (n[0] * side * w.th) / 2,
          w.a[1] + t[1] * s + (n[1] * side * w.th) / 2,
        ]);
      if (o.o.kind === "window") {
        out.push(
          poly([p(o.from, -1), p(o.to, -1), p(o.to, 1), p(o.from, 1)], "#ffffff", "#5f6b75", 0.6),
        );
        out.push(line(p(o.from, 0), p(o.to, 0), "#5f6b75", 0.8));
      } else {
        out.push(
          line(p(o.from, -1), p(o.from, 1), "#5f6b75", 0.6),
          line(p(o.to, -1), p(o.to, 1), "#5f6b75", 0.6),
        );
      }
    }
  }
  return out.join("");
}

function pieceRect(p: Piece, fill: string, stroke = INK, sw = 0.8, extra = "") {
  return poly(p.corners.map(XY), fill, stroke, sw, extra);
}

function plan(): string {
  const o: string[] = [wallsPlan()];
  const fA0 = faceA(-1);
  const fA1 = faceA(1);
  if (island)
    o.push(
      pieceRect(island, "none", "#a9adb2", 0.8, 'stroke-dasharray="4 3"'),
      T(
        ...XY(island.at),
        "island (for reference)",
        `font-size="9" fill="#8a8e93" text-anchor="middle"`,
      ),
    );
  o.push(pieceRect(baseB, CAB.top), pieceRect(baseA, CAB.top));
  for (const t of [uppersA, tallB]) {
    o.push(pieceRect(t, CAB.front));
    o.push(
      line(XY(t.corners[0]!), XY(t.corners[2]!), "#8f7a52", 0.5),
      line(XY(t.corners[1]!), XY(t.corners[3]!), "#8f7a52", 0.5),
    );
  }
  const fA = faceA(-1);
  const colRect = (p: Piece): P[] => [
    [p.u0, fA],
    [p.u1, fA],
    [p.u1, fA + colDepth],
    [p.u0, fA + colDepth],
  ];
  o.push(poly(colRect(oven).map(XY), APP.top), poly(colRect(fridge).map(XY), CAB.front));
  o.push(
    T(
      X((oven.u0 + oven.u1) / 2),
      Y(fA + colDepth / 2),
      "OVEN",
      `font-size="8.5" text-anchor="middle" dominant-baseline="middle" fill="${INK}"`,
    ),
  );
  o.push(
    T(
      X((fridge.u0 + fridge.u1) / 2),
      Y(fA + colDepth / 2),
      "FRIDGE (panel)",
      `font-size="8.5" text-anchor="middle" dominant-baseline="middle" fill="${INK}"`,
    ),
  );
  // soffits above (dashed outline + hatch)
  const sofs: P[][] = [
    [
      [colU0, fA0],
      [colU1, fA0],
      [colU1, fA0 + colDepth],
      [colU0, fA0 + colDepth],
    ],
    [
      [upU0, fA1],
      [upU1, fA1],
      [upU1, fA1 + upDepth],
      [upU0, fA1 + upDepth],
    ],
    [
      [uB - bDepth, bV0],
      [uB, bV0],
      [uB, bV1],
      [uB - bDepth, bV1],
    ],
  ];
  for (const s of sofs)
    o.push(poly(s.map(XY), ACC_HATCH, ACC, 1.2, 'stroke-dasharray="6 3" fill-opacity="0.55"'));
  // labels
  o.push(
    T(
      X((upU0 + upU1) / 2),
      Y(fA1 + upDepth) + 26,
      "tall cabinets to 11′-0″",
      `font-size="9" text-anchor="middle" fill="#6b5a38"`,
    ),
  );
  o.push(
    T(
      X(uB - bDepth) - 6,
      Y((bV0 + bV1) / 2),
      "tall cab. to 11′",
      `font-size="9" text-anchor="end" fill="#6b5a38" dominant-baseline="middle"`,
    ),
  );
  o.push(
    T(
      X((baseA.u0 + baseA.u1) / 2) + 40,
      Y(baseA.v1) + 14,
      "base cabinets + counter",
      `font-size="9" text-anchor="middle" fill="#6b5a38"`,
    ),
  );
  o.push(
    T(
      X(winQ.p0[0] + winQ.o.width / 2),
      Y(-0.9),
      `window ${winQ.o.a501Mark ?? ""}`,
      `font-size="9" text-anchor="middle" fill="#5f6b75"`,
    ),
  );
  o.push(
    T(
      X(uB) + 22,
      Y((winR.p0[1] + winR.p1[1]) / 2),
      `window ${winR.o.a501Mark ?? ""}`,
      `font-size="9" fill="#5f6b75" dominant-baseline="middle" transform="rotate(90 ${f1(X(uB) + 22)} ${f1(Y((winR.p0[1] + winR.p1[1]) / 2))})" text-anchor="middle"`,
    ),
  );
  o.push(
    T(
      X((pantryDoor.p0[0] + pantryDoor.p1[0]) / 2),
      Y(pantryDoor.p0[1]) + 22,
      "pantry door",
      `font-size="9" text-anchor="middle" fill="#5f6b75"`,
    ),
  );
  o.push(
    T(
      X(1.5),
      Y(vBend + 1.2),
      "LIVING ROOM beyond",
      `font-size="9" fill="#8a8e93" letter-spacing=".08em"`,
    ),
  );
  // elevation markers
  const mark = (at: P, letter: string, dir: P) => {
    const [x, y] = XY(at);
    return `<g><circle cx="${f1(x)}" cy="${f1(y)}" r="11" fill="#fff" stroke="${INK}" stroke-width="1.2"/>${T(x, y + 4, letter, `font-size="12" font-weight="700" text-anchor="middle"`)}<path d="M${f1(x + dir[0] * 11)},${f1(y + dir[1] * 11)} l${f1(dir[0] * 9 - dir[1] * 6)},${f1(dir[1] * 9 + dir[0] * 6)} l${f1(dir[1] * 12)},${f1(-dir[0] * 12)} z" fill="${INK}"/></g>`;
  };
  o.push(mark([-2.5, 5.2], "A", [0, -1]), mark([4.6, 9.4], "B", [1, 0]));
  // dimensions along wall A (above), and the soffit depths
  const yA = fA0;
  o.push(dim(XY([uRet, yA]), XY([oven.u1, yA]), inch(oven.u1 - uRet), -46));
  o.push(dim(XY([fridge.u0, yA]), XY([fridge.u1, yA]), inch(fridge.u1 - fridge.u0), -46));
  o.push(dim(XY([upU0, yA]), XY([upU1, yA]), inch(upU1 - upU0), -46));
  o.push(
    dim(XY([colU0, yA]), XY([upU1, yA]), `soffit ${ftinF(upU1 - colU0)}`, -66, {
      color: ACC,
      bold: true,
    }),
  );
  o.push(
    dim(XY([colU0 + 0.3, fA0]), XY([colU0 + 0.3, fA0 + colDepth]), inch(colDepth), 14, {
      color: ACC,
    }),
  );
  o.push(
    dim(XY([upU1 - 0.3, fA1]), XY([upU1 - 0.3, fA1 + upDepth]), inch(upDepth), -14, { color: ACC }),
  );
  o.push(
    dim(XY([uB, bV0]), XY([uB, bV1]), `${inch(bV1 - bV0)} cab. + soffit`, -40, { color: ACC }),
  );
  o.push(
    dim(
      XY([uB, Math.max(winR.p0[1], winR.p1[1])]),
      XY([uB, bV0]),
      inch(bV0 - Math.max(winR.p0[1], winR.p1[1])),
      -40,
    ),
  );
  return svg((PU1 - PU0) * PS, (PV1 - PV0) * PS + 90, o.join(""), 0, -80);
}

function ceilingPlan(): string {
  const o: string[] = [];
  const fA0 = faceA(-1);
  const fA1 = faceA(1);
  const retFront = Math.max(ret.a[1], ret.b[1]);
  // 13' ceiling field
  const field: P[] = [
    [uRet, fA0],
    [0, fA0],
    [0, fA1],
    [uB, fA1],
    [uB, vBend],
    [PU0 + 0.6, vBend],
    [PU0 + 0.6, retFront],
    [uRet - ret.th, retFront],
  ];
  o.push(poly(field.map(XY), "#f6f3ec", "none"));
  o.push(wallsPlan(true));
  // soffits
  const sofs: { pts: P[]; lab: string }[] = [
    {
      pts: [
        [colU0, fA0],
        [colU1, fA0],
        [colU1, fA0 + colDepth],
        [colU0, fA0 + colDepth],
      ],
      lab: "",
    },
    {
      pts: [
        [upU0, fA1],
        [upU1, fA1],
        [upU1, fA1 + upDepth],
        [upU0, fA1 + upDepth],
      ],
      lab: "",
    },
    {
      pts: [
        [uB - bDepth, bV0],
        [uB, bV0],
        [uB, bV1],
        [uB - bDepth, bV1],
      ],
      lab: "",
    },
  ];
  for (const s of sofs) o.push(poly(s.pts.map(XY), ACC_HATCH, ACC, 1.4));
  o.push(
    T(
      X((colU0 + upU1) / 2),
      Y(fA1 + Math.max(colDepth, upDepth)) + 18,
      "SOFFIT ABOVE — bottom at 11′-0″, face flush with cabinet doors",
      `font-size="9.5" font-weight="700" fill="${ACC}" text-anchor="middle"`,
    ),
  );
  o.push(
    T(
      X(uB - bDepth) - 8,
      Y((bV0 + bV1) / 2) - 6,
      "SOFFIT — bottom at 11′-0″",
      `font-size="9.5" font-weight="700" fill="${ACC}" text-anchor="end"`,
    ),
  );
  o.push(
    T(
      X(uB - bDepth) - 8,
      Y((bV0 + bV1) / 2) + 7,
      "ends flush with the cabinet",
      `font-size="9" fill="${ACC}" text-anchor="end"`,
    ),
  );
  // big label
  o.push(
    T(
      X(-1.8),
      Y(5.2),
      "KITCHEN CEILING",
      `font-size="13" font-weight="700" text-anchor="middle" letter-spacing=".08em"`,
    ),
  );
  o.push(
    T(
      X(-1.8),
      Y(5.2) + 17,
      "flat drywall at 13′-0″ above finished floor",
      `font-size="10.5" text-anchor="middle"`,
    ),
  );
  o.push(
    T(
      X(-1.8),
      Y(5.2) + 31,
      "(lower than the living room ceiling)",
      `font-size="9.5" text-anchor="middle" fill="#5a5e63"`,
    ),
  );
  o.push(
    line(XY([PU0 + 0.6, retFront]), XY([PU0 + 0.6, vBend]), ORG, 1.4, 'stroke-dasharray="9 4"'),
  );
  // step to the living room
  o.push(line(XY([PU0 + 0.6, vBend]), XY([uB, vBend]), ORG, 1.6, 'stroke-dasharray="9 4"'));
  o.push(
    T(
      X(-6),
      Y(vBend) + 15,
      "Ceiling steps UP to the living room — line assumed at the end of wall B · height by architect · CONFIRM",
      `font-size="9" fill="${ORG}" font-weight="600"`,
    ),
  );
  o.push(
    T(
      X(PU0 + 0.9),
      Y((retFront + vBend) / 2),
      "← limit of the 13′ ceiling toward the entry: not set — CONFIRM",
      `font-size="9" fill="${ORG}" font-weight="600"`,
    ),
  );
  o.push(
    T(
      X(1.5),
      Y(vBend + 1.2),
      "LIVING ROOM — higher ceiling",
      `font-size="9" fill="#8a8e93" letter-spacing=".08em"`,
    ),
  );
  return svg((PU1 - PU0) * PS, (PV1 - PV0) * PS + 10, o.join(""), 0, -10);
}

/* =================== elevations =================== */
const EZ = 3.0; // px per inch

/** Shared elevation chrome: floor line, ceiling band, height dims on the left. */
function elevFrame(x0: number, x1: number, extraLeft = 0) {
  const H = (h: number) => (CEIL + 24 - h) * EZ;
  const o: string[] = [];
  o.push(
    poly(
      [
        [x0 - 6, H(CEIL)],
        [x1 + 6, H(CEIL)],
        [x1 + 6, H(CEIL + 12)],
        [x0 - 6, H(CEIL + 12)],
      ],
      "url(#wallHatch)",
      INK,
      0.6,
    ),
  );
  o.push(
    T(
      (x0 + x1) / 2,
      H(CEIL + 12) - 6,
      "CEILING 13′-0″ (flat drywall)",
      `font-size="10" text-anchor="middle" font-weight="600"`,
    ),
  );
  o.push(line([x0 - 30, H(0)], [x1 + 30, H(0)], INK, 1.6));
  o.push(T(x0 - 30, H(0) + 14, "FINISHED FLOOR 0′-0″", `font-size="9"`));
  const dx = x0 - 34 - extraLeft;
  for (const [h0, h1, lab, c] of [
    [0, COUNTER, ftin(COUNTER), BLU],
    [COUNTER, CAB_TOP, ftin(CAB_TOP - COUNTER), BLU],
    [CAB_TOP, CEIL, ftin(CEIL - CAB_TOP), ACC],
  ] as const) {
    o.push(dim([dx, H(h0)], [dx, H(h1)], lab, 0, { color: c, bold: c === ACC }));
  }
  o.push(
    dim([dx - 30, H(0)], [dx - 30, H(CAB_TOP)], `${ftin(CAB_TOP)} cabinet top`, 0, { color: BLU }),
  );
  o.push(dim([dx - 60, H(0)], [dx - 60, H(CEIL)], `${ftin(CEIL)} ceiling`, 0, { color: BLU }));
  return { H, chrome: o.join("") };
}

function doorsGrid(
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  cols: number,
  rows: number,
  stroke = "#8f7a52",
) {
  const o: string[] = [];
  for (let c = 1; c < cols; c++)
    o.push(line([x0 + ((x1 - x0) * c) / cols, y0], [x0 + ((x1 - x0) * c) / cols, y1], stroke, 0.6));
  for (let r = 1; r < rows; r++)
    o.push(line([x0, y0 + ((y1 - y0) * r) / rows], [x1, y0 + ((y1 - y0) * r) / rows], stroke, 0.6));
  return o.join("");
}

/** A numbered orange marker at a gap the cabinet shop should close, keyed to a note under the drawing. */
const gapMark = (x: number, y: number, n: number) =>
  `<g><circle cx="${f1(x)}" cy="${f1(y)}" r="9" fill="${ORG}"/>${T(x, y + 4, String(n), `font-size="11" font-weight="700" fill="#fff" text-anchor="middle"`)}</g>`;
const gapNotes = (x: number, y: number, notes: string[][]) => {
  const o: string[] = [];
  let row = 0;
  notes.forEach((lines, i) => {
    o.push(gapMark(x + 9, y + row * 14 - 4, i + 1));
    for (const l of lines) o.push(T(x + 24, y + row++ * 14, l, `font-size="10" fill="${ORG}"`));
    row += 0.4;
  });
  return o.join("");
};

function elevA(): string {
  const U0 = uRet - 1.2;
  const U1 = uB + 0.8;
  const XE = (u: number) => (u - U0) * 12 * EZ + 150;
  const { H, chrome } = elevFrame(XE(uRet), XE(uB));
  const o: string[] = [chrome];
  // wall face
  o.push(
    poly(
      [
        [XE(uRet), H(0)],
        [XE(uB), H(0)],
        [XE(uB), H(CEIL)],
        [XE(uRet), H(CEIL)],
      ],
      "#f2f1ee",
      "none",
    ),
  );
  // return wall + wall B in section
  o.push(
    poly(
      [
        [XE(uRet - ret.th), H(0)],
        [XE(uRet), H(0)],
        [XE(uRet), H(CEIL)],
        [XE(uRet - ret.th), H(CEIL)],
      ],
      "url(#wallHatch)",
      INK,
      0.6,
    ),
  );
  o.push(
    poly(
      [
        [XE(uB), H(0)],
        [XE(uB + bWall.th), H(0)],
        [XE(uB + bWall.th), H(CEIL)],
        [XE(uB), H(CEIL)],
      ],
      "url(#wallHatch)",
      INK,
      0.6,
    ),
  );
  // window Q
  const qs = winQ.sill * 12;
  const qh = (winQ.sill + winQ.o.height) * 12;
  o.push(
    poly(
      [
        [XE(winQ.p0[0]), H(qs)],
        [XE(winQ.p1[0]), H(qs)],
        [XE(winQ.p1[0]), H(qh)],
        [XE(winQ.p0[0]), H(qh)],
      ],
      "#d3dfe7",
      "#5f6b75",
      1,
    ),
  );
  o.push(
    T(
      XE((winQ.p0[0] + winQ.p1[0]) / 2),
      H(qh) - 8,
      `window ${winQ.o.a501Mark ?? ""} ${inch(winQ.o.width)}×${inch(winQ.o.height)}`,
      `font-size="9" text-anchor="middle" fill="#5f6b75"`,
    ),
  );
  // base run + counter
  o.push(
    poly(
      [
        [XE(baseA.u0), H(0)],
        [XE(baseA.u1), H(0)],
        [XE(baseA.u1), H(COUNTER - 1.5)],
        [XE(baseA.u0), H(COUNTER - 1.5)],
      ],
      CAB.front,
    ),
  );
  o.push(
    doorsGrid(
      XE(baseA.u0),
      XE(baseA.u1),
      H(COUNTER - 1.5),
      H(4),
      Math.round(((baseA.u1 - baseA.u0) * 12) / 20),
      1,
    ),
  );
  o.push(
    poly(
      [
        [XE(baseA.u0) - 3, H(COUNTER - 1.5)],
        [XE(Math.max(baseA.u1, uB)), H(COUNTER - 1.5)],
        [XE(Math.max(baseA.u1, uB)), H(COUNTER)],
        [XE(baseA.u0) - 3, H(COUNTER)],
      ],
      "#efeeea",
    ),
  );
  // the appliance column: oven in a tall cabinet, panel-ready fridge, cabinets above both
  const ovenTop = OVEN_BOT + oven.h * 12;
  const rectE = (
    u0: number,
    u1: number,
    h0: number,
    h1: number,
    fill: string,
    stroke = INK,
    sw = 0.8,
    extra = "",
  ) =>
    poly(
      [
        [XE(u0), H(h0)],
        [XE(u1), H(h0)],
        [XE(u1), H(h1)],
        [XE(u0), H(h1)],
      ],
      fill,
      stroke,
      sw,
      extra,
    );
  const dash = 'stroke-dasharray="4 2"';
  o.push(rectE(oven.u0, oven.u1, 0, OVEN_BOT, "url(#assumed)", "#9b8a66", 0.8, dash));
  o.push(rectE(oven.u0, oven.u1, OVEN_BOT, ovenTop, APP.front));
  o.push(
    line(
      [XE(oven.u0), H((OVEN_BOT + ovenTop) / 2)],
      [XE(oven.u1), H((OVEN_BOT + ovenTop) / 2)],
      INK,
      0.7,
    ),
  );
  for (const hh of [ovenTop - 4, (OVEN_BOT + ovenTop) / 2 - 4])
    o.push(line([XE(oven.u0) + 8, H(hh)], [XE(oven.u1) - 8, H(hh)], INK, 1.4));
  o.push(
    T(
      XE((oven.u0 + oven.u1) / 2),
      H((OVEN_BOT + (OVEN_BOT + ovenTop) / 2) / 2) + 4,
      "DOUBLE OVEN",
      `font-size="9" text-anchor="middle" font-weight="600"`,
    ),
  );
  o.push(rectE(oven.u0, oven.u1, ovenTop, CAB_TOP, "url(#assumed)", "#9b8a66", 0.8, dash));
  o.push(rectE(fridge.u0, fridge.u1, 0, FRIDGE_H, CAB.front));
  o.push(line([XE(fridge.u0), H(FRIDGE_SPLIT)], [XE(fridge.u1), H(FRIDGE_SPLIT)], "#8f7a52", 0.8));
  o.push(
    line(
      [XE(fridge.u0) + 6, H(FRIDGE_SPLIT + 30)],
      [XE(fridge.u0) + 6, H(FRIDGE_H - 12)],
      INK,
      1.6,
    ),
    line(
      [XE(fridge.u0) + 10, H(FRIDGE_SPLIT - 4)],
      [XE(fridge.u1) - 10, H(FRIDGE_SPLIT - 4)],
      INK,
      1.6,
    ),
  );
  for (const [i, t] of ["PANEL-READY", "FRIDGE", "panels match", "the cabinets"].entries())
    o.push(
      T(
        XE((fridge.u0 + fridge.u1) / 2),
        H(FRIDGE_H / 2 + 14) + i * 12,
        t,
        `font-size="${i < 2 ? 9 : 8.5}" text-anchor="middle" ${i < 2 ? 'font-weight="700"' : 'fill="#5a4a2c"'}`,
      ),
    );
  o.push(rectE(fridge.u0, fridge.u1, FRIDGE_H, CAB_TOP, "url(#assumed)", "#9b8a66", 0.8, dash));
  o.push(
    T(
      XE((oven.u0 + fridge.u1) / 2),
      H((FRIDGE_H + CAB_TOP) / 2),
      "cabinets above and",
      `font-size="9" text-anchor="middle" fill="#6b5a38" ${HALO}`,
    ),
  );
  o.push(
    T(
      XE((oven.u0 + fridge.u1) / 2),
      H((FRIDGE_H + CAB_TOP) / 2) + 12,
      "below (assumed)",
      `font-size="9" text-anchor="middle" fill="#6b5a38" ${HALO}`,
    ),
  );
  o.push(
    dim(
      [XE(fridge.u1) - 14, H(0)],
      [XE(fridge.u1) - 14, H(FRIDGE_H)],
      `${ftin(FRIDGE_H)} assumed`,
      0,
    ),
  );
  // tall run to 11'
  o.push(
    poly(
      [
        [XE(upU0), H(COUNTER)],
        [XE(upU1), H(COUNTER)],
        [XE(upU1), H(CAB_TOP)],
        [XE(upU0), H(CAB_TOP)],
      ],
      CAB.front,
    ),
  );
  o.push(doorsGrid(XE(upU0), XE(upU1), H(CAB_TOP), H(COUNTER), 3, 2));
  o.push(
    T(
      XE(colU1) + 6,
      H(CAB_TOP - 20),
      "← finished end panel on the",
      `font-size="8.5" fill="#5a4a2c" ${HALO}`,
    ),
  );
  o.push(
    T(
      XE(colU1) + 6,
      H(CAB_TOP - 20) + 11,
      "column's exposed 12″ side",
      `font-size="8.5" fill="#5a4a2c" ${HALO}`,
    ),
  );
  // soffit
  o.push(
    poly(
      [
        [XE(colU0), H(CAB_TOP)],
        [XE(upU1), H(CAB_TOP)],
        [XE(upU1), H(CEIL)],
        [XE(colU0), H(CEIL)],
      ],
      ACC_HATCH,
      ACC,
      1.4,
    ),
  );
  o.push(line([XE(colU1), H(CAB_TOP)], [XE(colU1), H(CEIL)], ACC, 1, 'stroke-dasharray="3 2"'));
  o.push(
    T(
      XE((colU0 + upU1) / 2),
      H((CAB_TOP + CEIL) / 2) + 4,
      "NEW DRYWALL SOFFIT — face in the plane of the cabinet doors",
      `font-size="10" text-anchor="middle" font-weight="700" fill="#0f4a41" ${HALO}`,
    ),
  );
  o.push(
    T(
      XE(colU1) + 5,
      H(CAB_TOP) - 7,
      `face steps back ${inch(colDepth - upDepth)} here, with the cabinets`,
      `font-size="8.5" fill="${ACC}" font-weight="600" ${HALO}`,
    ),
  );
  o.push(T(XE(uRet) + 4, H(CEIL) + 10, "", ""));
  // dims along the bottom
  const yD = H(0) + 30;
  o.push(dim([XE(uRet), yD], [XE(oven.u1), yD], inch(oven.u1 - uRet), 0));
  o.push(dim([XE(fridge.u0), yD], [XE(fridge.u1), yD], inch(fridge.u1 - fridge.u0), 0));
  o.push(dim([XE(upU0), yD], [XE(upU1), yD], inch(upU1 - upU0), 0));
  o.push(dim([XE(upU1), yD], [XE(winQ.p0[0]), yD], inch(winQ.p0[0] - upU1), 0));
  o.push(
    dim(
      [XE(colU0), yD + 32],
      [XE(upU1), yD + 32],
      `soffit ${ftinF(upU1 - colU0)} — wall to end of cabinets`,
      0,
      { color: ACC, bold: true },
    ),
  );
  o.push(
    T(
      XE(uRet - ret.th),
      H(CEIL + 12) - 6,
      "existing wall · pantry door beyond ↓",
      `font-size="8.5" fill="#5a5e63"`,
    ),
  );
  o.push("");
  o.push(
    T(
      XE(uB + bWall.th),
      H(CEIL + 12) - 6,
      "wall B ↓",
      `font-size="8.5" fill="#5a5e63" text-anchor="end"`,
    ),
  );
  o.push(gapMark((XE(upU1) + XE(winQ.p0[0])) / 2, H(CAB_TOP - 14), 1));
  o.push(
    gapNotes(XE(uRet), H(0) + 92, [
      [
        `~${inch(winQ.p0[0] - upU1)} gap between the cabinets and window ${winQ.o.a501Mark ?? ""}: close it. Run the cabinet and soffit to the window trim with a filler,`,
        "or leave a deliberate reveal that matches the trim width. Settle with the cabinet shop before framing.",
      ],
    ]),
  );
  const W0 = XE(U0) - 140;
  return svg(XE(U1) - W0 + 20, H(-20) + 110, o.join(""), W0, H(CEIL + 24));
}

function elevB(): string {
  const V0 = -0.6;
  const V1 = vBend + 3.4;
  const fA1 = faceA(1);
  const XE = (v: number) => (v - V0) * 12 * EZ + 150;
  const { H, chrome } = elevFrame(XE(fA1), XE(vBend));
  const o: string[] = [chrome];
  o.push(
    poly(
      [
        [XE(fA1), H(0)],
        [XE(vBend), H(0)],
        [XE(vBend), H(CEIL)],
        [XE(fA1), H(CEIL)],
      ],
      "#f2f1ee",
      "none",
    ),
  );
  // wall A in section at the left, living room beyond at the right
  o.push(
    poly(
      [
        [XE(fA1 - aExt.th), H(0)],
        [XE(fA1), H(0)],
        [XE(fA1), H(CEIL)],
        [XE(fA1 - aExt.th), H(CEIL)],
      ],
      "url(#wallHatch)",
      INK,
      0.6,
    ),
  );
  o.push(line([XE(vBend), H(0)], [XE(vBend), H(CEIL + 12)], ORG, 1.2, 'stroke-dasharray="6 3"'));
  o.push(T(XE(vBend) + 6, H(CEIL) + 2, "living room beyond —", `font-size="8.5" fill="${ORG}"`));
  o.push(T(XE(vBend) + 6, H(CEIL) + 13, "ceiling steps up here", `font-size="8.5" fill="${ORG}"`));
  // window R
  const r0 = Math.min(winR.p0[1], winR.p1[1]);
  const r1 = Math.max(winR.p0[1], winR.p1[1]);
  const rs = winR.sill * 12;
  const rh = (winR.sill + winR.o.height) * 12;
  o.push(
    poly(
      [
        [XE(r0), H(rs)],
        [XE(r1), H(rs)],
        [XE(r1), H(rh)],
        [XE(r0), H(rh)],
      ],
      "#d3dfe7",
      "#5f6b75",
      1,
    ),
  );
  o.push(
    T(
      XE((r0 + r1) / 2),
      H(rh) - 8,
      `window ${winR.o.a501Mark ?? ""} ${inch(winR.o.width)}×${inch(winR.o.height)}`,
      `font-size="9" text-anchor="middle" fill="#5f6b75"`,
    ),
  );
  o.push(
    T(
      XE((r0 + r1) / 2),
      H(rh + 30),
      "plain wall to the ceiling — no soffit here",
      `font-size="9" text-anchor="middle" fill="#5a5e63"`,
    ),
  );
  // base + counter
  o.push(
    poly(
      [
        [XE(fA1), H(0)],
        [XE(baseB.v1), H(0)],
        [XE(baseB.v1), H(COUNTER - 1.5)],
        [XE(fA1), H(COUNTER - 1.5)],
      ],
      CAB.front,
    ),
  );
  o.push(
    doorsGrid(
      XE(fA1),
      XE(baseB.v1),
      H(COUNTER - 1.5),
      H(4),
      Math.round(((baseB.v1 - fA1) * 12) / 20),
      1,
    ),
  );
  o.push(
    poly(
      [
        [XE(fA1), H(COUNTER - 1.5)],
        [XE(baseB.v1) + 3, H(COUNTER - 1.5)],
        [XE(baseB.v1) + 3, H(COUNTER)],
        [XE(fA1), H(COUNTER)],
      ],
      "#efeeea",
    ),
  );
  // the tall cabinet and its box
  o.push(
    poly(
      [
        [XE(bV0), H(COUNTER)],
        [XE(bV1), H(COUNTER)],
        [XE(bV1), H(CAB_TOP)],
        [XE(bV0), H(CAB_TOP)],
      ],
      CAB.front,
    ),
  );
  o.push(doorsGrid(XE(bV0), XE(bV1), H(CAB_TOP), H(COUNTER), 2, 2));
  o.push(
    poly(
      [
        [XE(bV0), H(CAB_TOP)],
        [XE(bV1), H(CAB_TOP)],
        [XE(bV1), H(CEIL)],
        [XE(bV0), H(CEIL)],
      ],
      ACC_HATCH,
      ACC,
      1.4,
    ),
  );
  o.push(
    T(
      XE(bV0) - 8,
      H((CAB_TOP + CEIL) / 2) - 2,
      "NEW DRYWALL BOX",
      `font-size="10" font-weight="700" fill="#0f4a41" text-anchor="end"`,
    ),
  );
  o.push(
    T(
      XE(bV0) - 8,
      H((CAB_TOP + CEIL) / 2) + 11,
      "ends flush with both cabinet sides",
      `font-size="9" fill="${ACC}" text-anchor="end"`,
    ),
  );
  const yD = H(0) + 30;
  o.push(dim([XE(r1), yD], [XE(bV0), yD], inch(bV0 - r1), 0));
  o.push(dim([XE(bV0), yD], [XE(bV1), yD], inch(bV1 - bV0), 0));
  o.push(dim([XE(bV1), yD], [XE(vBend), yD], inch(vBend - bV1), 0));
  o.push(
    gapMark((XE(r1) + XE(bV0)) / 2, H(CAB_TOP - 14), 1),
    gapMark((XE(bV1) + XE(vBend)) / 2, H(CAB_TOP - 14), 2),
  );
  o.push(
    gapNotes(XE(fA1) - 60, H(0) + 66, [
      [
        `~${inch(bV0 - r1)} between window ${winR.o.a501Mark ?? ""} and the tall cabinet: run the cabinet to the window trim with a filler,`,
        "or leave a deliberate reveal that matches the trim width.",
      ],
      [
        `~${inch(vBend - bV1)} between the box and the end of the wall, where the ceiling steps up: end the cabinet and box`,
        "at the wall corner so they meet the ceiling step cleanly. Settle both with the cabinet shop before framing.",
      ],
    ]),
  );
  const W0 = XE(V0) - 140;
  return svg(XE(V1) - W0 + 40, H(-20) + 110, o.join(""), W0, H(CEIL + 24));
}

/* =================== K-6  soffit sections =================== */
function section(depthIn: number, title: string, wallTh: number): string {
  const S = 9; // px per inch
  const top = CEIL + 10;
  const bot = CAB_TOP - 18;
  const H = (h: number) => (top - h) * S + 30;
  const Xs = (d: number) => 170 + d * S; // d inches out from the wall face
  const o: string[] = [];
  // wall: studs + drywall
  o.push(
    poly(
      [
        [Xs(-wallTh * 12), H(top)],
        [Xs(-0.5), H(top)],
        [Xs(-0.5), H(bot)],
        [Xs(-wallTh * 12), H(bot)],
      ],
      "#efe6d6",
      INK,
      0.6,
    ),
  );
  o.push(
    poly(
      [
        [Xs(-0.5), H(top)],
        [Xs(0), H(top)],
        [Xs(0), H(bot)],
        [Xs(-0.5), H(bot)],
      ],
      "#ffffff",
      INK,
      0.6,
    ),
  );
  o.push(
    T(Xs(-wallTh * 6), H(bot) + 14, "wall", `font-size="9" text-anchor="middle" fill="#5a5e63"`),
  );
  // ceiling joists + drywall
  const cw = depthIn + 16;
  o.push(
    poly(
      [
        [Xs(-wallTh * 12), H(top)],
        [Xs(cw), H(top)],
        [Xs(cw), H(CEIL + 0.625)],
        [Xs(-wallTh * 12), H(CEIL + 0.625)],
      ],
      "#efe6d6",
      INK,
      0.6,
    ),
  );
  o.push(
    poly(
      [
        [Xs(0), H(CEIL + 0.625)],
        [Xs(cw), H(CEIL + 0.625)],
        [Xs(cw), H(CEIL)],
        [Xs(0), H(CEIL)],
      ],
      "#ffffff",
      INK,
      0.6,
    ),
  );
  o.push(T(Xs(cw) + 4, H(CEIL + 4), "ceiling framing + drywall", `font-size="8.5" fill="#5a5e63"`));
  // blocking in the wall at the soffit top and at the cabinet top
  o.push(
    poly(
      [
        [Xs(-3.5), H(CEIL - 0.5)],
        [Xs(-0.5), H(CEIL - 0.5)],
        [Xs(-0.5), H(CEIL - 2)],
        [Xs(-3.5), H(CEIL - 2)],
      ],
      "#d9c08f",
      INK,
      0.6,
    ),
  );
  o.push(
    poly(
      [
        [Xs(-3.5), H(CAB_TOP - 1)],
        [Xs(-0.5), H(CAB_TOP - 1)],
        [Xs(-0.5), H(CAB_TOP - 6.5)],
        [Xs(-3.5), H(CAB_TOP - 6.5)],
      ],
      "#d9c08f",
      INK,
      0.6,
    ),
  );
  // cabinet box + door
  const box = depthIn - 0.75;
  o.push(
    poly(
      [
        [Xs(0), H(CAB_TOP)],
        [Xs(box), H(CAB_TOP)],
        [Xs(box), H(bot)],
        [Xs(0), H(bot)],
      ],
      CAB.side,
      INK,
      0.8,
    ),
  );
  o.push(
    poly(
      [
        [Xs(box), H(CAB_TOP)],
        [Xs(depthIn), H(CAB_TOP)],
        [Xs(depthIn), H(bot)],
        [Xs(box), H(bot)],
      ],
      CAB.front,
      INK,
      0.8,
    ),
  );
  o.push(T(Xs(box / 2), H(bot + 8), "cabinet", `font-size="9" text-anchor="middle"`));
  // soffit framing: top plate, bottom plate, front studs
  const fr = depthIn - 0.5; // framing face = door face - 1/2" drywall
  o.push(
    poly(
      [
        [Xs(0), H(CEIL)],
        [Xs(fr), H(CEIL)],
        [Xs(fr), H(CEIL - 1.5)],
        [Xs(0), H(CEIL - 1.5)],
      ],
      "#d9c08f",
      INK,
      0.6,
    ),
  );
  o.push(
    poly(
      [
        [Xs(0), H(CAB_TOP + 1.625)],
        [Xs(fr), H(CAB_TOP + 1.625)],
        [Xs(fr), H(CAB_TOP + 0.125)],
        [Xs(0), H(CAB_TOP + 0.125)],
      ],
      "#d9c08f",
      INK,
      0.6,
    ),
  );
  o.push(
    poly(
      [
        [Xs(fr - 3.5), H(CEIL - 1.5)],
        [Xs(fr), H(CEIL - 1.5)],
        [Xs(fr), H(CAB_TOP + 1.625)],
        [Xs(fr - 3.5), H(CAB_TOP + 1.625)],
      ],
      "#e4cfa3",
      INK,
      0.6,
    ),
  );
  // drywall on the front face, flush with the door
  o.push(
    poly(
      [
        [Xs(fr), H(CEIL)],
        [Xs(depthIn), H(CEIL)],
        [Xs(depthIn), H(CAB_TOP + 0.125)],
        [Xs(fr), H(CAB_TOP + 0.125)],
      ],
      ACC_FILL,
      ACC,
      1,
    ),
  );
  // flush line + callouts
  o.push(
    line([Xs(depthIn), H(CEIL + 6)], [Xs(depthIn), H(bot - 4)], ORG, 1, 'stroke-dasharray="5 3"'),
  );
  o.push(
    T(
      Xs(depthIn) + 4,
      H(bot - 4) + 10,
      "same plane: drywall face = door face",
      `font-size="9" fill="${ORG}" font-weight="700"`,
    ),
  );
  const call = (at: P, to: P, t: string, c = INK) =>
    o.push(
      line(at, to, c, 0.6),
      `<circle cx="${f1(at[0])}" cy="${f1(at[1])}" r="1.6" fill="${c}"/>`,
      T(to[0] + 4, to[1] + 3, t, `font-size="9" fill="${c}"`),
    );
  const cx = Xs(depthIn) + 60;
  call(
    [Xs(fr / 2), H(CEIL - 0.75)],
    [cx, H(CEIL - 3)],
    "2× top plate fastened to ceiling framing (block where joists run parallel)",
  );
  call(
    [Xs(fr - 1.75), H((CEIL + CAB_TOP) / 2)],
    [cx, H((CEIL + CAB_TOP) / 2) - 8],
    "2× studs or ladder at 16″ o.c.",
  );
  call(
    [Xs((fr + depthIn) / 2), H((CEIL + CAB_TOP) / 2 + 6)],
    [cx, H((CEIL + CAB_TOP) / 2 + 6)],
    "½″ drywall, painted with the walls",
    ACC,
  );
  call(
    [Xs(fr / 2), H(CAB_TOP + 0.9)],
    [cx, H(CAB_TOP + 4)],
    "2× bottom plate, set level at 11′-0″ AFF",
  );
  call(
    [Xs(depthIn - 0.25), H(CAB_TOP + 0.1)],
    [cx, H(CAB_TOP - 6)],
    "L-bead at the bottom edge · ⅛″ caulked joint to cabinet top",
    ACC,
  );
  call(
    [Xs(-2), H(CAB_TOP - 3.75)],
    [cx, H(CAB_TOP - 18)],
    "solid blocking in wall for cabinet fastening — cabinet shop to mark",
  );
  // dims
  o.push(
    dim(
      [Xs(0), H(bot) + 22],
      [Xs(depthIn), H(bot) + 22],
      `${ftin(depthIn)} = cabinet depth incl. door`,
      0,
      { color: ACC, bold: true },
    ),
  );
  o.push(
    dim(
      [Xs(-wallTh * 12) - 14, H(CAB_TOP)],
      [Xs(-wallTh * 12) - 14, H(CEIL)],
      ftin(CEIL - CAB_TOP),
      0,
      { color: ACC, bold: true },
    ),
  );
  o.push(
    T(
      Xs(-wallTh * 12) - 30,
      H(CAB_TOP) + 4,
      "11′-0″",
      `font-size="9" text-anchor="end" fill="${BLU}"`,
    ),
  );
  o.push(
    T(
      Xs(-wallTh * 12) - 30,
      H(CEIL) + 4,
      "13′-0″",
      `font-size="9" text-anchor="end" fill="${BLU}"`,
    ),
  );
  o.push(T(20, 16, title, `font-size="11" font-weight="700"`));
  return svg(Xs(depthIn) + 420, H(bot) + 60, o.join(""), -10, 0);
}

/* =================== sheets =================== */
const today = "November 15, 2026";
const sheet = (no: string, title: string, sub: string, body: string, notes: string) => `
<section class="sheet"><div class="body">${body}</div>
 <div class="tb"><div class="tb-l"><div class="proj">DIMPLE DELL RESIDENCE</div><div class="ttl">${title}</div><div class="sub">${sub}</div></div>
 <div class="tb-n">${notes}</div><div class="tb-r"><div class="no">${no}</div><div class="meta">Kitchen soffits · walls from A102, layout from the 3D app (“${save.name ?? "save"}”)<br/>${today} · Design intent — builder to confirm every dimension</div></div></div></section>`;

const notSpecified = [
  [
    "Cabinet sizes",
    "Widths, depths and door layout are placeholders from the 3D layout. The cabinet shop sets them; the soffit depth follows.",
  ],
  [
    "Cabinets over the fridge and oven",
    "Assumed (not modeled). Above the fridge, and above and below the oven, all flush at 25″ deep.",
  ],
  [
    "Appliance models",
    "Fridge assumed a panel-ready built-in, 84″ tall, flush with 24″ cabinets; keep its vent grille open. Oven assumed in a tall cabinet, bottom at 20″; the oven's cutout spec sets it.",
  ],
  [
    "Ceiling step to the living room",
    "Where it falls and how high the living room goes. Drawn at the end of wall B as an assumption.",
  ],
  ["Lighting, hood and ducting", "None shown in the soffits or ceiling."],
  [
    "Trim at the soffit/cabinet joint",
    "Shown as an L-bead and caulk joint; a scribe or filler from the cabinet shop also works.",
  ],
  [
    "Structure",
    "The soffits are non-structural framing. Nothing here changes a wall, beam or joist.",
  ],
];

const html = `<!doctype html><html><head><meta charset="utf-8"><title>Dimple Dell — Kitchen soffits</title><style>
 @page { size: 11in 8.5in; margin: 0.35in; }
 * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
 body { margin: 0; font-family: Helvetica, Arial, sans-serif; color: #1d1d1f; }
 .sheet { height: 7.78in; display: flex; flex-direction: column; page-break-after: always; border: 1.5px solid #1d1d1f; padding: 0.18in; box-sizing: border-box; }
 .sheet:last-child { page-break-after: auto; }
 .body { flex: 1; display: flex; gap: 0.25in; align-items: center; justify-content: center; min-height: 0; overflow: hidden; }
 .body > * { max-height: 100%; }
 .body svg { max-height: 100%; max-width: 100%; }
 .tb { display: grid; grid-template-columns: 2.6in 1fr 2.6in; border-top: 1.5px solid #1d1d1f; padding-top: 0.1in; gap: 0.18in; font-size: 9pt; }
 .proj { font-size: 8pt; letter-spacing: .12em; color: #5a5e63; } .ttl { font-size: 15pt; font-weight: 700; margin: 2px 0; } .sub { color: #3a3d41; }
 .tb-n { font-size: 8.5pt; line-height: 1.35; color: #2b2b2e; border-left: 1px solid #c9ccd1; border-right: 1px solid #c9ccd1; padding: 0 0.15in; }
 .tb-n b { color: ${ACC}; } .no { font-size: 26pt; font-weight: 700; text-align: right; } .meta { font-size: 7.5pt; color: #5a5e63; text-align: right; }
 .side { width: 3.1in; font-size: 9.5pt; line-height: 1.4; align-self: center; }
 .side h3 { font-size: 10pt; margin: 0 0 6px; letter-spacing: .06em; text-transform: uppercase; color: #5a5e63; }
 .side ol { padding-left: 1.2em; margin: 0 0 10px; } .side li { margin-bottom: 5px; }
 .key { display: flex; align-items: center; gap: 6px; font-size: 8.5pt; margin: 3px 0; } .sw { width: 22px; height: 12px; border: 1px solid #555; display: inline-block; }
 .two { display: flex; gap: 0.3in; width: 100%; height: 100%; align-items: center; } .two > div { flex: 1; display: flex; align-items: center; height: 100%; }
 table.k { border-collapse: collapse; font-size: 9pt; width: 100%; } table.k td { border-bottom: 1px solid #e3e5e8; padding: 5px 8px; vertical-align: top; } table.k td:first-child { font-weight: 700; width: 2.1in; }
 .callout { border: 1.5px solid ${ORG}; border-radius: 6px; padding: 10px 14px; } .callout h3 { color: ${ORG}; margin: 0 0 6px; font-size: 11pt; }
</style></head><body>
${sheet(
  "K-1",
  "The idea in one picture",
  "Looking at the cabinet corner from inside the kitchen",
  `<div style="flex:1;height:100%;display:flex;align-items:center">${iso()}</div>
   <div class="side"><h3>What to build</h3><ol>
    <li><b>Wall A:</b> frame a drywall soffit from the top of the cabinets (<b>11′-0″</b>) to the ceiling (<b>13′-0″</b>), from the existing wall at the pantry door to the end of the cabinet run.</li>
    <li><b>Wall B:</b> a drywall box over the tall cabinet only, ending flush with both of its sides.</li>
    <li>Soffit faces sit <b>in the same plane as the cabinet doors</b>, so the cabinets read as built into the wall.</li>
    <li>Kitchen ceiling: <b>flat at 13′-0″</b>, lower than the living room.</li>
    <li>The fridge is a <b>panel-ready built-in</b>, flush with the cabinets; the double oven sits in a tall cabinet. Only the oven reads as an appliance.</li></ol>
    <div class="key"><span class="sw" style="background:${ACC_FILL};border-color:${ACC}"></span> new drywall soffit / box</div>
    <div class="key"><span class="sw" style="background:${CAB.front}"></span> cabinets (by cabinet shop)</div>
    <div class="key"><span class="sw" style="background:#f3ead8;border-style:dashed"></span> cabinets assumed over the appliances</div>
    <div class="key"><span class="sw" style="background:${APP.front}"></span> appliances</div></div>`,
  `Two soffits close the 2′-0″ gap between <b>11′ cabinets</b> and the <b>13′ ceiling</b>, so nothing sits on top of the cabinets and they look sunk into the wall. Everything here is <b>design intent</b>: cabinet sizes are not final.`,
)}
${sheet(
  "K-2",
  "Plan — where the soffits go",
  "Floor plan · soffits above shown hatched and dashed · A and B mark the elevations",
  `<div style="flex:1;height:100%;display:flex;align-items:center">${plan()}</div>`,
  `Hatched areas are the soffits overhead. Their depth <b>matches the cabinet below</b>: ${inch(colDepth)} over the appliance column, ${inch(upDepth)} over the tall run (placeholder sizes from the layout). Lengths run to the cabinet ends.`,
)}
${sheet(
  "K-3",
  "Elevation A — appliance and cabinet wall",
  "Looking at wall A from the kitchen",
  `<div style="flex:1;height:100%;display:flex;align-items:center">${elevA()}</div>`,
  `One continuous soffit, <b>2′-0″ tall</b>, from the existing wall at the pantry door to the end of the tall cabinets. Its face follows the cabinet face, so it <b>steps back</b> where the deeper appliance column meets the shallower run. <b>①</b> Close the small gap at the window.`,
)}
${sheet(
  "K-4",
  "Elevation B — window wall",
  "Looking at wall B from the kitchen",
  `<div style="flex:1;height:100%;display:flex;align-items:center">${elevB()}</div>`,
  `Drywall goes <b>only above the tall cabinet</b>, the same width as the cabinet, ending flush with both sides. The wall over the window stays plain to the ceiling. <b>①②</b> Close the small gaps at the window and the wall end.`,
)}
${sheet(
  "K-5",
  "Ceiling plan",
  "Looking up · same orientation as the floor plan",
  `<div style="flex:1;height:100%;display:flex;align-items:center">${ceilingPlan()}</div>`,
  `The kitchen ceiling is <b>flat drywall at 13′-0″</b>. Soffit bottoms are at <b>11′-0″</b>, on top of the cabinets. The ceiling steps up to the living room; that line and the living room height are <b>not set here</b>.`,
)}
${sheet(
  "K-6",
  "Soffit section — typical",
  "Cut through the soffit and the cabinet below it",
  `<div style="flex:1;height:100%;display:flex;align-items:center">${section(Math.round(upDepth * 12), "Typical — drawn at the tall cabinet run (placeholder " + inch(upDepth) + " deep)", aExt.th)}</div>
   <div class="side" style="width:2.4in"><h3>Same detail everywhere</h3><ol>
    <li><b>Tall cabinet run, wall A:</b> ${inch(upDepth)} deep (shown).</li>
    <li><b>Appliance column, wall A:</b> identical, ${COLUMN_DEPTH_IN}″ deep. Where the two meet, the soffit face steps back with the cabinets and the step gets a drywall return.</li>
    <li><b>Box over the tall cabinet, wall B:</b> identical, ${inch(bDepth)} deep, with drywall on both exposed ends.</li>
    <li>Exposed soffit end at the window on wall A: drywall return, flush with the cabinet side.</li></ol>
    <p style="font-size:8.5pt;color:#5a5e63">Depths are placeholders from the 3D layout. The rule is fixed: <b>soffit face = cabinet door face</b>.</p></div>`,
  `Frame the soffit <b>before</b> the cabinets go in, with the bottom plate <b>level at 11′-0″</b> above finished floor; the cabinets are built or shimmed to meet it. The framing face is set back ½″ so the drywall lands <b>flush with the door faces</b>.`,
)}
${sheet(
  "K-7",
  "Notes for the builder",
  "What this set decides, and what it leaves open",
  `<div style="display:flex;gap:0.3in;width:100%;align-items:flex-start">
    <div style="flex:1.2"><div class="callout"><h3>Not specified in this set</h3><table class="k">${notSpecified.map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join("")}</table></div></div>
    <div style="flex:1" class="side"><h3>Decided</h3><ol>
      <li>Cabinet tops at <b>11′-0″</b>; kitchen ceiling flat at <b>13′-0″</b>.</li>
      <li>Wall A soffit from the pantry-door wall to the end of the tall cabinets.</li>
      <li>Wall B box over the tall cabinet only, flush with its sides.</li>
      <li>Soffit faces in the <b>same plane</b> as the cabinet doors.</li>
      <li>Drywall finish, painted with the walls.</li>
      <li><b>No soffit over the windows or the sink:</b> window tops are at 10′-0″, so a soffit at 11′-0″ would leave a 12″ strip above them and lower the room. Plain wall to the ceiling there.</li>
      <li>No thin gaps at cabinet ends: run cabinets and soffits to the window trim or wall corner (K-3, K-4).</li></ol>
      <h3>Sequence</h3><ol><li>Cabinet shop confirms depths.</li><li>Frame soffits to 11′-0″ and the cabinet faces.</li><li>Hang and finish drywall.</li><li>Set cabinets up to the soffit; caulk the joint.</li></ol></div></div>`,
  `Walls, windows and the pantry door are read from the permit set (A102). Cabinet and appliance positions come from the owner's 3D layout. Sizes are <b>placeholders</b> until the cabinet shop sizes the boxes.`,
)}
</body></html>`;

writeFileSync(outPath, html);
console.log(
  "wrote",
  outPath,
  "| soffit A",
  ftinF(upU1 - colU0),
  "| depths",
  inch(colDepth),
  inch(upDepth),
  "| box B",
  inch(bV1 - bV0),
);
