/**
 * Scheme file -> `tools/out/schedule.json`, plus the report worth reading.
 *
 * Takes a scheme exported from the viewer's Saves panel (the download button
 * beside a named save). Prints the takeoff and, deliberately, the walls with
 * NO material: those are the ones a contractor hits on site, so they are named
 * rather than quietly left out of the totals.
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { basename } from "node:path";
import { loadModel } from "../src/model/loadModel.ts";
import { FINISH_BY_ID } from "../src/scene/textures.ts";
import { buildSchedule, ELEVATION_ORDER, type SchemeWire } from "./lib/schedule.ts";

const file = process.argv[2];
if (!file) {
  console.error("usage: tsx tools/20-schedule.ts <scheme.json>");
  console.error("  export one from the viewer: Saves -> download beside a named save");
  process.exit(2);
}

const raw: unknown = JSON.parse(readFileSync(file, "utf8"));
const rec = raw as { scheme?: SchemeWire; name?: string } & SchemeWire;
// A downloaded file wraps the wire in {kind,version,name,savedAt,scheme}; a
// bare wire object is also accepted so a hand-made one still works.
const wire: SchemeWire = rec.scheme ?? rec;
const schemeName = rec.name ?? "(unnamed)";

const d = buildSchedule(loadModel(), wire, { schemeName, sourceFile: basename(file) });
mkdirSync("tools/out", { recursive: true });
writeFileSync("tools/out/schedule.json", JSON.stringify(d, null, 2));

const n1 = (n: number): string => n.toFixed(1);
const netOf = (ws: typeof d.walls): number => ws.reduce((t, w) => t + w.netSf, 0);
const unspecified = d.walls.filter((w) => !w.finish);

console.log(`scheme: ${schemeName}`);
console.log(`exterior walls (a face on the weather, >= 0.3 ft): ${d.walls.length}`);
console.log(
  `carrying a material: ${d.walls.length - unspecified.length}, unspecified: ${unspecified.length}`,
);
if (unspecified.length > 0) {
  console.log(
    `  !! ${unspecified.map((w) => w.tag).join(", ")}  (${n1(netOf(unspecified))} sf) ` +
      `— these face the weather with no material named`,
  );
}

const byFinish = new Map<string, { n: number; sf: number }>();
for (const w of d.walls) {
  const key = w.finish ?? "(none)";
  const e = byFinish.get(key) ?? { n: 0, sf: 0 };
  e.n++;
  e.sf += w.netSf;
  byFinish.set(key, e);
}
console.log("\nmaterial takeoff (net of openings):");
for (const [id, v] of [...byFinish].sort((a, b) => b[1].sf - a[1].sf)) {
  const label = FINISH_BY_ID.get(id)?.label ?? id;
  console.log(`  ${label.padEnd(40)} ${String(v.n).padStart(3)} walls ${n1(v.sf).padStart(9)} sf`);
}

console.log(`\nnet exterior wall area: ${n1(netOf(d.walls))} sf`);
console.log(`openings deducted:      ${n1(d.walls.reduce((t, w) => t + w.openSf, 0))} sf`);
console.log(`roof:                   ${d.roofLabel ?? "(model default, light zinc)"}`);
console.log("\nby elevation:");
for (const face of ELEVATION_ORDER) {
  const g = d.walls.filter((w) => w.facing === face);
  if (g.length === 0) continue;
  console.log(
    `  ${face.padEnd(3)} ${String(g.length).padStart(3)} walls ${n1(netOf(g)).padStart(9)} sf` +
      `   ${g[0]!.tag}..${g[g.length - 1]!.tag}`,
  );
}
console.log("\nwrote tools/out/schedule.json");
