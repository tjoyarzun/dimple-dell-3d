import fs from "node:fs";
import { wallFaces, paintableWalls } from "../../src/geometry/buildWalls.ts";
import { planOffset } from "../../src/geometry/coords.ts";
import { parseModel } from "../../src/model/loadModel.ts";

const model = parseModel(JSON.parse(fs.readFileSync("src/model/house.model.json", "utf8")));
const faces = wallFaces(model, planOffset(model));
const paint = paintableWalls(model);

const tally: Record<string, Record<string, number>> = {};
for (const w of model.walls) {
  const f = faces.get(w.id)!;
  const state = f.internal ? "both sides rooms" : f.inner ? "one side room" : "no room either side";
  tally[w.kind] ??= {};
  tally[w.kind]![state] = (tally[w.kind]![state] ?? 0) + 1;
}
for (const [kind, states] of Object.entries(tally)) {
  console.log(kind.padEnd(16), Object.entries(states).map(([k, v]) => `${k}: ${v}`).join("   "));
}
console.log("\npaintable:", paint.size, "of", model.walls.length);
const split = model.walls.filter((w) => faces.get(w.id)?.inner).length;
console.log("walls whose inner face gets peeled off:", split);
