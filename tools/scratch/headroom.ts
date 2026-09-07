/**
 * Which openings poke out through the top of their own wall.
 *
 * A wall that rises to the roof gets a raked top edge from the roof soffit.
 * The opening rectangle is punched at its own head height and is only clamped
 * to the shape's MAXIMUM height — so where the soffit dips below an opening's
 * head, the hole's top edge lies outside the outline and the extrusion comes
 * out as a torn wedge instead of a door with a lintel over it.
 */
import fs from "node:fs";
import { roofUndersideAt } from "../../src/geometry/roofHeight.ts";
import { frameToPage } from "../../src/geometry/coords.ts";
import type { HouseModel } from "../../src/model/schema.ts";

const model = JSON.parse(fs.readFileSync("src/model/house.model.json", "utf8")) as HouseModel;

const rows: { margin: number; line: string }[] = [];
for (const wall of model.walls) {
  if (wall.openings.length === 0) continue;
  const frame = model.frames.find((f) => f.id === wall.frame);
  const level = model.levels.find((l) => l.id === wall.level);
  if (!frame || !level) continue;
  const flat = wall.height ?? level.defaultCeilingHeight ?? 0;
  const a = frameToPage(wall.start, frame);
  const b = frameToPage(wall.end, frame);
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;

  for (const o of wall.openings) {
    const spec = model.openings[o.ref];
    if (!spec || spec.sill === null) continue;
    const head = spec.sill + spec.height;
    let lowest = Infinity;
    const N = 12;
    for (let i = 0; i <= N; i++) {
      const t = (o.offset + (i / N) * spec.width) / len;
      const at: [number, number] = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      const soffit = wall.risesToRoof ? roofUndersideAt(model, wall.level, at) : null;
      lowest = Math.min(lowest, soffit === null ? flat : Math.max(flat, soffit));
    }
    rows.push({
      margin: lowest - head,
      line:
        `${(lowest - head).toFixed(2).padStart(6)}ft over ${spec.a501Mark ?? o.ref} ` +
        `(${spec.kind}${spec.exterior ? ", EXTERIOR" : ""}) in ${wall.id} ${wall.kind}` +
        `${wall.risesToRoof ? " rises" : ""}  head=${head.toFixed(2)} top=${lowest.toFixed(2)}`,
    });
  }
}
rows.sort((x, y) => x.margin - y.margin);
console.log("Least wall above an opening's head, worst first:\n");
for (const r of rows.slice(0, 14)) console.log("  " + r.line);
const tight = rows.filter((r) => r.margin < 0.5).length;
console.log(`\n${tight} openings with under 6" of wall above the head, of ${rows.length}.`);
