import fs from "node:fs";
import { wallFaces, paintableWalls } from "../../src/geometry/buildWalls.ts";
import { planOffset, frameToPage } from "../../src/geometry/coords.ts";
import { parseModel } from "../../src/model/loadModel.ts";

const model = parseModel(JSON.parse(fs.readFileSync("src/model/house.model.json", "utf8")));
const faces = wallFaces(model, planOffset(model));
const paint = paintableWalls(model);

const envelope = model.walls.filter(
  (w) => w.kind === "exterior-2x6" || w.kind === "foundation" || w.kind === "garage",
);
console.log(`envelope walls: ${envelope.length}, of which paintable: ${envelope.filter((w) => paint.has(w.id)).length}`);
console.log("\nEnvelope walls that are NOT paintable:");
for (const w of envelope) {
  if (paint.has(w.id)) continue;
  const fr = model.frames.find((f) => f.id === w.frame)!;
  const a = frameToPage(w.start, fr);
  const b = frameToPage(w.end, fr);
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  // Nearest room label on each side, for a human-readable location.
  const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const near = model.rooms
    .filter((r) => r.labelAt && r.level === w.level)
    .map((r) => ({ r, d: Math.hypot(r.labelAt![0] - mid[0]!, r.labelAt![1] - mid[1]!) }))
    .sort((x, y) => x.d - y.d)
    .slice(0, 2)
    .map((x) => `${x.r.num} ${x.r.name} (${x.d.toFixed(0)}ft)`);
  console.log(
    `  ${w.id} ${w.level} ${w.kind.padEnd(13)} len=${len.toFixed(1)}ft  ` +
      `internal=${faces.get(w.id)?.internal}  near: ${near.join(", ")}`,
  );
}
