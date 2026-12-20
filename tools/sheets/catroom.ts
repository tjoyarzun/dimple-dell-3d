/**
 * Main stair + cat cubby, revision C: the builder's layout.
 *
 *   npx tsx tools/sheets/catroom.ts <out.html>
 *
 * Rev A (October 11, 2026) drew the permit-set U stair, with the cubby under
 * its south flight. Rev B (November 15, 2026) was the flip as the owner
 * described it, drawn as zones because the builder's layout had not arrived.
 *
 * Rev C (December 19, 2026) is that layout, as built and confirmed by Tommy
 * against a mockup: 11 risers straight east along the north wall from the
 * basement hall to the entrance landing at D101A, then 7 west along the south
 * wall to the main floor where STOR. 215 was. D101B, its wall and the corner
 * landing at the bottom are gone, and the coat closet's east wall moved 16 in
 * west to make room at the foot.
 *
 * Every step, the landing, the walls and the railings are read from the model
 * (src/model/house.model.json, built from the plans plus tools/data/as-built.ts),
 * not drawn here. What this file adds is the cubby, and the two framing depths
 * nobody has stated, which are flagged as assumptions on the sheets.
 *
 * Frame: the stair frame. s runs east along the stair (inches), t north across
 * it (inches); north is drawn up, which is 20 degrees off the plans.
 */
import { writeFileSync } from "node:fs";
import { loadModel } from "../../src/model/loadModel";
import { drawnRailings } from "../../src/geometry/buildFeatures";
import { frameToPage } from "../../src/geometry/coords";

type P = [number, number];
const [outPath] = process.argv.slice(2);
if (!outPath) throw new Error("usage: catroom.ts <out.html>");

const model = loadModel();
type Opening = (typeof model.openings)[string];

/* ---------- frame ---------- */
const R = (20.3 * Math.PI) / 180;
const O: P = [-531.015, 280.767];
const st = (p: readonly [number, number]): P => {
  const x = p[0] - O[0];
  const y = p[1] - O[1];
  return [(x * Math.cos(R) - y * Math.sin(R)) * 12, (x * Math.sin(R) + y * Math.cos(R)) * 12];
};
const near = ([s, t]: P) => s > -95 && s < 135 && t > -45 && t < 95;

type W2 = {
  id: string;
  a: P;
  b: P;
  th: number;
  ops: { o: Opening; from: number; to: number }[];
};
const wallsOn = (level: string): W2[] =>
  model.walls
    .filter((w) => w.level === level)
    .map((w) => {
      const f = model.frames.find((x) => x.id === w.frame)!;
      return {
        id: w.id,
        a: st(frameToPage(w.start, f)),
        b: st(frameToPage(w.end, f)),
        th: w.thickness * 12,
        ops: w.openings.map((r) => {
          const o = model.openings[r.ref]!;
          return { o, from: r.offset * 12, to: (r.offset + o.width) * 12 };
        }),
      };
    })
    .filter((w) => [w.a, w.b].some(near));
const L1 = wallsOn("L1");
const L2 = wallsOn("L2");
const need = (ws: W2[], id: string) => {
  const w = ws.find((x) => x.id === id);
  if (!w) throw new Error(`wall ${id} not in the model — ids changed? see tools/data/as-built.ts`);
  return w;
};
// The stairwell's inner faces, on the basement level. The west wall is gone
// but for its stub at the south-west corner, which keeps the old line.
const wStub = need(L1, "W-L1-535x281-070");
const wEast = need(L1, "W-L1-522x280-070");
const wSouth = need(L1, "W-L1-529x278-160");
const wNorth = need(L1, "W-L1-522x284-160");
const wCloset = need(L1, "W-L1-535x283-070");
const S0 = wStub.a[0] + wStub.th / 2;
const S1 = wEast.a[0] - wEast.th / 2;
const T0 = wSouth.a[1] + wSouth.th / 2;
const T1 = wNorth.a[1] - wNorth.th / 2;
const stubEnd = Math.max(wStub.a[1], wStub.b[1]);
const closetS = wCloset.a[0];
const closetT = [
  Math.min(wCloset.a[1], wCloset.b[1]),
  Math.max(wCloset.a[1], wCloset.b[1]),
] as const;
const doorSpan = (w: W2, k = 0) => [w.a[1] + w.ops[k]!.from, w.a[1] + w.ops[k]!.to] as const; // walls run along t
const d101a = doorSpan(wEast, 0);

/* ---------- the stair, from the model ---------- */
const L1FT = model.levels.find((l) => l.id === "L1")!.elevation;
const L2FT = model.levels.find((l) => l.id === "L2")!.elevation;
const L2H = (L2FT - L1FT) * 12;
const runs = model.stairs
  .filter((r) => r.stairId === "S1")
  .sort((a, b) => a.baseOffsetFt - b.baseOffsetFt);
const RISE = runs[0]!.riseFt * 12;
/** One riser: where it is across the flight, and the height of the tread above it. */
type Riser = {
  n: number;
  s: number;
  t0: number;
  t1: number;
  top: number;
  covered: boolean;
};
const risers: Riser[] = [];
for (const run of runs) {
  const lines = run.treads.map((tr) => [st([tr[0], tr[1]]), st([tr[2], tr[3]])] as const);
  const mids = lines.map(([a, b]) => (a[0] + b[0]) / 2);
  const dir = Math.sign(mids[mids.length - 1]! - mids[0]!);
  const going = Math.abs(mids[1]! - mids[0]!);
  const t0 = Math.min(lines[0]![0][1], lines[0]![1][1]);
  const t1 = Math.max(lines[0]![0][1], lines[0]![1][1]);
  // A tread line is the middle of a tread; its risers are half a going either side.
  const at = [
    ...mids.map((m) => m - (dir * going) / 2),
    mids[mids.length - 1]! + (dir * going) / 2,
  ];
  at.forEach((s, k) =>
    risers.push({
      n: risers.length + 1,
      s,
      t0,
      t1,
      top: (run.baseOffsetFt + (k + 1) * run.riseFt) * 12,
      covered: run.coveredAbove === true,
    }),
  );
}
const GOING = Math.abs(risers[1]!.s - risers[0]!.s);
const pad = model.pads.find((p) => p.id === "PAD-S1");
if (!pad) throw new Error("PAD-S1, the entrance landing, is not in the model");
const ENTRY = pad.offsetFt * 12; // the D101A sill
const lower = risers.filter((r) => r.top <= ENTRY + 0.01);
const upper = risers.filter((r) => r.top > ENTRY + 0.01);
if (Math.abs(lower[lower.length - 1]!.top - ENTRY) > 0.01) {
  throw new Error("the lower flight does not arrive at the entrance landing");
}
if (Math.abs(upper[upper.length - 1]!.top - L2H) > 0.05) {
  throw new Error("the upper flight does not arrive at the main floor");
}
const padST = pad.outline.map(st);
const landing = {
  s0: Math.min(...padST.map((p) => p[0])),
  s1: Math.max(...padST.map((p) => p[0])),
  t0: Math.min(...padST.map((p) => p[1])),
  t1: Math.max(...padST.map((p) => p[1])),
};
const lowerT = [lower[0]!.t0, lower[0]!.t1] as const;
const upperT = [upper[0]!.t0, upper[0]!.t1] as const;
const footS = lower[0]!.s; // first riser
const headS = upper[upper.length - 1]!.s; // last riser, at the main floor's edge

/* ---------- framing: not stated anywhere, so assumed and flagged ---------- */
const LANDING_FRAMING = 12;
/** Below the line of the nosings, to the underside of the lower flight. */
const FLIGHT_FRAMING = 12;
const FLOOR_FRAMING = 12; // the main floor's, over the foot of the stair
const UNDER_LANDING = ENTRY - LANDING_FRAMING;
/** The lower flight's nosing line, inches above the basement floor at s. */
const nosing = (s: number) => RISE + ((s - footS) / GOING) * RISE;
/** Clear height under the lower flight at s, capped by the landing's underside. */
const underAt = (s: number) => Math.max(0, Math.min(UNDER_LANDING, nosing(s) - FLIGHT_FRAMING));
/** Headroom over the lower flight where it passes under the main floor's top landing. */
const HEADROOM = L2H - FLOOR_FRAMING - nosing(headS);

