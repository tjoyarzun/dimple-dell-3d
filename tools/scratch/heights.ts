import fs from "node:fs";
import { frameToPage } from "../../src/geometry/coords.ts";
import { roofUndersideAt } from "../../src/geometry/roofHeight.ts";
import { parseModel } from "../../src/model/loadModel.ts";

const model = parseModel(JSON.parse(fs.readFileSync("src/model/house.model.json", "utf8")));
const rows: { id: string; level: string; storey: number; top: number }[] = [];
for (const w of model.walls) {
  if (w.kind === "foundation" || w.kind === "interior-2x4" || w.kind === "plumbing-2x6") continue;
  const fr = model.frames.find((f) => f.id === w.frame)!;
  const lv = model.levels.find((l) => l.id === w.level)!;
  const a = frameToPage(w.start, fr), b = frameToPage(w.end, fr);
  let top = 0;
  for (let i = 0; i <= 7; i++) {
    const t = i / 7;
    const s = roofUndersideAt(model, w.level, [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    if (s !== null && s > top) top = s;
  }
  rows.push({ id: w.id, level: w.level, storey: lv.defaultCeilingHeight ?? 0, top });
}
rows.sort((x, y) => y.top - x.top);
console.log("wall soffit heights above their own floor, tallest first:");
for (const r of rows.slice(0, 26)) {
  console.log(`  ${r.id} ${r.level} storey=${r.storey} top=${r.top.toFixed(1)}  (+${(r.top - r.storey).toFixed(1)})`);
}
for (const t of [3, 5, 8, 9, 10]) {
  console.log(`threshold storey+${t}: ${rows.filter((r) => r.top > r.storey + t).length} accent walls`);
}
