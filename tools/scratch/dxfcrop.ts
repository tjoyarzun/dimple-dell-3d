/**
 * Render raw DXF line work in a plan-coordinate window, with the extracted
 * model overlaid. Diagnostic only — not part of the build.
 *
 * Usage: dxfcrop <sheet> <cx> <cy> <halfFt> <out.svg> [layerRegex]
 *
 * The overlay is the point: the drawing in black, what the model actually
 * holds in colour on top of it, so a missing wall or a stair in the wrong
 * place is a difference you can see rather than one you have to infer.
 */
import fs from "node:fs";
import { readDxf, toFeet } from "../lib/dxf.ts";

const [sheet, cx, cy, half, out, layerRx] = process.argv.slice(2);
const CX = Number(cx),
  CY = Number(cy),
  R = Number(half);
const keep = layerRx ? new RegExp(layerRx, "i") : null;
const es = readDxf(`tools/out/${sheet}.dxf`);
const S = 1100 / (2 * R);
const X = (x: number) => (x - (CX - R)) * S;
const Y = (y: number) => (CY + R - y) * S;
const W = 2 * R * S;

const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

let s = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${W}" viewBox="0 0 ${W} ${W}"><rect width="${W}" height="${W}" fill="#fff"/><style>text{font:600 11px system-ui}</style>`;

for (const e of es) {
  if (e.type !== "LINE" || !e.a || !e.b) continue;
  if (keep && !keep.test(e.layer)) continue;
  const ax = toFeet(e.a[0]),
    ay = toFeet(e.a[1]),
    bx = toFeet(e.b[0]),
    by = toFeet(e.b[1]);
  if (Math.max(ax, bx) < CX - R || Math.min(ax, bx) > CX + R) continue;
  if (Math.max(ay, by) < CY - R || Math.min(ay, by) > CY + R) continue;
  const strs = /STRS|STAIR/i.test(e.layer);
  const c = strs ? "#c81e1e" : /FNDN/i.test(e.layer) ? "#0a7d55" : "#111";
  s += `<line x1="${X(ax).toFixed(1)}" y1="${Y(ay).toFixed(1)}" x2="${X(bx).toFixed(1)}" y2="${Y(by).toFixed(1)}" stroke="${c}" stroke-width="${strs ? 1.4 : 2}"/>`;
}

// ── the model, overlaid ────────────────────────────────────────────────────
const m = JSON.parse(fs.readFileSync("src/model/house.model.json", "utf8"));
const f2p = (p: number[], fr: { rotationDeg: number; origin: number[] }): [number, number] => {
  const t = (fr.rotationDeg * Math.PI) / 180,
    c = Math.cos(t),
    sn = Math.sin(t);
  return [p[0]! * c - p[1]! * sn + fr.origin[0]!, p[0]! * sn + p[1]! * c + fr.origin[1]!];
};
const level = sheet === "a101" ? "L1" : "L2";
for (const w of m.walls) {
  if (w.level !== level) continue;
  const fr = m.frames.find((f: { id: string }) => f.id === w.frame);
  const a = f2p(w.start, fr),
    b = f2p(w.end, fr);
  if (Math.max(a[0], b[0]) < CX - R || Math.min(a[0], b[0]) > CX + R) continue;
  if (Math.max(a[1], b[1]) < CY - R || Math.min(a[1], b[1]) > CY + R) continue;
  s += `<line x1="${X(a[0])}" y1="${Y(a[1])}" x2="${X(b[0])}" y2="${Y(b[1])}" stroke="#2a7fd0" stroke-width="${Math.max(2, w.thickness * S)}" opacity="0.42"/>`;
  s += `<text x="${(X(a[0]) + X(b[0])) / 2}" y="${(Y(a[1]) + Y(b[1])) / 2}" fill="#1a5fa0" opacity="0.85">${w.id.replace("W-" + level + "-", "")}${w.risesToRoof ? "^" : ""} h${(w.height ?? 0).toFixed(1)}</text>`;
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  for (const o of w.openings) {
    const sp = m.openings[o.ref];
    if (!sp) continue;
    const t0 = o.offset / L,
      t1 = (o.offset + sp.width) / L;
    const p0 = [a[0] + (b[0] - a[0]) * t0, a[1] + (b[1] - a[1]) * t0];
    const p1 = [a[0] + (b[0] - a[0]) * t1, a[1] + (b[1] - a[1]) * t1];
    s += `<line x1="${X(p0[0]!)}" y1="${Y(p0[1]!)}" x2="${X(p1[0]!)}" y2="${Y(p1[1]!)}" stroke="#ff8c00" stroke-width="${Math.max(4, w.thickness * S * 1.2)}" opacity="0.9"/>`;
    s += `<text x="${X(p0[0]!)}" y="${Y(p0[1]!) + 12}" fill="#a35a00">${sp.a501Mark ?? o.ref}</text>`;
  }
}
// Driveway paving and the level slabs/decks, so a hole in the paving is
// visible against the line work that bounds it.
for (const [rx, ry, rw, rh] of m.driveway.rects as [number, number, number, number][]) {
  s += `<rect x="${X(rx)}" y="${Y(ry + rh)}" width="${rw * S}" height="${rh * S}" fill="#2a7fd0" opacity="0.35"/>`;
}
for (const lv of m.levels) {
  for (const [rx, ry, rw, rh] of (lv.deck ?? []) as [number, number, number, number][]) {
    s += `<rect x="${X(rx)}" y="${Y(ry + rh)}" width="${rw * S}" height="${rh * S}" fill="#2fa36b" opacity="0.22"/>`;
  }
}
for (const [i, run] of m.stairs.entries()) {
  for (const t of run.treads) {
    s += `<line x1="${X(t[0])}" y1="${Y(t[1])}" x2="${X(t[2])}" y2="${Y(t[3])}" stroke="#7b3fbf" stroke-width="2" opacity="0.7"/>`;
  }
  const t0 = run.treads[0];
  s += `<text x="${X((t0[0] + t0[2]) / 2)}" y="${Y((t0[1] + t0[3]) / 2)}" fill="#5a2a90">${run.stairId}#${i}</text>`;
}

for (const e of es) {
  if (!e.text) continue;
  const p = e.a;
  if (!p) continue;
  const px = toFeet(p[0]),
    py = toFeet(p[1]);
  if (px < CX - R || px > CX + R || py < CY - R || py > CY + R) continue;
  const t = e.text
    .replace(/\\[A-Za-z][^;]*;/g, "")
    .replace(/[{}]/g, "")
    .trim();
  if (!t || t.length > 22 || /^\d|"|EQ/.test(t)) continue;
  s += `<text x="${X(px).toFixed(1)}" y="${Y(py).toFixed(1)}" fill="#888">${esc(t)}</text>`;
}
s += `<text x="8" y="18" fill="#111">${sheet} ${level} @ ${CX},${CY} ±${R}ft — black=drawn  blue=model wall  orange=opening  purple=stair  red=drawn stair</text></svg>`;
fs.writeFileSync(out!, s);
console.error("wrote", out);