/* ---------- the cubby (as Rev B, now under real steps) ---------- */
const CUBBY_IN = 29.5; // inside depth, as Rev A
const FRONT = 4.5;
const cub = { s0: 0, s1: S1, t0: T1 - CUBBY_IN, t1: T1 };
const litter = { s0: landing.s0 - 1.5, s1: S1 };
const storage = { s0: 24, s1: litter.s0 - FRONT };
const doorOpen = 34.5;
const doorS0 = (litter.s0 + litter.s1) / 2 - doorOpen / 2;
const LITTER_DOOR_H = 60;
const flap = { w: 7, h: 7.5, sill: 5 };
if (cub.t0 - FRONT < lowerT[0])
  throw new Error("the cubby front is out from under the lower flight");

/* ---------- formatting + svg helpers ---------- */
/** Feet and inches, to the nearest quarter or third: risers here are 7⅓″. */
const FRACTIONS: [number, string][] = [
  [0, ""],
  [1 / 4, "¼"],
  [1 / 3, "⅓"],
  [1 / 2, "½"],
  [2 / 3, "⅔"],
  [3 / 4, "¾"],
  [1, ""],
];
const ftin = (inch: number) => {
  let f = Math.floor(inch / 12 + 1e-9);
  let w = Math.floor(inch - f * 12 + 1e-9);
  const r = inch - f * 12 - w;
  const [v, g] = FRACTIONS.reduce((b, c) => (Math.abs(c[0] - r) < Math.abs(b[0] - r) ? c : b));
  if (v === 1 && ++w === 12) {
    f += 1;
    w = 0;
  }
  return f === 0 ? `${w}${g}″` : `${f}′-${w}${g}″`;
};
const f1 = (n: number) => n.toFixed(1);
const ACC = "#1f7a6d";
const ORG = "#c4501a";
const BLU = "#2f6fb5";
const LOW = "#c4501a";
const UPP = "#2f6fb5";
const INK = "#2b2b2e";
const HALO = `paint-order="stroke" stroke="#fff" stroke-width="3.2" stroke-linejoin="round"`;
const defs = `<defs>
  <marker id="arL" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0L10,5L0,10z" fill="${LOW}"/></marker>
  <marker id="arU" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0L10,5L0,10z" fill="${UPP}"/></marker>
  <marker id="arC" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0L10,5L0,10z" fill="${ORG}"/></marker>
  <marker id="tk" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M2,8L8,2" stroke="${BLU}" stroke-width="1.6"/></marker>
  <pattern id="wallHatch" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="5" height="5" fill="#6d7076"/><line x1="0" y1="0" x2="0" y2="5" stroke="#4d5056" stroke-width="1"/></pattern>
  <pattern id="lowZ" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="8" height="8" fill="#fbeee6"/><line x1="0" y1="0" x2="0" y2="8" stroke="#ecc3aa" stroke-width="1.2"/></pattern>
  <pattern id="uppZ" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)"><rect width="8" height="8" fill="#eaf1fa"/><line x1="0" y1="0" x2="0" y2="8" stroke="#bcd0ea" stroke-width="1.2"/></pattern>
  <pattern id="slab" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="#e9e2d6"/><line x1="0" y1="0" x2="0" y2="6" stroke="#c9bda8" stroke-width="1"/></pattern>
</defs>`;
const T = (x: number, y: number, s: string, o = "") =>
  `<text x="${f1(x)}" y="${f1(y)}" ${o}>${s}</text>`;
const poly = (pts: P[], fill: string, stroke = INK, sw = 0.8, extra = "") =>
  `<polygon points="${pts.map((p) => `${f1(p[0])},${f1(p[1])}`).join(" ")}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}" stroke-linejoin="round" ${extra}/>`;
const line = (a: P, b: P, stroke = INK, sw = 0.8, extra = "") =>
  `<line x1="${f1(a[0])}" y1="${f1(a[1])}" x2="${f1(b[0])}" y2="${f1(b[1])}" stroke="${stroke}" stroke-width="${sw}" ${extra}/>`;
const pline = (pts: P[], stroke: string, sw: number, extra = "") =>
  `<polyline points="${pts.map((p) => `${f1(p[0])},${f1(p[1])}`).join(" ")}" fill="none" stroke="${stroke}" stroke-width="${sw}" stroke-linejoin="round" ${extra}/>`;
function dim(a: P, b: P, label: string, off: number, color = BLU, bold = false, size = 10): string {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const L = Math.hypot(dx, dy);
  const nx = -dy / L;
  const ny = dx / L;
  const A: P = [a[0] + nx * off, a[1] + ny * off];
  const B: P = [b[0] + nx * off, b[1] + ny * off];
  const ang = (Math.atan2(dy, dx) * 180) / Math.PI;
  const rot = ang > 90 || ang < -90 ? ang + 180 : ang;
  const sgn = rot === ang ? 1 : -1;
  const mid: P = [(A[0] + B[0]) / 2 + nx * 8 * sgn * -1, (A[1] + B[1]) / 2 + ny * 8 * sgn * -1];
  return `${line(a, A, color, 0.5, 'stroke-dasharray="2 2"')}${line(b, B, color, 0.5, 'stroke-dasharray="2 2"')}
    <line x1="${f1(A[0])}" y1="${f1(A[1])}" x2="${f1(B[0])}" y2="${f1(B[1])}" stroke="${color}" stroke-width="0.8" marker-start="url(#tk)" marker-end="url(#tk)"/>
    <text x="${f1(mid[0])}" y="${f1(mid[1])}" font-size="${size}" fill="${color}" text-anchor="middle" dominant-baseline="middle" ${bold ? 'font-weight="700"' : ""} ${HALO} transform="rotate(${f1(rot)} ${f1(mid[0])} ${f1(mid[1])})">${label}</text>`;
}
const svg = (x0: number, y0: number, w: number, h: number, body: string) =>
  `<svg viewBox="${f1(x0)} ${f1(y0)} ${f1(w)} ${f1(h)}" width="100%" font-family="Helvetica, Arial, sans-serif">${defs}${body}</svg>`;
/** A standing cat in side profile, ~18" nose to rump. (x,y) = rear foot on the floor. */
const cat = (x: number, y: number, k: number, faceLeft = false) =>
  `<g transform="translate(${f1(x)},${f1(y)}) scale(${faceLeft ? -k : k},${k}) translate(0,-12)" fill="#4a4e54">
    <ellipse cx="10" cy="6.6" rx="7" ry="3.4"/><circle cx="17.6" cy="4.2" r="2.6"/>
    <path d="M15.9,2.6 L16.5,0.2 L17.6,2 Z M18.2,2 L19.3,0.1 L19.8,2.6 Z"/>
    <rect x="4.3" y="8.5" width="1.3" height="3.5" rx=".5"/><rect x="6.4" y="8.5" width="1.3" height="3.5" rx=".5"/>
    <rect x="12.6" y="8.5" width="1.3" height="3.5" rx=".5"/><rect x="14.6" y="8.5" width="1.3" height="3.5" rx=".5"/>
    <path d="M3.4,5.8 C0.8,5.6 0,3 1.2,0.6" fill="none" stroke="#4a4e54" stroke-width="1.1" stroke-linecap="round"/></g>`;

