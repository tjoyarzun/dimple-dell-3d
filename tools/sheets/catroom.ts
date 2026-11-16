/**
 * Main stair + cat cubby, revision B (DRAFT): the stair is flipped.
 *
 *   npx tsx tools/sheets/catroom.ts <out.html>
 *
 * Rev A (October 11, 2026) drew the permit-set U stair: from the basement door
 * (D101B) turn south, climb the south flight east, then up to the entrance
 * landing at D101A and back west along the north flight. The cubby sat under the
 * south flight and east landing.
 *
 * Rev B, as the owner described it on November 15, 2026: the doors stay put, the
 * lower flight climbs east along the NORTH wall straight to the entrance landing
 * at D101A, and the upper flight climbs from that landing toward where the
 * main-floor storage closet (STOR. 215) was, which is eliminated. The builder
 * moved stair walls to make it fit. Their stair layout has not been received, so
 * this draft draws the stair as ZONES and ROUTES only; no steps.
 *
 * Frame: the Rev A stair frame. s runs east along the stair (inches), t north
 * across it (inches); north is drawn up, which is 20 degrees off the plans.
 * Walls and doors come from the model (read off A101/A102).
 */
import { readFileSync, writeFileSync } from "node:fs";

type P = [number, number];
const [outPath] = process.argv.slice(2);
if (!outPath) throw new Error("usage: catroom.ts <out.html>");

type Frame = { id: string; origin: P; rotationDeg: number };
type Wall = {
  id: string;
  level: string;
  frame: string;
  start: P;
  end: P;
  thickness: number;
  openings: { ref: string; offset: number }[];
};
type Opening = { kind: "door" | "window"; width: number; height: number; sill: number | null };
const model = JSON.parse(readFileSync("src/model/house.model.json", "utf8")) as {
  frames: Frame[];
  walls: Wall[];
  openings: Record<string, Opening>;
  levels: { id: string; elevation: number }[];
};

/* ---------- frame ---------- */
const R = (20.3 * Math.PI) / 180;
const O: P = [-531.015, 280.767];
const frames = new Map(model.frames.map((f) => [f.id, f]));
const toPage = (p: P, f: Frame): P => {
  const t = (f.rotationDeg * Math.PI) / 180;
  return [
    p[0] * Math.cos(t) - p[1] * Math.sin(t) + f.origin[0],
    p[0] * Math.sin(t) + p[1] * Math.cos(t) + f.origin[1],
  ];
};
const st = (p: P): P => {
  const x = p[0] - O[0];
  const y = p[1] - O[1];
  return [(x * Math.cos(R) - y * Math.sin(R)) * 12, (x * Math.sin(R) + y * Math.cos(R)) * 12];
};
type W2 = { id: string; a: P; b: P; th: number; ops: { o: Opening; from: number; to: number }[] };
const wallsOn = (level: string): W2[] =>
  model.walls
    .filter((w) => w.level === level)
    .map((w) => {
      const f = frames.get(w.frame)!;
      return {
        id: w.id,
        a: st(toPage(w.start, f)),
        b: st(toPage(w.end, f)),
        th: w.thickness * 12,
        ops: w.openings.map((r) => {
          const o = model.openings[r.ref]!;
          return { o, from: r.offset * 12, to: (r.offset + o.width) * 12 };
        }),
      };
    })
    .filter((w) => [w.a, w.b].some(([s, t]) => s > -70 && s < 135 && t > -45 && t < 95));
const L1 = wallsOn("L1");
const L2 = wallsOn("L2");
const need = (ws: W2[], id: string) => {
  const w = ws.find((x) => x.id === id);
  if (!w) throw new Error(`wall ${id} not in the model — ids changed? re-read A101/A102`);
  return w;
};
// The stairwell's inner faces, on the basement level.
const wWest = need(L1, "W-L1-534x284-070");
const wEast = need(L1, "W-L1-522x280-070");
const wSouth = need(L1, "W-L1-529x278-160");
const wNorth = need(L1, "W-L1-522x284-160");
const S0 = wWest.a[0] + wWest.th / 2;
const S1 = wEast.a[0] - wEast.th / 2;
const T0 = wSouth.a[1] + wSouth.th / 2;
const T1 = wNorth.a[1] - wNorth.th / 2;
const doorSpan = (w: W2, k = 0) => [w.a[1] + w.ops[k]!.from, w.a[1] + w.ops[k]!.to] as const; // walls run along t
const d101b = doorSpan(wWest, 0);
const d101a = doorSpan(wEast, 0);
// The eliminated closet on the main floor.
const CLOSET = ["W-L2-532x281-070", "W-L2-533x283-160"];
const closetE = need(L2, "W-L2-532x281-070").a[0];
const closetN = need(L2, "W-L2-533x283-160").a[1];

