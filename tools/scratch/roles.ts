import fs from "node:fs";
import { wallRoles, THEMES, themeFinishes } from "../../src/scene/themes.ts";
import { FINISH_BY_ID } from "../../src/scene/textures.ts";
import { parseModel } from "../../src/model/loadModel.ts";

const model = parseModel(JSON.parse(fs.readFileSync("src/model/house.model.json", "utf8")));
const roles = wallRoles(model);
const tally: Record<string, number> = {};
for (const r of roles.values()) tally[r] = (tally[r] ?? 0) + 1;
console.log("roles:", JSON.stringify(tally), " total", roles.size, "of", model.walls.length);
console.log("accent walls:", [...roles].filter(([, r]) => r === "accent").map(([id]) => id).join(" "));
for (const t of THEMES) {
  const bad = [t.base, t.accent, t.plinth].filter((f) => !FINISH_BY_ID.has(f));
  console.log(`${t.id.padEnd(10)} covers ${Object.keys(themeFinishes(model, t)).length} walls`, bad.length ? "MISSING " + bad.join(",") : "");
}