/* ---------- plan drawing ---------- */
const VIEW = { s0: -84, s1: 122, t0: -38, t1: 88 };
function planCanvas(k: number) {
  const X = (s: number) => (s - VIEW.s0) * k;
  const Y = (t: number) => (VIEW.t1 - t) * k;
  const XY = (p: P): P => [X(p[0]), Y(p[1])];
  const rect = (
    s0: number,
    s1: number,
    t0: number,
    t1: number,
    fill: string,
    stroke = INK,
    sw = 0.8,
    extra = "",
  ) => poly([XY([s0, t0]), XY([s1, t0]), XY([s1, t1]), XY([s0, t1])], fill, stroke, sw, extra);
  const walls = (ws: W2[], removed: string[] = []) => {
    const o: string[] = [];
    for (const w of ws) {
      const d: P = [w.b[0] - w.a[0], w.b[1] - w.a[1]];
      const L = Math.hypot(d[0], d[1]);
      const u: P = [d[0] / L, d[1] / L];
      const n: P = [-u[1], u[0]];
      const pt = (s: number, side: number): P =>
        XY([
          w.a[0] + u[0] * s + (n[0] * side * w.th) / 2,
          w.a[1] + u[1] * s + (n[1] * side * w.th) / 2,
        ]);
      const gone = removed.includes(w.id);
      const seg = (s0: number, s1: number) => {
        if (s1 - s0 < 0.3) return;
        o.push(
          gone
            ? poly(
                [pt(s0, -1), pt(s1, -1), pt(s1, 1), pt(s0, 1)],
                "none",
                ORG,
                1.2,
                'stroke-dasharray="5 3"',
              )
            : poly([pt(s0, -1), pt(s1, -1), pt(s1, 1), pt(s0, 1)], "url(#wallHatch)", INK, 0.5),
        );
      };
      let s = 0;
      for (const op of [...w.ops].sort((p, q) => p.from - q.from)) {
        seg(s, op.from);
        s = op.to;
        if (op.o.kind === "window") {
          o.push(
            poly(
              [pt(op.from, -1), pt(op.to, -1), pt(op.to, 1), pt(op.from, 1)],
              "#fff",
              "#5f6b75",
              0.6,
            ),
            line(pt(op.from, 0), pt(op.to, 0), "#5f6b75", 0.7),
          );
        } else if (!gone) {
          o.push(
            line(pt(op.from, -1), pt(op.from, 1), "#5f6b75", 0.6),
            line(pt(op.to, -1), pt(op.to, 1), "#5f6b75", 0.6),
          );
        }
      }
      seg(s, L);
    }
    return o.join("");
  };
  const view = (body: string, pad = 0) =>
    svg(-pad, -pad, (VIEW.s1 - VIEW.s0) * k + 2 * pad, (VIEW.t1 - VIEW.t0) * k + 2 * pad, body);
  return { X, Y, XY, rect, walls, view };
}

/* ---------- steps and railings in plan ---------- */
type Canvas = ReturnType<typeof planCanvas>;
/**
 * A flight in plan: its outline, a line at every riser, and the riser numbers
 * on the treads. `overhead` draws it dashed, as seen from below.
 */
function flight(c: Canvas, rs: Riser[], color: string, overhead: boolean, numbers = true): string {
  const o: string[] = [];
  const dash = overhead ? 'stroke-dasharray="5 3"' : "";
  const s0 = Math.min(...rs.map((r) => r.s));
  const s1 = Math.max(...rs.map((r) => r.s));
  const { t0, t1 } = rs[0]!;
  o.push(c.rect(s0, s1, t0, t1, overhead ? "none" : "#fff", color, 1.1, dash));
  for (const r of rs) o.push(line(c.XY([r.s, t0]), c.XY([r.s, t1]), color, 0.9, dash));
  if (numbers) {
    // The number sits on the tread its riser climbs onto.
    const climb = Math.sign(rs[rs.length - 1]!.s - rs[0]!.s);
    for (const r of rs.slice(0, -1)) {
      o.push(
        T(
          c.X(r.s + (climb * GOING) / 2),
          c.Y(t0 + (t1 - t0) * 0.22) + 3,
          String(r.n),
          `font-size="9.5" font-weight="700" fill="${color}" text-anchor="middle" ${HALO}`,
        ),
      );
    }
  }
  return o.join("");
}
function rails(c: Canvas, level: string): string {
  return drawnRailings(model, level)
    .map((r) => [st(r.a), st(r.b)] as const)
    .filter(([a, b]) => near(a) || near(b))
    .map(([a, b]) => line(c.XY(a), c.XY(b), "#3a3d41", 2.2, 'stroke-linecap="round"'))
    .join("");
}
/** The old stair wall between the stub and the north wall, with D101B: removed. */
const goneWall = (c: Canvas) =>
  c.rect(S0 - wStub.th, S0, stubEnd, T1, "none", ORG, 1.2, 'stroke-dasharray="5 3"');

/* =================== C-1  the builder's stair =================== */
function overviewPlan(): string {
  const k = 3.4;
  const c = planCanvas(k);
  const o: string[] = [c.rect(S0, S1, T0, T1, "#faf8f4", "none")];
  o.push(c.rect(landing.s0, landing.s1, landing.t0, landing.t1, "#f6dccd", LOW, 1));
  o.push(flight(c, lower, LOW, false));
  o.push(flight(c, upper, UPP, true));
  o.push(c.rect(cub.s0, cub.s1, cub.t0 - FRONT, cub.t1, "#cfe6e1", ACC, 1, 'fill-opacity=".55"'));
  o.push(c.walls(L1));
  o.push(goneWall(c));
  o.push(
    pline(
      [
        c.XY([footS - 14, (lowerT[0] + lowerT[1]) / 2]),
        c.XY([landing.s0 + 14, (lowerT[0] + lowerT[1]) / 2]),
      ],
      LOW,
      2.6,
      'marker-end="url(#arL)" stroke-opacity=".8"',
    ),
  );
  o.push(
    pline(
      [
        c.XY([landing.s0 + 14, (lowerT[0] + lowerT[1]) / 2 - 8]),
        c.XY([landing.s0 + 14, (upperT[0] + upperT[1]) / 2]),
        c.XY([headS - 14, (upperT[0] + upperT[1]) / 2]),
      ],
      UPP,
      2.6,
      'marker-end="url(#arU)" stroke-dasharray="7 4"',
    ),
  );
  o.push(
    T(
      c.X(30),
      c.Y(T1 - 10),
      "cubby",
      `font-size="10" fill="${ACC}" font-weight="700" text-anchor="middle" ${HALO}`,
    ),
    T(
      c.X(S0 - wStub.th) - 4,
      c.Y((stubEnd + T1) / 2),
      "D101B + wall",
      `font-size="9" fill="${ORG}" text-anchor="end" font-weight="700" ${HALO}`,
    ),
    T(
      c.X(S0 - wStub.th) - 4,
      c.Y((stubEnd + T1) / 2) + 11,
      "removed",
      `font-size="9" fill="${ORG}" text-anchor="end" ${HALO}`,
    ),
    T(
      c.X(closetS) - 4,
      c.Y((closetT[0] + closetT[1]) / 2),
      "coat closet",
      `font-size="9" text-anchor="end" font-weight="700" ${HALO}`,
    ),
    T(
      c.X(closetS) - 4,
      c.Y((closetT[0] + closetT[1]) / 2) + 11,
      "wall 16″ west",
      `font-size="9" text-anchor="end" fill="#5a5e63" ${HALO}`,
    ),
    T(c.X(S1) + 6, c.Y((d101a[0] + d101a[1]) / 2) + 3, "D101A", `font-size="9" font-weight="700"`),
  );
  return c.view(o.join(""), 10);
}