/* ---------- heights, inches ---------- */
const RISE = 132 / 18; // 7 1/3", kept from Rev A
const L2H = 132;
const ENTRY = 11 * RISE; // 80.67: the D101A sill, so the entrance landing is fixed here
const LANDING_FRAMING = 12; // assumed, as in Rev A
const UNDER_LANDING = ENTRY - LANDING_FRAMING;

/* ---------- zones (DRAFT: sizes are placeholders until the builder's layout) ---------- */
const landing = { s0: S1 - 39.5, s1: S1, t0: d101a[0] - 1, t1: T1 }; // entrance landing, at D101A
const lowerBand = { s0: S0 + 4, s1: landing.s0, t0: landing.t0, t1: T1 };
const upperBand = { s0: closetE, s1: S1, t0: T0, t1: T0 + 36 };
const CUBBY_IN = 29.5; // inside depth, as Rev A
const FRONT = 4.5;
const cub = { s0: 0, s1: S1, t0: T1 - CUBBY_IN, t1: T1 };
const litter = { s0: landing.s0 - 1.5, s1: S1 };
const storage = { s0: 24, s1: litter.s0 - FRONT };
const doorOpen = 34.5;
const doorS0 = (litter.s0 + litter.s1) / 2 - doorOpen / 2;
const LITTER_DOOR_H = 60;
const flap = { w: 7, h: 7.5, sill: 5 };

