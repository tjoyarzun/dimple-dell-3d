/**
 * Capture the legacy wall-id map, once, before the ids change.
 *
 * ## Why this has to run first
 *
 * Wall ids used to be the wall's index in the emitted array, so they carry no
 * geometry. `src/model/wallId.ts` replaces them with ids that describe where
 * the wall is — which means a stale id from a future rebuild can be resolved by
 * measurement. A stale id from the PAST cannot: `W-L1-003` says nothing about
 * where wall 3 was.
 *
 * Saved user schemes store finishes keyed on wall id. So the only moment the
 * old-to-new mapping can be recovered is while the committed model still
 * carries the old ids AND the geometry they belonged to — that is, now, before
 * `10-dxf-model.ts` starts emitting the new form.
 *
 * Run once:
 *
 *     pnpm tsx tools/12-idmap.ts            # print the diff
 *     pnpm tsx tools/12-idmap.ts --write    # emit src/model/wallIdMigration.ts
 *
 * The emitted file is committed and is not regenerated afterwards. It is a
 * historical record, not a derived artefact — regenerating it against a model
 * that already has new ids would map every id to itself and quietly throw away
 * the only copy of the mapping.
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { assignWallIds, isLegacyWallId, type IdFrame, type IdWall } from "../src/model/wallId.ts";

const ROOT = join(import.meta.dirname, "..");
const MODEL = join(ROOT, "src/model/house.model.json");
const OUT = join(ROOT, "src/model/wallIdMigration.ts");

const write = process.argv.includes("--write");

interface RawModel {
  walls: (IdWall & { id: string })[];
  frames: IdFrame[];
}
const model = JSON.parse(readFileSync(MODEL, "utf8")) as RawModel;

const ids = assignWallIds(model.walls, model.frames);
const pairs: [string, string][] = [];
const notLegacy: string[] = [];

model.walls.forEach((w, i) => {
  const next = ids[i];
  if (next == null) throw new Error(`no stable id for ${w.id} — a frame is missing`);
  if (!isLegacyWallId(w.id)) {
    notLegacy.push(w.id);
    return;
  }
  if (w.id !== next) pairs.push([w.id, next]);
});

console.log(`${model.walls.length} walls`);
console.log(`  legacy ids remapped: ${pairs.length}`);
console.log(`  already in the new form (left alone): ${notLegacy.length}`);
const targets = new Set(pairs.map(([, n]) => n));
if (targets.size !== pairs.length) {
  throw new Error(`two legacy ids map to the same stable id — the map would be lossy`);
}

if (!write) {
  for (const [o, n] of pairs.slice(0, 8)) console.log(`    ${o} -> ${n}`);
  if (pairs.length > 8) console.log(`    ... and ${pairs.length - 8} more`);
  console.log(`\nPass --write to emit ${OUT.replace(ROOT + "/", "")}`);
  process.exit(0);
}

if (existsSync(OUT)) {
  console.error(`\nRefusing to overwrite ${OUT.replace(ROOT + "/", "")}.`);
  console.error(`It is the only record of the pre-rebuild ids. Delete it by hand if you`);
  console.error(`really mean to discard it, and understand that saved schemes made before`);
  console.error(`the rebuild will then load with no finishes.`);
  process.exit(1);
}

const body = `/**
 * Legacy wall ids, mapped to the ids that replaced them. GENERATED ONCE.
 *
 * Wall ids used to be array indices (\`W-L1-003\`), which carry no geometry, so
 * a saved scheme made before the change cannot be re-resolved by measurement
 * the way a newer one can. This map is the only record of which wall each old
 * id meant, captured by \`tools/12-idmap.ts\` from the last model that still
 * had them.
 *
 * ⚠️ Do not regenerate this file. Run against a model that already carries the
 * new ids it would map every id to itself and the mapping would be lost. The
 * tool refuses to overwrite it for that reason.
 *
 * Consumed by \`fromWire\` in src/state/scheme.ts.
 */

/** Old index-based id -> the placed id for the same wall. */
export const LEGACY_WALL_IDS: Readonly<Record<string, string>> = {
${pairs.map(([o, n]) => `  "${o}": "${n}",`).join("\n")}
};
`;

writeFileSync(OUT, body);
console.log(`\nWrote ${OUT.replace(ROOT + "/", "")} — ${pairs.length} entries. Commit it.`);