/* =================== C-2  basement plan =================== */
function basementPlan(): string {
  const k = 4.2;
  const c = planCanvas(k);
  const o: string[] = [c.rect(S0, S1, T0, T1, "#faf8f4", "none")];
  o.push(
    c.rect(
      landing.s0,
      landing.s1,
      landing.t0,
      landing.t1,
      "#f6dccd",
      LOW,
      1,
      'stroke-dasharray="6 3" fill-opacity=".8"',
    ),
  );
  o.push(flight(c, upper, UPP, true, false));
  // cubby
  o.push(c.rect(cub.s0, cub.s1, cub.t0 - FRONT, cub.t0, "#1f7a6d", ACC, 0.8));
  o.push(c.rect(cub.s0 - FRONT, cub.s0, cub.t0 - FRONT, cub.t1, "#1f7a6d", ACC, 0.8));
  o.push(c.rect(cub.s0, cub.s1, cub.t0, cub.t1, "#e3f1ed", "none"));
  // the lower flight over it, steps shown as hidden lines
  for (const r of lower) {
    o.push(
      line(
        c.XY([r.s, lowerT[0]]),
        c.XY([r.s, lowerT[1]]),
        LOW,
        0.7,
        'stroke-dasharray="4 3" stroke-opacity=".7"',
      ),
    );
  }
  o.push(c.rect(footS, landing.s0, lowerT[0], lowerT[1], "none", LOW, 1, 'stroke-dasharray="6 3"'));
  o.push(
    line(
      c.XY([storage.s0, cub.t0]),
      c.XY([storage.s0, cub.t1]),
      ACC,
      0.8,
      'stroke-dasharray="3 2"',
    ),
  );
  o.push(line(c.XY([storage.s1, cub.t0]), c.XY([storage.s1, cub.t1]), ACC, 1.2));
  // litter doors (swing out into the open floor) and the flap
  const leaf = doorOpen / 2;
  o.push(
    `<rect x="${f1(c.X(doorS0))}" y="${f1(c.Y(cub.t0) - 1)}" width="${f1(doorOpen * k)}" height="${f1(FRONT * k + 2)}" fill="#fff"/>`,
  );
  for (const [hinge, dir] of [
    [doorS0, 1],
    [doorS0 + doorOpen, -1],
  ] as const) {
    const [hx, hy] = c.XY([hinge, cub.t0 - FRONT]);
    o.push(
      line([hx, hy], [hx, hy + leaf * k], INK, 1.2),
      `<path d="M${f1(hx)},${f1(hy + leaf * k)} A${f1(leaf * k)},${f1(leaf * k)} 0 0 ${dir > 0 ? 0 : 1} ${f1(hx + dir * leaf * k)},${f1(hy)}" fill="none" stroke="#8a8e93" stroke-width="0.6" stroke-dasharray="3 2"/>`,
    );
  }
  o.push(c.rect(doorS0 + 4, doorS0 + 4 + flap.w, cub.t0 - FRONT - 1.5, cub.t0 - FRONT, ORG, ORG));
  o.push(
    T(
      c.X(doorS0) - 6,
      c.Y(cub.t0 - FRONT) + 12,
      "cat flap",
      `font-size="9.5" fill="${ORG}" text-anchor="end" font-weight="700" ${HALO}`,
    ),
  );
  o.push(
    pline(
      [c.XY([20, 6]), c.XY([doorS0 + 7.5, 6]), c.XY([doorS0 + 7.5, cub.t0 - FRONT - 3])],
      ORG,
      1.4,
      'stroke-dasharray="5 3" marker-end="url(#arC)"',
    ),
  );
  // contents
  o.push(c.rect(litter.s0 + 6, litter.s1 - 4, cub.t1 - 22, cub.t1 - 4, "#fff", INK, 0.8));
  o.push(
    T(
      c.X((litter.s0 + litter.s1) / 2 + 1),
      c.Y(cub.t1 - 13) + 4,
      "LITTER BOX",
      `font-size="10" text-anchor="middle" font-weight="700"`,
    ),
  );
  o.push(
    `<circle cx="${f1(c.X(litter.s1 - 9))}" cy="${f1(c.Y(cub.t0 + 5))}" r="${f1(3.5 * k)}" fill="#fff" stroke="${INK}" stroke-width="0.8"/>`,
    T(c.X(litter.s1 - 9), c.Y(cub.t0 + 5) + 3, "fan", `font-size="8" text-anchor="middle"`),
  );
  o.push(
    T(
      c.X((storage.s0 + storage.s1) / 2),
      c.Y((cub.t0 + cub.t1) / 2) + 4,
      "STORAGE",
      `font-size="10" text-anchor="middle" font-weight="700" fill="#3a3d41" ${HALO}`,
    ),
  );
  o.push(
    T(
      c.X(storage.s0 / 2),
      c.Y((cub.t0 + cub.t1) / 2) - 2,
      "fixed",
      `font-size="8.5" text-anchor="middle" fill="#5a5e63" ${HALO}`,
    ),
    T(
      c.X(storage.s0 / 2),
      c.Y((cub.t0 + cub.t1) / 2) + 9,
      "panel",
      `font-size="8.5" text-anchor="middle" fill="#5a5e63" ${HALO}`,
    ),
  );
  // food + water on the south wall
  const fw = 34;
  o.push(c.rect(fw, fw + 22, T0 + 1, T0 + 13, "#fff", INK, 0.8));
  o.push(
    `<circle cx="${f1(c.X(fw + 6))}" cy="${f1(c.Y(T0 + 7))}" r="${f1(4.3 * k)}" fill="#fff" stroke="${INK}"/><circle cx="${f1(c.X(fw + 16))}" cy="${f1(c.Y(T0 + 7))}" r="${f1(4.3 * k)}" fill="#fff" stroke="${INK}"/>`,
  );
  o.push(
    T(
      c.X(fw + 11),
      c.Y(T0 + 13) - 6,
      "FOOD + WATER",
      `font-size="9.5" text-anchor="middle" font-weight="700" ${HALO}`,
    ),
  );
  o.push(cat(c.X(4), c.Y(4), 1.6));
  // walls last, so doors and labels sit on top of the zones
  o.push(c.walls(L1));
  o.push(goneWall(c));
  // labels
  o.push(
    T(
      c.X(10),
      c.Y(lowerT[0]) + 14,
      `LOWER FLIGHT over the cubby — ${lower.length} risers east to the landing`,
      `font-size="10" fill="${LOW}" text-anchor="middle" font-weight="700" ${HALO}`,
    ),
  );
  o.push(
    T(
      c.X((landing.s0 + landing.s1) / 2),
      c.Y(landing.t1) + 13,
      "ENTRANCE LANDING",
      `font-size="9.5" fill="${LOW}" text-anchor="middle" font-weight="700" ${HALO}`,
    ),
  );
  o.push(
    T(
      c.X((headS + landing.s0) / 2),
      c.Y(upperT[1]) - 6,
      "UPPER FLIGHT overhead",
      `font-size="10" fill="${UPP}" text-anchor="middle" font-weight="700" ${HALO}`,
    ),
  );
  o.push(
    T(
      c.X(S0) - 6,
      c.Y((lowerT[0] + lowerT[1]) / 2) - 2,
      "open to the hall",
      `font-size="10" text-anchor="end" font-weight="700" ${HALO}`,
    ),
    T(
      c.X(S0) - 6,
      c.Y((lowerT[0] + lowerT[1]) / 2) + 10,
      "D101B removed",
      `font-size="8.5" text-anchor="end" fill="${ORG}" ${HALO}`,
    ),
  );
  o.push(
    T(
      c.X(S1) + 8,
      c.Y((d101a[0] + d101a[1]) / 2) - 2,
      "D101A above",
      `font-size="10" font-weight="700"`,
    ),
    T(
      c.X(S1) + 8,
      c.Y((d101a[0] + d101a[1]) / 2) + 10,
      `sill ${ftin(ENTRY)}`,
      `font-size="8.5" fill="#5a5e63"`,
    ),
  );
  // dims
  o.push(
    dim(
      c.XY([cub.s0, cub.t1]),
      c.XY([cub.s1, cub.t1]),
      `${ftin(cub.s1 - cub.s0)} inside`,
      -48,
      ACC,
      true,
    ),
  );
  o.push(
    dim(
      c.XY([cub.s0 - FRONT, cub.t0]),
      c.XY([cub.s0 - FRONT, cub.t1]),
      `${ftin(CUBBY_IN)} inside`,
      -16,
      ACC,
      true,
    ),
  );
  o.push(
    dim(
      c.XY([doorS0, cub.t0 - FRONT]),
      c.XY([doorS0 + doorOpen, cub.t0 - FRONT]),
      `${ftin(doorOpen)} doors`,
      34,
      BLU,
    ),
  );
  return c.view(o.join(""), 14);
}

