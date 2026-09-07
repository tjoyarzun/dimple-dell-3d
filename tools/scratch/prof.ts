import fs from "node:fs";
import { roofUndersideAt } from "../../src/geometry/roofHeight.ts";
import { frameToPage } from "../../src/geometry/coords.ts";
import type { HouseModel } from "../../src/model/schema.ts";
const model = JSON.parse(fs.readFileSync("src/model/house.model.json", "utf8")) as HouseModel;
for (const id of process.argv.slice(2)) {
  const wall = model.walls.find((w) => w.id === id)!;
  const frame = model.frames.find((f) => f.id === wall.frame)!;
  const level = model.levels.find((l) => l.id === wall.level)!;
  const flat = wall.height ?? level.defaultCeilingHeight ?? 0;
  const a = frameToPage(wall.start, frame);
  const b = frameToPage(wall.end, frame);
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  console.log(`${id} len=${len.toFixed(2)} flat=${flat} rises=${wall.risesToRoof} kind=${wall.kind}`);
  const out: string[] = [];
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    const at: [number, number] = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    const s = roofUndersideAt(model, wall.level, at);
    out.push(`${(t * len).toFixed(1)}ft:${s === null ? "none" : s.toFixed(1)}`);
  }
  console.log("  soffit along wall:", out.join("  "));
  for (const o of wall.openings) {
    const sp = model.openings[o.ref]!;
    console.log(`  opening ${sp.a501Mark ?? o.ref} at ${o.offset.toFixed(2)}..${(o.offset + sp.width).toFixed(2)}ft head=${(sp.sill! + sp.height).toFixed(2)}`);
  }
}