/* ---------- formatting + svg helpers ---------- */
const ftin = (inch: number) => {
  const q = Math.round(inch * 2) / 2;
  const f = Math.floor(q / 12 + 1e-9);
  const i = q - f * 12;
  const w = Math.floor(i + 1e-9);
  return `${f}′-${w}${i - w > 0.25 ? "½" : ""}″`;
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
const VIEW = { s0: -62, s1: 122, t0: -38, t1: 88 };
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

/* =================== C-1  what changed =================== */
function routeDiagram(rev: "A" | "B"): string {
  const k = 2.3;
  const c = planCanvas(k);
  const o: string[] = [c.rect(S0, S1, T0, T1, "#faf8f4", "none"), c.walls(L1)];
  const midN = (landing.t0 + T1) / 2;
  const midS = T0 + 17;
  if (rev === "A") {
    o.push(c.rect(0, S1, T0, T0 + 29.5, "#cfe6e1", ACC, 1));
    o.push(
      pline(
        [
          c.XY([S0 + 18, midN]),
          c.XY([S0 + 18, midS]),
          c.XY([S1 - 18, midS]),
          c.XY([S1 - 18, midN]),
        ],
        LOW,
        3,
        'marker-end="url(#arL)"',
      ),
    );
    o.push(
      pline(
        [c.XY([S1 - 26, midN + 6]), c.XY([S0 + 26, midN + 6])],
        UPP,
        3,
        'marker-end="url(#arU)" stroke-dasharray="7 4"',
      ),
    );
    o.push(
      T(
        c.X(30),
        c.Y(T0 + 12),
        "cubby",
        `font-size="10" fill="${ACC}" font-weight="700" text-anchor="middle"`,
      ),
    );
  } else {
    o.push(c.rect(cub.s0, cub.s1, cub.t0 - FRONT, cub.t1, "#cfe6e1", ACC, 1));
    o.push(
      pline(
        [c.XY([S0 + 10, midN - 4]), c.XY([S1 - 18, midN - 4])],
        LOW,
        3,
        'marker-end="url(#arL)"',
      ),
    );
    o.push(
      pline(
        [c.XY([S1 - 18, landing.t0 - 6]), c.XY([S1 - 18, midS]), c.XY([closetE - 10, midS])],
        UPP,
        3,
        'marker-end="url(#arU)" stroke-dasharray="7 4"',
      ),
    );
    o.push(
      T(
        c.X(30),
        c.Y(T1 - 12),
        "cubby",
        `font-size="10" fill="${ACC}" font-weight="700" text-anchor="middle"`,
      ),
    );
    o.push(c.rect(S0, closetE, T0, closetN, "none", ORG, 1.2, 'stroke-dasharray="5 3"'));
    o.push(
      T(
        c.X((S0 + closetE) / 2),
        c.Y((T0 + closetN) / 2) + 4,
        "closet gone",
        `font-size="9" fill="${ORG}" text-anchor="middle" ${HALO}`,
      ),
    );
  }
  o.push(
    T(
      c.X(S0) - 4,
      c.Y((d101b[0] + d101b[1]) / 2) + 3,
      "D101B",
      `font-size="9" text-anchor="end" font-weight="700"`,
    ),
  );
  o.push(
    T(c.X(S1) + 6, c.Y((d101a[0] + d101a[1]) / 2) + 3, "D101A", `font-size="9" font-weight="700"`),
  );
  return c.view(o.join(""));
}

/* =================== C-2  basement plan =================== */
function basementPlan(): string {
  const k = 4.2;
  const c = planCanvas(k);
  const o: string[] = [c.rect(S0, S1, T0, T1, "#faf8f4", "none")];
  // stair zones overhead
  o.push(
    c.rect(
      lowerBand.s0,
      lowerBand.s1,
      lowerBand.t0,
      lowerBand.t1,
      "url(#lowZ)",
      LOW,
      1,
      'stroke-dasharray="6 3" fill-opacity=".75"',
    ),
  );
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
  o.push(
    c.rect(
      upperBand.s0,
      upperBand.s1,
      upperBand.t0,
      upperBand.t1,
      "url(#uppZ)",
      UPP,
      1,
      'stroke-dasharray="6 3" fill-opacity=".6"',
    ),
  );
  // cubby
  o.push(c.rect(cub.s0, cub.s1, cub.t0 - FRONT, cub.t0, "#1f7a6d", ACC, 0.8));
  o.push(c.rect(cub.s0 - FRONT, cub.s0, cub.t0 - FRONT, cub.t1, "#1f7a6d", ACC, 0.8));
  o.push(c.rect(cub.s0, cub.s1, cub.t0, cub.t1, "#e3f1ed", "none"));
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
      `font-size="10" text-anchor="middle" font-weight="700" fill="#3a3d41"`,
    ),
  );
  o.push(
    T(
      c.X(storage.s0 / 2),
      c.Y((cub.t0 + cub.t1) / 2) - 2,
      "fixed",
      `font-size="8.5" text-anchor="middle" fill="#5a5e63"`,
    ),
    T(
      c.X(storage.s0 / 2),
      c.Y((cub.t0 + cub.t1) / 2) + 9,
      "panel",
      `font-size="8.5" text-anchor="middle" fill="#5a5e63"`,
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
  // labels
  o.push(
    T(
      c.X((lowerBand.s0 + lowerBand.s1) / 2),
      c.Y(lowerBand.t1) + 13,
      "LOWER FLIGHT overhead — climbs east to the landing",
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
      c.X(78),
      c.Y(upperBand.t1) + 14,
      "UPPER FLIGHT overhead (route only)",
      `font-size="10" fill="${UPP}" text-anchor="middle" font-weight="700" ${HALO}`,
    ),
  );
  o.push(
    T(
      c.X(26),
      c.Y((upperBand.t1 + cub.t0 - FRONT) / 2) + 2,
      "OPEN — air and light",
      `font-size="9.5" fill="#5a5e63" text-anchor="start" ${HALO}`,
    ),
  );
  o.push(
    T(
      c.X(S0 - 12),
      c.Y((d101b[0] + d101b[1]) / 2) - 2,
      "D101B",
      `font-size="10" text-anchor="end" font-weight="700"`,
    ),
    T(
      c.X(S0 - 12),
      c.Y((d101b[0] + d101b[1]) / 2) + 10,
      "from the hall",
      `font-size="8.5" text-anchor="end" fill="#5a5e63"`,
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
  o.push(dim(c.XY([cub.s0 - FRONT, cub.t0]), c.XY([cub.s0 - FRONT, cub.t1]), `${ftin(CUBBY_IN)} inside`, -16, ACC, true));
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
  o.push(c.rect(S0, closetE, T0, T1, "#ede6da", "none"));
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
      upperBand.s0,
      upperBand.s1,
      upperBand.t0,
      upperBand.t1,
      "url(#uppZ)",
      UPP,
      1,
      'stroke-dasharray="6 3"',
    ),
  );
  o.push(
    c.rect(S1 - 39.5, S1, upperBand.t1, landing.t0, "url(#uppZ)", UPP, 1, 'stroke-dasharray="6 3"'),
  );
  o.push(
    c.rect(
      lowerBand.s0,
      lowerBand.s1,
      lowerBand.t0,
      lowerBand.t1,
      "url(#lowZ)",
      LOW,
      0.8,
      'stroke-dasharray="6 3" fill-opacity=".45"',
    ),
  );
  o.push(
    pline(
      [c.XY([S1 - 20, landing.t0 + 4]), c.XY([S1 - 20, T0 + 18]), c.XY([closetE + 2, T0 + 18])],
      UPP,
      3.2,
      'marker-end="url(#arU)"',
    ),
  );
  o.push(c.walls(L2, CLOSET));
  o.push(
    T(
      c.X((S0 + closetE) / 2),
      c.Y(closetN) - 30,
      "MAIN FLOOR",
      `font-size="10.5" text-anchor="middle" font-weight="700"`,
    ),
  );
  o.push(
    T(
      c.X((S0 + closetE) / 2),
      c.Y(closetN) - 17,
      `landing at ${ftin(L2H)}`,
      `font-size="9" text-anchor="middle" fill="#5a5e63"`,
    ),
  );
  o.push(
    T(
      c.X((S0 + closetE) / 2),
      c.Y((T0 + closetN) / 2) - 4,
      "STOR. 215",
      `font-size="10" text-anchor="middle" fill="${ORG}" font-weight="700" ${HALO}`,
    ),
  );
  o.push(
    T(
      c.X((S0 + closetE) / 2),
      c.Y((T0 + closetN) / 2) + 9,
      "eliminated — upper flight",
      `font-size="9" text-anchor="middle" fill="${ORG}" ${HALO}`,
    ),
  );
  o.push(
    T(
      c.X((S0 + closetE) / 2),
      c.Y((T0 + closetN) / 2) + 20,
      "arrives here",
      `font-size="9" text-anchor="middle" fill="${ORG}" ${HALO}`,
    ),
  );
  o.push(
    T(
      c.X((upperBand.s0 + upperBand.s1) / 2),
      c.Y(upperBand.t1) - 8,
      "UPPER FLIGHT — 7 risers if 7⅓″ is kept",
      `font-size="10" fill="${UPP}" text-anchor="middle" font-weight="700" ${HALO}`,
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
      c.X((landing.s0 + landing.s1) / 2),
      c.Y(landing.t1) + 25,
      `${ftin(ENTRY)} · D101A`,
      `font-size="9" fill="${LOW}" text-anchor="middle" ${HALO}`,
    ),
  );
  o.push(
    T(
      c.X((lowerBand.s0 + lowerBand.s1) / 2),
      c.Y((lowerBand.t0 + lowerBand.t1) / 2) + 3,
      "open to the lower flight below",
      `font-size="9.5" fill="${LOW}" text-anchor="middle" ${HALO}`,
    ),
  );
  o.push(
    T(c.X(S0) - 6, c.Y(48) - 2, "D216", `font-size="10" text-anchor="end" font-weight="700"`),
    T(c.X(S0) - 6, c.Y(48) + 10, "to the hall", `font-size="8.5" text-anchor="end" fill="#5a5e63"`),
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
  o.push(T(c.X(S0) + 4, c.Y(T0) + 30, "", ""));
  return c.view(o.join(""), 14);
}

/* =================== C-4  cubby front elevation =================== */
function cubbyFront(): string {
  const k = 3.4;
  const X = (s: number) => (s - S0 + 30) * k;
  const TOP = ENTRY + 84 + 14; // D101A's head is above the main floor: the well is open
  const H = (h: number) => (TOP + 8 - h) * k;
  const o: string[] = [];
  const wallT = 8;
  o.push(
    poly(
      [
        [X(S0 - wallT), H(0)],
        [X(S0), H(0)],
        [X(S0), H(TOP)],
        [X(S0 - wallT), H(TOP)],
      ],
      "url(#wallHatch)",
      INK,
      0.5,
    ),
  );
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
  o.push(
    poly(
      [
        [X(S0), H(L2H)],
        [X(closetE), H(L2H)],
        [X(closetE), H(L2H + 12)],
        [X(S0), H(L2H + 12)],
      ],
      "url(#slab)",
      INK,
      0.5,
    ),
  );
  o.push(
    T(
      X(closetE) + 6,
      H(L2H + 6) + 4,
      `main floor ${ftin(L2H)} at the west end · open well above the rest`,
      `font-size="10"`,
    ),
  );
  o.push(line([X(S0 - 30), H(0)], [X(S1 + 30), H(0)], INK, 1.6));
  o.push(T(X(S0 - 28), H(0) + 14, "basement floor 0′-0″", `font-size="9"`));
  // lower flight zone and the landing
  o.push(
    poly(
      [
        [X(lowerBand.s0), H(0)],
        [X(landing.s0), H(ENTRY - LANDING_FRAMING)],
        [X(landing.s0), H(ENTRY + 30)],
        [X(lowerBand.s0), H(30)],
      ],
      "url(#lowZ)",
      LOW,
      1,
      'stroke-dasharray="6 3"',
    ),
  );
  o.push(
    T(
      X((lowerBand.s0 + landing.s0) / 2) - 10,
      H(ENTRY / 2 + 30) - 4,
      "LOWER FLIGHT",
      `font-size="10.5" fill="${LOW}" font-weight="700" text-anchor="middle" ${HALO}`,
    ),
  );
  o.push(
    T(
      X((lowerBand.s0 + landing.s0) / 2) - 10,
      H(ENTRY / 2 + 30) + 9,
      "steps from the builder · slope shown straight",
      `font-size="9" fill="${LOW}" text-anchor="middle" ${HALO}`,
    ),
  );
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
  // cubby front
  const topAt = (s: number) =>
    Math.min(UNDER_LANDING, ((s - lowerBand.s0) / (landing.s0 - lowerBand.s0)) * UNDER_LANDING);
  const front: P[] = [
    [X(cub.s0), H(0)],
    [X(S1), H(0)],
    [X(S1), H(UNDER_LANDING)],
    [X(landing.s0), H(UNDER_LANDING)],
    [X(cub.s0), H(topAt(cub.s0))],
  ];
  o.push(poly(front, "#f1ede6", INK, 1));
  o.push(
    line(
      [X(cub.s0), H(topAt(cub.s0))],
      [X(landing.s0), H(UNDER_LANDING)],
      ACC,
      1.4,
      'stroke-dasharray="6 3"',
    ),
  );
  o.push(
    T(X(cub.s0) - 6, H(topAt(cub.s0)) - 4, "top follows the underside of the flight →", `font-size="9" fill="${ACC}" text-anchor="end" ${HALO}`),
  );
  // fixed panel / storage doors / litter doors
  const stH = Math.max(18, topAt(storage.s0) - 6);
  o.push(line([X(storage.s0), H(0)], [X(storage.s0), H(topAt(storage.s0))], INK, 0.8));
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
      "STORAGE — height to suit",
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
  o.push(cat(X(doorS0 - 30), H(0), 2.6));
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
  return svg(
    X(S0 - 40),
    H(TOP + 8),
    X(S1 + wallT) + 90 - X(S0 - 40),
    H(-24) - H(TOP + 8),
    o.join(""),
  );
}

/* =================== C-5  section through the litter end =================== */
function litterSection(): string {
  const k = 4.4;
  const X = (t: number) => (T1 + 20 - t) * k; // looking east: north on the left
  const TOP = ENTRY + 26;
  const H = (h: number) => (TOP + 6 - h) * k;
  const o: string[] = [];
  const tFront = cub.t0 - FRONT;
  o.push(
    poly(
      [
        [X(T1 + 8), H(-6)],
        [X(T1), H(-6)],
        [X(T1), H(TOP)],
        [X(T1 + 8), H(TOP)],
      ],
      "url(#wallHatch)",
      INK,
      0.5,
    ),
  );
  o.push(line([X(T1 + 10), H(0)], [X(tFront - 40), H(0)], INK, 1.6));
  // the landing, cut
  o.push(
    poly(
      [
        [X(T1), H(UNDER_LANDING)],
        [X(landing.t0), H(UNDER_LANDING)],
        [X(landing.t0), H(ENTRY)],
        [X(T1), H(ENTRY)],
      ],
      "url(#slab)",
      INK,
      0.8,
    ),
  );
  o.push(
    T(
      X(landing.t0) - 6,
      H(ENTRY) - 6,
      `entrance landing ${ftin(ENTRY)}`,
      `font-size="9.5" text-anchor="end" font-weight="700"`,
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
    T(X(T1) + 5, H(UNDER_LANDING - 4) + 13, "exhaust fan", `font-size="9"`), T(X(T1) + 5, H(UNDER_LANDING - 4) + 24, "duct route TBD", `font-size="8.5" fill="#5a5e63"`),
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
  // dims
  o.push(dim([X(T1), H(0) + 28], [X(cub.t0), H(0) + 28], `${ftin(CUBBY_IN)} inside`, 0, ACC, true));
  o.push(
    dim(
      [X(tFront) + 22, H(0)],
      [X(tFront) + 22, H(UNDER_LANDING)],
      `≈${ftin(UNDER_LANDING)}`,
      0,
      ACC,
      true,
    ),
  );
  o.push(dim([X(tFront) + 52, H(0)], [X(tFront) + 52, H(ENTRY)], ftin(ENTRY), 0, BLU));
  o.push(
    T(
      X(tFront) + 70,
      H(ENTRY + 8),
      "open stairwell →",
      `font-size="10" fill="#5a5e63"`,
    ),
  );
  o.push(T(X(T1) + 4, H(TOP) - 6, "north wall", `font-size="9" fill="#5a5e63"`));
  return svg(
    X(T1 + 14),
    H(TOP + 6),
    X(tFront - 62) - X(T1 + 14),
    H(-30) - H(TOP + 6),
    o.join(""),
  );
}

/* =================== sheets =================== */
const sheet = (no: string, title: string, sub: string, body: string, notes: string) => `
<section class="sheet"><div class="draft">DRAFT — STAIR LAYOUT PENDING</div><div class="body">${body}</div>
 <div class="tb"><div class="tb-l"><div class="proj">DIMPLE DELL RESIDENCE</div><div class="ttl">${title}</div><div class="sub">${sub}</div></div>
 <div class="tb-n">${notes}</div><div class="tb-r"><div class="no">${no}</div><div class="meta">Main stair S1 + cat cubby · Rev B, flipped stair · walls from A101/A102<br/>November 15, 2026 · Supersedes Rev A (Oct 11) · Not for construction</div></div></div></section>`;

/** Floor in front of D101B before the first riser: a 3 ft landing at the door. */
const DOOR_LANDING = 36;
const lowerRun = landing.s0 - (S0 + DOOR_LANDING);
const html = `<!doctype html><html><head><meta charset="utf-8"><title>Dimple Dell — Main Stair and Cat Room, Rev B draft</title><style>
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
  "What changed from Rev A",
  "Basement level · orange = lower flight, blue = upper flight (dashed: it is overhead)",
  `<div class="pair"><div><h4>Rev A — October 11 (superseded)</h4>${routeDiagram("A")}</div><div><h4>Rev B — the stair flipped</h4>${routeDiagram("B")}</div></div>
   <div class="side"><h3>The change</h3><ul>
    <li><b>Doors stay put:</b> D101B from the basement hall, D216 to the main-floor hall, D101A the east entrance.</li>
    <li><b>Lower flight</b> now climbs east along the <b>north wall</b> straight to the entrance landing at D101A.</li>
    <li><b>Upper flight</b> climbs from that landing toward the old storage closet, <b>STOR. 215</b>, which is eliminated.</li>
    <li>The <b>cat cubby</b> moves with the lower flight: under it and the entrance landing, now on the north wall.</li></ul>
    <div class="key"><span class="sw" style="background:${LOW}"></span> lower flight</div>
    <div class="key"><span class="sw" style="background:${UPP}"></span> upper flight</div>
    <div class="key"><span class="sw" style="background:#cfe6e1;border:1px solid ${ACC}"></span> cat cubby</div></div>`,
  `A <b>draft</b>: the builder moved stair walls to make the flip work and their layout has not arrived, so stairs are drawn as <b>zones and routes, not steps</b>. The doors, walls, landing height and cubby are drawn to the plans.`,
)}
${sheet(
  "C-2",
  "Basement plan — cat cubby",
  "Under the lower flight and the entrance landing · everything else stays open",
  `<div style="flex:1;height:100%;display:flex;align-items:center">${basementPlan()}</div>`,
  `Only the space under the <b>lower flight</b> and the <b>entrance landing</b> is closed in, along the north wall. Litter goes under the landing, storage under the middle of the flight, a fixed panel at the low end. Food and water move to the <b>south wall</b>, out in the open under the upper flight.`,
)}
${sheet(
  "C-3",
  "Main floor — where the upper flight arrives",
  "Second level · STOR. 215 walls shown dashed: removed",
  `<div style="flex:1;height:100%;display:flex;align-items:center">${mainPlan()}</div>`,
  `The upper flight leaves the entrance landing and arrives where <b>STOR. 215</b> was. Its two walls and door D215 go. The main floor then runs along the west end to the hall door <b>D216</b>, which does not move. Route only: steps and any turn landing are the builder's.`,
)}
${sheet(
  "C-4",
  "Cubby front — from the open side",
  "Looking north at the cubby · the lower flight's slope is a placeholder",
  `<div style="flex:1;height:100%;display:flex;align-items:center">${cubbyFront()}</div>`,
  `The litter end is under the <b>entrance landing</b>, which is fixed at ${ftin(ENTRY)} by the D101A sill. That is 1′-2⅔″ higher than the Rev A landing, so the litter doors can be about <b>${ftin(LITTER_DOOR_H)}</b> tall instead of 3′-11″. The cat flap is in the west leaf, about 5″ off the floor.`,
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
    <li><b>D101A</b>, the east entrance, sits on the landing above this space and does not affect it.</li></ul></div>`,
  `About <b>${ftin(UNDER_LANDING)}</b> of clear height under the landing, assuming ${LANDING_FRAMING}″ of landing framing. Code requires <b>½″ drywall</b> inside any enclosed space under a stair (IRC R302.7). The fan needs a duct route out; there is still no outside wall in the cubby.`,
)}
${sheet(
  "C-6",
  "For the builder",
  "What this draft is waiting on",
  `<div style="display:flex;gap:0.3in;width:100%;align-items:flex-start">
    <div style="flex:1.1"><div class="callout"><h3>Needed from the builder to finish this set</h3><ol style="margin:0;padding-left:1.2em;font-size:9.5pt;line-height:1.45">
      <li><b>The stair layout:</b> riser and tread counts per flight, any winders or turn landing, and where the lower flight starts.</li>
      <li><b>Which stair walls moved</b>, and where they are now. The walls in this set are the permit set's.</li>
      <li><b>Flight widths</b> and the size of the entrance landing (drawn ${ftin(landing.s1 - landing.s0)} × ${ftin(landing.t1 - landing.t0)}).</li>
      <li><b>Landing framing depth</b> (assumed ${LANDING_FRAMING}″), which sets the litter-end height.</li>
      <li><b>Railing design</b> for the open sides.</li></ol></div>
      <div class="side" style="width:auto;margin-top:12px"><h3>Checks the layout has to meet</h3><ul>
      <li>The entrance landing is fixed at <b>${ftin(ENTRY)}</b> by the D101A sill. With Rev A's 7⅓″ risers that is <b>11 risers</b> up, and <b>7 more</b> to the main floor at ${ftin(L2H)}.</li>
      <li>After a 3′ landing inside D101B, the north wall has about <b>${ftin(lowerRun)}</b> of run, room for about ${Math.floor(lowerRun / 10)} ten-inch treads, not the 10 a straight flight of 11 risers needs. Expect winders, a landing, or a start further west.</li></ul></div></div>
    <div style="flex:1" class="side"><h3>Carried over from Rev A</h3><ul>
      <li>Confirm the space under the lower flight and landing is open framing, nothing bearing.</li>
      <li>Exhaust fan for the litter end; duct route TBD.</li>
      <li>Light, switch outside, and an outlet inside the cubby.</li>
      <li>½″ drywall inside the enclosed space (IRC R302.7).</li>
      <li>Paint-grade doors on concealed hinges; size the flap to the biggest cat.</li></ul>
      <h3>Superseded</h3><ul><li>Rev A sheets S-1 to S-8 (October 11, 2026). Keep them for the old stair only.</li></ul></div></div>`,
  `Built from the permit-set walls and doors, the owner's description of the flip, and Rev A's cubby. <b>Nothing about the new steps is drawn</b> until the builder's layout arrives; the zones are placeholders.`,
)}
</body></html>`;

writeFileSync(outPath, html);
console.log(
  "wrote",
  outPath,
  "| stairwell s",
  f1(S0),
  "→",
  f1(S1),
  "t",
  f1(T0),
  "→",
  f1(T1),
  "| landing",
  ftin(ENTRY),
  "| under landing",
  ftin(UNDER_LANDING),
  "| north run",
  ftin(lowerRun),
);