/* =================== C-3  main floor plan =================== */
function mainPlan(): string {
  const k = 4.2;
  const c = planCanvas(k);
  const o: string[] = [c.rect(S0, S1, T0, T1, "#faf8f4", "none")];
  // the main floor's top landing, west of the head of the upper flight
  o.push(c.rect(VIEW.s0, headS, T0, T1, "#ede6da", "none"));
  // the open well: the landing and the lower flight below
  o.push(
    c.rect(
      landing.s0,
      landing.s1,
      landing.t0,
      landing.t1,
      "#f6dccd",
      LOW,
      1,
      'stroke-dasharray="6 3"',
    ),
  );
  o.push(
    c.rect(
      headS,
      landing.s0,
      lowerT[0],
      lowerT[1],
      "url(#lowZ)",
      LOW,
      0.8,
      'stroke-dasharray="6 3" fill-opacity=".45"',
    ),
  );
  o.push(flight(c, upper, UPP, false));
  o.push(
    pline(
      [
        c.XY([landing.s0 + 14, (upperT[0] + upperT[1]) / 2]),
        c.XY([headS - 10, (upperT[0] + upperT[1]) / 2]),
      ],
      UPP,
      3.2,
      'marker-end="url(#arU)"',
    ),
  );
  o.push(rails(c, "L2"));
  o.push(c.walls(L2));
  o.push(
    T(
      c.X((S0 + headS) / 2) - 20,
      c.Y(T1) + 16,
      "MAIN FLOOR",
      `font-size="10.5" text-anchor="middle" font-weight="700"`,
    ),
    T(
      c.X((S0 + headS) / 2) - 20,
      c.Y(T1) + 28,
      `top landing at ${ftin(L2H)}`,
      `font-size="9" text-anchor="middle" fill="#5a5e63"`,
    ),
    T(
      c.X((S0 + headS) / 2) - 20,
      c.Y((upperT[0] + upperT[1]) / 2) - 4,
      "STOR. 215 removed",
      `font-size="10" text-anchor="middle" fill="${ORG}" font-weight="700" ${HALO}`,
    ),
    T(
      c.X((S0 + headS) / 2) - 20,
      c.Y((upperT[0] + upperT[1]) / 2) + 9,
      "the flight arrives here",
      `font-size="9" text-anchor="middle" fill="${ORG}" ${HALO}`,
    ),
  );
  o.push(
    T(
      c.X((headS + landing.s0) / 2),
      c.Y(upperT[1]) - 8,
      `UPPER FLIGHT — ${upper.length} risers of ${ftin(RISE)}`,
      `font-size="10" fill="${UPP}" text-anchor="middle" font-weight="700" ${HALO}`,
    ),
    T(
      c.X((landing.s0 + landing.s1) / 2),
      c.Y(landing.t1) + 13,
      "ENTRANCE LANDING",
      `font-size="9.5" fill="${LOW}" text-anchor="middle" font-weight="700" ${HALO}`,
    ),
    T(
      c.X((landing.s0 + landing.s1) / 2),
      c.Y(landing.t1) + 25,
      `${ftin(ENTRY)} · D101A`,
      `font-size="9" fill="${LOW}" text-anchor="middle" ${HALO}`,
    ),
    T(
      c.X((headS + landing.s0) / 2),
      c.Y((lowerT[0] + lowerT[1]) / 2) + 3,
      "open to the lower flight below",
      `font-size="9.5" fill="${LOW}" text-anchor="middle" ${HALO}`,
    ),
    T(
      c.X(headS) - 4,
      c.Y(lowerT[1]) + 12,
      "guard",
      `font-size="8.5" text-anchor="end" fill="#3a3d41" ${HALO}`,
    ),
  );
  o.push(
    T(c.X(S1) + 8, c.Y((d101a[0] + d101a[1]) / 2) - 2, "D101A", `font-size="10" font-weight="700"`),
    T(
      c.X(S1) + 8,
      c.Y((d101a[0] + d101a[1]) / 2) + 10,
      "east entrance",
      `font-size="8.5" fill="#5a5e63"`,
    ),
  );
  return c.view(o.join(""), 14);
}

