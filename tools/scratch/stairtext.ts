import { readDxf, toFeet } from "../lib/dxf.ts";
const sheet = process.argv[2] ?? "a102";
const es = readDxf(`tools/out/${sheet}.dxf`);
const rx = /RISER|TREAD|\bUP\b|\bDN\b|STAIR|LANDING|\bR\b|ENTRY|PORCH|STOOP|GRADE|WALK|RETAIN|EQ/i;
const out: string[] = [];
for (const e of es) {
  if (!e.text) continue;
  const t = e.text.replace(/\\[A-Za-z][^;]*;/g, "").replace(/[{}]/g, "").trim();
  if (!t || !rx.test(t)) continue;
  const p = e.a;
  if (!p) continue;
  out.push(`${toFeet(p[0]).toFixed(1)}\t${toFeet(p[1]).toFixed(1)}\t${e.layer}\t${t.slice(0, 70)}`);
}
console.log(out.join("\n"));
console.log("total", out.length);