/* =================== C-4  cubby front elevation =================== */
function cubbyFront(): string {
  const k = 3.0;
  const W0 = closetS - 25;
  const X = (s: number) => (s - W0 + 20) * k;
  const TOP = Math.max(L2H + 24, ENTRY + 84 + 14); // D101A's head is above the main floor
  const H = (h: number) => (TOP + 8 - h) * k;
  const o: string[] = [];
  const wallT = 8;
  o.push(
    poly(
      [
        [X(S1), H(0)],
        [X(S1 + wallT), H(0)],
        [X(S1 + wallT), H(TOP)],
        [X(S1), H(TOP)],
      ],
      "url(#wallHatch)",
      INK,
      0.5,
    ),
  );
  // the main floor's top landing, over the foot of the flight
  o.push(
    poly(
      [
        [X(W0), H(L2H - FLOOR_FRAMING)],
        [X(headS), H(L2H - FLOOR_FRAMING)],
        [X(headS), H(L2H)],
        [X(W0), H(L2H)],
      ],
      "url(#slab)",
      INK,
      0.5,
    ),
  );
  o.push(
    T(
      X(W0) + 6,
      H(L2H) - 6,
      `main floor ${ftin(L2H)} · its top landing ends at the guard`,
      `font-size="9.5"`,
    ),
  );
  o.push(line([X(W0), H(0)], [X(S1 + 30), H(0)], INK, 1.6));
  o.push(
    T(X(W0) + 2, H(0) + 14, "basement floor 0′-0″ · the hall runs on west, open", `font-size="9"`),
  );
  // the lower flight, step by step, and the line of its underside
  const steps: P[] = [[X(footS - 6), H(0)]];
  let h = 0;
  for (const r of lower) {
    steps.push([X(r.s), H(h)], [X(r.s), H(r.top)]);
    h = r.top;
  }
  steps.push([X(landing.s0), H(ENTRY)]);
  o.push(pline(steps, LOW, 1.6));
  o.push(
    poly(
      [
        [X(landing.s0), H(UNDER_LANDING)],
        [X(S1), H(UNDER_LANDING)],
        [X(S1), H(ENTRY)],
        [X(landing.s0), H(ENTRY)],
      ],
      "url(#slab)",
      INK,
      0.8,
    ),
  );
  o.push(
    T(
      X((landing.s0 + S1) / 2),
      H(ENTRY) - 6,
      `entrance landing ${ftin(ENTRY)}`,
      `font-size="9.5" text-anchor="middle" font-weight="700"`,
    ),
  );
  o.push(
    T(
      X(footS),
      H(nosing(footS + 30) + 30),
      `LOWER FLIGHT · ${lower.length} risers of ${ftin(RISE)}`,
      `font-size="10" fill="${LOW}" font-weight="700" text-anchor="middle" ${HALO}`,
    ),
    T(
      X(footS),
      H(nosing(footS + 30) + 30) + 12,
      `${ftin(GOING)} treads, first ${lower.filter((r) => r.covered).length} under the main floor`,
      `font-size="9" fill="${LOW}" text-anchor="middle" ${HALO}`,
    ),
  );
  o.push(
    poly(
      [
        [X(S1), H(ENTRY)],
        [X(S1 + wallT), H(ENTRY)],
        [X(S1 + wallT), H(ENTRY + 84)],
        [X(S1), H(ENTRY + 84)],
      ],
      "#ffffff",
      "#5f6b75",
      0.8,
    ),
  );
  o.push(T(X(S1) - 6, H(ENTRY + 60), "D101A", `font-size="8.5" text-anchor="end" fill="#5f6b75"`));
  // cubby front: its top follows the flight's underside, then the landing's
  const front: P[] = [
    [X(cub.s0), H(0)],
    [X(S1), H(0)],
    [X(S1), H(UNDER_LANDING)],
  ];
  for (let s = landing.s0; s >= cub.s0; s -= 2) front.push([X(s), H(underAt(s))]);
  front.push([X(cub.s0), H(underAt(cub.s0))]);
  o.push(poly(front, "#f1ede6", INK, 1));
  const soffit: P[] = [];
  for (let s = footS; s <= landing.s0; s += 2) soffit.push([X(s), H(underAt(s))]);
  o.push(pline(soffit, ACC, 1.4, 'stroke-dasharray="6 3"'));
  o.push(
    T(
      X(cub.s0) - 6,
      H(underAt(cub.s0)) - 6,
      `underside, ${FLIGHT_FRAMING}″ below the nosings (assumed) →`,
      `font-size="9" fill="${ACC}" text-anchor="end" ${HALO}`,
    ),
  );
  // fixed panel / storage doors / litter doors
  const stH = Math.max(18, underAt(storage.s0) - 6);
  o.push(line([X(storage.s0), H(0)], [X(storage.s0), H(underAt(storage.s0))], INK, 0.8));
  o.push(
    poly(
      [
        [X(storage.s0 + 2), H(2)],
        [X(storage.s1 - 2), H(2)],
        [X(storage.s1 - 2), H(stH)],
        [X(storage.s0 + 2), H(stH)],
      ],
      "#fff",
      INK,
      0.9,
      'stroke-dasharray="4 2"',
    ),
  );
  o.push(
    line(
      [X((storage.s0 + storage.s1) / 2), H(2)],
      [X((storage.s0 + storage.s1) / 2), H(stH)],
      INK,
      0.8,
    ),
  );
  o.push(
    T(
      X((storage.s0 + storage.s1) / 2),
      H(stH) - 6,
      `STORAGE — ${ftin(stH)} doors`,
      `font-size="9" text-anchor="middle" ${HALO}`,
    ),
  );
  o.push(
    T(X(storage.s0 / 2), H(6), "fixed", `font-size="8.5" text-anchor="middle" fill="#5a5e63"`),
  );
  o.push(
    poly(
      [
        [X(doorS0), H(0)],
        [X(doorS0 + doorOpen), H(0)],
        [X(doorS0 + doorOpen), H(LITTER_DOOR_H)],
        [X(doorS0), H(LITTER_DOOR_H)],
      ],
      "#fff",
      INK,
      1.1,
    ),
  );
  o.push(
    line([X(doorS0 + doorOpen / 2), H(0)], [X(doorS0 + doorOpen / 2), H(LITTER_DOOR_H)], INK, 0.9),
  );
  o.push(
    line([X(doorS0 + doorOpen / 2 - 2), H(30)], [X(doorS0 + doorOpen / 2 - 2), H(40)], INK, 1.6),
    line([X(doorS0 + doorOpen / 2 + 2), H(30)], [X(doorS0 + doorOpen / 2 + 2), H(40)], INK, 1.6),
  );
  const fx = doorS0 + 4;
  o.push(
    poly(
      [
        [X(fx), H(flap.sill)],
        [X(fx + flap.w), H(flap.sill)],
        [X(fx + flap.w), H(flap.sill + flap.h)],
        [X(fx), H(flap.sill + flap.h)],
      ],
      "#3a3d41",
      ORG,
      1.4,
    ),
  );
  o.push(
    T(
      X(fx + flap.w / 2),
      H(flap.sill + flap.h) - 6,
      "CAT FLAP",
      `font-size="9.5" text-anchor="middle" fill="${ORG}" font-weight="700" ${HALO}`,
    ),
  );
  o.push(
    T(
      X(doorS0 + doorOpen / 2),
      H(LITTER_DOOR_H) - 6,
      "LITTER — pair of doors",
      `font-size="9.5" text-anchor="middle" font-weight="700" ${HALO}`,
    ),
  );
  o.push(cat(X(footS - 34), H(0), 2.4));
  // dims
  o.push(
    dim(
      [X(doorS0), H(0) + 26],
      [X(doorS0 + doorOpen), H(0) + 26],
      `${ftin(doorOpen)} opening`,
      0,
      BLU,
    ),
  );
  o.push(
    dim(
      [X(cub.s0), H(0) + 46],
      [X(S1), H(0) + 46],
      `${ftin(S1 - cub.s0)} cubby, inside`,
      0,
      ACC,
      true,
    ),
  );
  o.push(
    dim(
      [X(S1 + wallT) + 18, H(0)],
      [X(S1 + wallT) + 18, H(UNDER_LANDING)],
      `≈${ftin(UNDER_LANDING)} clear`,
      0,
      ACC,
      true,
    ),
  );
  o.push(dim([X(S1 + wallT) + 46, H(0)], [X(S1 + wallT) + 46, H(ENTRY)], ftin(ENTRY), 0, BLU));
  o.push(
    dim(
      [X(doorS0 + doorOpen) + 10, H(0)],
      [X(doorS0 + doorOpen) + 10, H(LITTER_DOOR_H)],
      ftin(LITTER_DOOR_H),
      0,
      BLU,
    ),
  );
  o.push(
    dim(
      [X(headS) + 10, H(nosing(headS))],
      [X(headS) + 10, H(L2H - FLOOR_FRAMING)],
      `${ftin(HEADROOM)} headroom`,
      0,
      BLU,
      true,
    ),
  );
  return svg(
    X(W0) - 10,
    H(TOP + 8),
    X(S1 + wallT) + 90 - X(W0) + 10,
    H(-24) - H(TOP + 8),
    o.join(""),
  );
}

/* =================== C-5  section through the litter end =================== */
function litterSection(): string {
  const k = 4.0;
  const X = (t: number) => (T1 + 20 - t) * k; // looking east: north on the left
  const TOP = ENTRY + 26;
  const H = (h: number) => (TOP + 6 - h) * k;
  const o: string[] = [];
  const tFront = cub.t0 - FRONT;
  for (const [a, b] of [
    [T1 + 8, T1],
    [T0, T0 - 8],
  ] as const) {
    o.push(
      poly(
        [
          [X(a), H(-6)],
          [X(b), H(-6)],
          [X(b), H(TOP)],
          [X(a), H(TOP)],
        ],
        "url(#wallHatch)",
        INK,
        0.5,
      ),
    );
  }
  o.push(line([X(T1 + 10), H(0)], [X(T0 - 10), H(0)], INK, 1.6));
  // the landing, cut: wall to wall
  o.push(
    poly(
      [
        [X(T1), H(UNDER_LANDING)],
        [X(T0), H(UNDER_LANDING)],
        [X(T0), H(ENTRY)],
        [X(T1), H(ENTRY)],
      ],
      "url(#slab)",
      INK,
      0.8,
    ),
  );
  o.push(
    T(
      X((landing.t0 + landing.t1) / 2),
      H(ENTRY) - 6,
      `entrance landing ${ftin(ENTRY)}, wall to wall`,
      `font-size="9.5" text-anchor="middle" font-weight="700"`,
    ),
  );
  // cubby: drywall lining, front wall with the door, fan, light, litter box
  o.push(
    poly(
      [
        [X(T1), H(0)],
        [X(cub.t0), H(0)],
        [X(cub.t0), H(UNDER_LANDING)],
        [X(T1), H(UNDER_LANDING)],
      ],
      "#f1f6f4",
      "none",
    ),
  );
  o.push(
    pline(
      [
        [X(T1) + 2, H(0)],
        [X(T1) + 2, H(UNDER_LANDING) + 2],
        [X(cub.t0) - 2, H(UNDER_LANDING) + 2],
      ],
      ACC,
      2.2,
    ),
  );
  o.push(
    poly(
      [
        [X(cub.t0), H(LITTER_DOOR_H)],
        [X(tFront), H(LITTER_DOOR_H)],
        [X(tFront), H(UNDER_LANDING)],
        [X(cub.t0), H(UNDER_LANDING)],
      ],
      "#e8e2d6",
      INK,
      0.8,
    ),
  );
  o.push(
    poly(
      [
        [X(cub.t0), H(0)],
        [X(cub.t0) + 4, H(0)],
        [X(cub.t0) + 4, H(LITTER_DOOR_H)],
        [X(cub.t0), H(LITTER_DOOR_H)],
      ],
      "#fff",
      INK,
      0.9,
    ),
  );
  o.push(
    poly(
      [
        [X(cub.t0) + 1, H(flap.sill)],
        [X(cub.t0) + 4, H(flap.sill)],
        [X(cub.t0) + 4, H(flap.sill + flap.h)],
        [X(cub.t0) + 1, H(flap.sill + flap.h)],
      ],
      ORG,
      ORG,
    ),
  );
  o.push(
    poly(
      [
        [X(T1 - 4), H(0)],
        [X(T1 - 24), H(0)],
        [X(T1 - 24), H(10)],
        [X(T1 - 4), H(10)],
      ],
      "#fff",
      INK,
      0.9,
    ),
  );
  o.push(T(X(T1 - 14), H(0) + 14, "litter box", `font-size="9" text-anchor="middle"`));
  o.push(
    poly(
      [
        [X(T1 - 8), H(UNDER_LANDING)],
        [X(T1 - 16), H(UNDER_LANDING)],
        [X(T1 - 16), H(UNDER_LANDING - 4)],
        [X(T1 - 8), H(UNDER_LANDING - 4)],
      ],
      "#fff",
      INK,
      0.9,
    ),
  );
  o.push(
    pline(
      [
        [X(T1 - 12), H(UNDER_LANDING)],
        [X(T1 - 12), H(UNDER_LANDING + 8)],
        [X(T1 + 2), H(UNDER_LANDING + 8)],
      ],
      "#8a8e93",
      1.2,
      'stroke-dasharray="4 3"',
    ),
  );
  o.push(
    T(X(T1) + 5, H(UNDER_LANDING - 4) + 13, "exhaust fan", `font-size="9"`),
    T(X(T1) + 5, H(UNDER_LANDING - 4) + 24, "duct route TBD", `font-size="8.5" fill="#5a5e63"`),
  );
  o.push(
    `<circle cx="${f1(X(cub.t0 + 8))}" cy="${f1(H(UNDER_LANDING - 3))}" r="9" fill="#fff6c9" stroke="${INK}" stroke-width="0.8"/>`,
    T(X(cub.t0 + 8), H(UNDER_LANDING - 3) + 22, "light", `font-size="9" text-anchor="middle"`),
  );
  o.push(cat(X(tFront - 6), H(0), 2.6, true));
  o.push(
    T(X(T1) + 6, H(28), "½″ drywall lining", `font-size="9" fill="${ACC}" font-weight="700"`),
    T(X(T1) + 6, H(28) + 11, "(IRC R302.7)", `font-size="8.5" fill="${ACC}"`),
  );
  o.push(
    T(
      X((tFront + T0) / 2),
      H(UNDER_LANDING / 2),
      "open floor under the landing",
      `font-size="9.5" text-anchor="middle" fill="#5a5e63"`,
    ),
  );
  // dims
  o.push(dim([X(T1), H(0) + 28], [X(cub.t0), H(0) + 28], `${ftin(CUBBY_IN)} inside`, 0, ACC, true));
  o.push(
    dim(
      [X(tFront) - 16, H(0)],
      [X(tFront) - 16, H(UNDER_LANDING)],
      `≈${ftin(UNDER_LANDING)}`,
      0,
      ACC,
      true,
    ),
  );
  o.push(dim([X(T0) - 20, H(0)], [X(T0) - 20, H(ENTRY)], ftin(ENTRY), 0, BLU));
  o.push(
    T(X(T1) + 4, H(TOP) - 6, "north wall", `font-size="9" fill="#5a5e63"`),
    T(X(T0) - 4, H(TOP) - 6, "south wall", `font-size="9" fill="#5a5e63" text-anchor="end"`),
  );
  return svg(X(T1 + 14), H(TOP + 6), X(T0 - 60) - X(T1 + 14), H(-30) - H(TOP + 6), o.join(""));
}

/* =================== sheets =================== */
const sheet = (no: string, title: string, sub: string, body: string, notes: string) => `
<section class="sheet"><div class="draft">REV C — FOR REVIEW</div><div class="body">${body}</div>
 <div class="tb"><div class="tb-l"><div class="proj">DIMPLE DELL RESIDENCE</div><div class="ttl">${title}</div><div class="sub">${sub}</div></div>
 <div class="tb-n">${notes}</div><div class="tb-r"><div class="no">${no}</div><div class="meta">Main stair S1 + cat cubby · Rev C, the builder's layout · steps, walls and railings from the 3D model<br/>December 19, 2026 · Supersedes Rev B (Nov 15) · Not for construction</div></div></div></section>`;

const html = `<!doctype html><html><head><meta charset="utf-8"><title>Dimple Dell — Main Stair and Cat Room, Rev C</title><style>
 @page { size: 11in 8.5in; margin: 0.35in; }
 * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
 body { margin: 0; font-family: Helvetica, Arial, sans-serif; color: #1d1d1f; }
 .sheet { position: relative; height: 7.78in; display: flex; flex-direction: column; page-break-after: always; border: 1.5px solid #1d1d1f; padding: 0.18in; box-sizing: border-box; }
 .sheet:last-child { page-break-after: auto; }
 .draft { position: absolute; top: 0.12in; right: 0.18in; font-size: 8.5pt; font-weight: 700; letter-spacing: .1em; color: ${ORG}; border: 1.5px solid ${ORG}; padding: 2px 8px; border-radius: 3px; }
 .body { flex: 1; display: flex; gap: 0.25in; align-items: center; justify-content: center; min-height: 0; overflow: hidden; }
 .body > * { max-height: 100%; } .body svg { max-height: 100%; max-width: 100%; }
 .tb { display: grid; grid-template-columns: 2.6in 1fr 2.6in; border-top: 1.5px solid #1d1d1f; padding-top: 0.1in; gap: 0.18in; font-size: 9pt; }
 .proj { font-size: 8pt; letter-spacing: .12em; color: #5a5e63; } .ttl { font-size: 15pt; font-weight: 700; margin: 2px 0; } .sub { color: #3a3d41; }
 .tb-n { font-size: 8.5pt; line-height: 1.35; color: #2b2b2e; border-left: 1px solid #c9ccd1; border-right: 1px solid #c9ccd1; padding: 0 0.15in; }
 .tb-n b { color: ${ORG}; } .no { font-size: 26pt; font-weight: 700; text-align: right; } .meta { font-size: 7.5pt; color: #5a5e63; text-align: right; }
 .pair { display: flex; gap: 0.25in; flex: 1; height: 100%; } .pair > div { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; }
 .pair h4 { margin: 0 0 6px; font-size: 10.5pt; }
 .side { width: 2.9in; font-size: 9.5pt; line-height: 1.4; } .side h3 { font-size: 10pt; margin: 0 0 6px; letter-spacing: .06em; text-transform: uppercase; color: #5a5e63; }
 .side ol, .side ul { padding-left: 1.2em; margin: 0 0 10px; } .side li { margin-bottom: 5px; }
 .key { display: flex; align-items: center; gap: 6px; font-size: 8.5pt; margin: 3px 0; } .sw { width: 22px; height: 10px; display: inline-block; }
 .callout { border: 1.5px solid ${ORG}; border-radius: 6px; padding: 10px 14px; } .callout h3 { color: ${ORG}; margin: 0 0 6px; font-size: 11pt; }
</style></head><body>
${sheet(
  "C-1",
  "The builder's stair (Rev C)",
  "Basement level · orange = lower flight, blue = upper flight (dashed: overhead) · riser numbers on the treads",
  `<div style="flex:1;height:100%;display:flex;align-items:center">${overviewPlan()}</div>
   <div class="side"><h3>What Rev C is</h3><ul>
    <li><b>Lower flight:</b> ${lower.length} risers straight east along the <b>north wall</b>, from the basement hall to the entrance landing at D101A. The first ${lower.filter((r) => r.covered).length} are under the main floor's top landing.</li>
    <li><b>Upper flight:</b> ${upper.length} risers west along the <b>south wall</b> to the main floor, arriving where <b>STOR. 215</b> was.</li>
    <li>${lower.length + upper.length} risers of <b>${ftin(RISE)}</b> (11′ floor to floor), <b>${ftin(GOING)}</b> treads.</li>
    <li><b>No door or landing at the bottom:</b> D101B, its wall and Rev B's corner landing are gone. The stair opens to the hall.</li>
    <li><b>Coat closet</b> east wall moved <b>16″ west</b> to make room at the foot.</li>
    <li>The <b>cat cubby</b> stays where Rev B put it, under the lower flight and the landing.</li></ul>
    <div class="key"><span class="sw" style="background:${LOW}"></span> lower flight</div>
    <div class="key"><span class="sw" style="background:${UPP}"></span> upper flight</div>
    <div class="key"><span class="sw" style="background:#cfe6e1;border:1px solid ${ACC}"></span> cat cubby</div>
    <div class="key"><span class="sw" style="border:1.5px dashed ${ORG}"></span> removed</div></div>`,
  `The builder's layout, confirmed December 19 against a mockup. <b>Steps, walls, the landing and the railings are read from the 3D model</b>, which carries the as-built changes; only the cubby is drawn here.`,
)}
${sheet(
  "C-2",
  "Basement plan — cat cubby",
  "Under the lower flight and the entrance landing · everything else stays open",
  `<div style="flex:1;height:100%;display:flex;align-items:center">${basementPlan()}</div>`,
  `Only the space under the <b>lower flight</b> and the <b>entrance landing</b> is closed in, along the north wall. Litter goes under the landing, storage under the middle of the flight, a fixed panel at the low end. Food and water sit on the <b>south wall</b>, out in the open under the upper flight.`,
)}
${sheet(
  "C-3",
  "Main floor — where the upper flight arrives",
  "Second level · STOR. 215 and its walls are gone",
  `<div style="flex:1;height:100%;display:flex;align-items:center">${mainPlan()}</div>`,
  `The upper flight arrives on the main floor where <b>STOR. 215</b> was; its walls and door D215 are gone. A <b>guard</b> runs along the top landing's edge where it drops to the lower flight. Below, the landing and the lower flight are open to this floor.`,
)}
${sheet(
  "C-4",
  "Cubby front — from the open side",
  "Looking north at the cubby, with the lower flight's steps over it",
  `<div style="flex:1;height:100%;display:flex;align-items:center">${cubbyFront()}</div>`,
  `The cubby's top follows the <b>underside of the lower flight</b>, taken ${FLIGHT_FRAMING}″ below the nosings, then the landing's at about <b>${ftin(UNDER_LANDING)}</b>. Storage doors are about <b>${ftin(Math.max(18, underAt(storage.s0) - 6))}</b> at their low end; the litter doors <b>${ftin(LITTER_DOOR_H)}</b>, with the cat flap in the west leaf, about 5″ off the floor.`,
)}
${sheet(
  "C-5",
  "Cut through the litter end",
  "Looking east, under the entrance landing",
  `<div style="flex:1;height:100%;display:flex;align-items:center;justify-content:center">${litterSection()}</div>
   <div class="side"><h3>Inside the litter end</h3><ul>
    <li><b>Litter box</b> against the north wall, under the landing.</li>
    <li><b>Exhaust fan</b> in the ceiling, ducted out; the route is still TBD because the cubby has no outside wall.</li>
    <li><b>Light</b> inside, switch outside the doors, and an outlet for the fan.</li>
    <li><b>½″ drywall</b> on the walls and ceiling of the enclosed space (IRC R302.7).</li>
    <li><b>Cat flap</b> in the west door leaf, about 5″ off the floor, so the cat comes in from the open floor.</li>
    <li>The landing runs <b>wall to wall</b>; south of the cubby the floor under it stays open.</li></ul></div>`,
  `About <b>${ftin(UNDER_LANDING)}</b> of clear height under the landing, assuming ${LANDING_FRAMING}″ of landing framing. Code requires <b>½″ drywall</b> inside any enclosed space under a stair (IRC R302.7).`,
)}
${sheet(
  "C-6",
  "For the builder",
  "What is still open, and the checks Rev C meets",
  `<div style="display:flex;gap:0.3in;width:100%;align-items:flex-start">
    <div style="flex:1.1"><div class="callout"><h3>Not specified yet — please confirm</h3><ol style="margin:0;padding-left:1.2em;font-size:9.5pt;line-height:1.45">
      <li><b>Landing framing depth</b> (assumed ${LANDING_FRAMING}″), which sets the litter-end height of about ${ftin(UNDER_LANDING)}.</li>
      <li><b>Depth under the lower flight</b> (assumed ${FLIGHT_FRAMING}″ below the nosings), which sets the storage height.</li>
      <li><b>Main-floor framing</b> over the foot of the stair (assumed ${FLOOR_FRAMING}″), which sets the headroom.</li>
      <li><b>Coat closet door:</b> the drawn 48″ door barely fits the shorter wall; what is going in?</li>
      <li><b>Handrails</b> on the wall side of each flight, and the <b>guard</b> design at the top landing and between the flights.</li>
      <li><b>Exhaust duct route</b> out of the litter end.</li></ol></div>
      <div class="side" style="width:auto;margin-top:12px"><h3>Checks Rev C meets</h3><ul>
      <li><b>Risers ${ftin(RISE)}</b>, ${lower.length + upper.length} of them to 11′; IRC R311.7.5 allows 7¾″.</li>
      <li><b>Treads ${ftin(GOING)}</b>; IRC allows 10″ minimum.</li>
      <li><b>Headroom ${ftin(HEADROOM)}</b> where the lower flight passes under the top landing, with ${FLOOR_FRAMING}″ of floor framing; IRC R311.7.2 asks for 6′-8″.</li>
      <li>The entrance landing sits at the <b>D101A sill</b>, ${ftin(ENTRY)}: 11 risers up.</li></ul></div></div>
    <div style="flex:1" class="side"><h3>Carried over from Rev B</h3><ul>
      <li>Confirm the space under the lower flight and landing is open framing, nothing bearing.</li>
      <li>Light, switch outside, and an outlet inside the cubby.</li>
      <li>½″ drywall inside the enclosed space (IRC R302.7).</li>
      <li>Paint-grade doors on concealed hinges; size the flap to the biggest cat.</li></ul>
      <h3>Superseded</h3><ul><li>Rev B draft, C-1 to C-6 (November 15, 2026): stairs as zones only.</li><li>Rev A, S-1 to S-8 (October 11, 2026): the permit-set U stair.</li></ul></div></div>`,
  `How this was made: the steps, landing, walls and railings come from the 3D model, which reads the permit-set CAD and applies the builder's changes. The three framing depths are <b>assumptions</b>, flagged where they set a number.`,
)}
</body></html>`;

writeFileSync(outPath, html);
console.log(
  "wrote",
  outPath,
  "| risers",
  `${lower.length}+${upper.length} of ${f1(RISE)}"`,
  "| landing",
  ftin(ENTRY),
  "| under landing",
  ftin(UNDER_LANDING),
  "| storage low end",
  ftin(underAt(storage.s0)),
  "| headroom",
  ftin(HEADROOM),
);
