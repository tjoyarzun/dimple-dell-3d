import fs from "node:fs";
import { planOffset, frameToWorldXZ, frameToPage } from "../../src/geometry/coords.ts";
import { paintableWalls } from "../../src/geometry/buildWalls.ts";
import { parseModel } from "../../src/model/loadModel.ts";

const model = parseModel(JSON.parse(fs.readFileSync("src/model/house.model.json", "utf8")));
const off = planOffset(model);
const paint = paintableWalls(model);

/** Floor plate per level, world XZ. Covers the whole storey including unfilled rooms. */
const slabOf = new Map(
  model.levels.map((l) => [
    l.id,
    l.slab.map(([x, y, w, h]) => ({
      x0: x - off.x, x1: x + w - off.x, z0: -(y + h - off.z), z1: -(y - off.z),
    })),
  ]),
);
const hit = (rs: { x0: number; x1: number; z0: number; z1: number }[], x: number, z: number) =>
  rs.some((r) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1);

const rows: string[] = [];
for (const wall of model.walls) {
  const fr = model.frames.find((f) => f.id === wall.frame)!;
  const [ax, az] = frameToWorldXZ(wall.start, fr, off);
  const [bx, bz] = frameToWorldXZ(wall.end, fr, off);
  const angle = Math.atan2(bz - az, bx - ax);
  const nx = -Math.sin(angle), nz = Math.cos(angle);
  const half = wall.thickness / 2;
  const rs = slabOf.get(wall.level) ?? [];
  // OFF the slab at both 2 and 4 ft = outdoors. The slab overhangs the wall
  // face by inches, so a short probe reads floor on both sides and says nothing.
  let offPlus = 0, offMinus = 0;
  const N = 11;
  for (let i = 1; i <= N; i++) {
    const t = i / (N + 1);
    const cx = ax + (bx - ax) * t, cz = az + (bz - az) * t;
    for (const d of [2, 4]) {
      if (!hit(rs, cx + nx * (half + d), cz + nz * (half + d))) offPlus++;
      if (!hit(rs, cx - nx * (half + d), cz - nz * (half + d))) offMinus++;
    }
  }
  const need = Math.round(N * 2 * 0.6);
  const exposed = offPlus >= need || offMinus >= need;
  if (exposed && !paint.has(wall.id)) {
    const a = frameToPage(wall.start, fr), b = frameToPage(wall.end, fr);
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const near = model.rooms
      .filter((r) => r.labelAt && r.level === wall.level)
      .map((r) => ({ r, d: Math.hypot(r.labelAt![0] - mid[0]!, r.labelAt![1] - mid[1]!) }))
      .sort((x, y) => x.d - y.d).slice(0, 2)
      .map((x) => `${x.r.num} ${x.r.name}`);
    rows.push(`  ${wall.id} ${wall.level} ${wall.kind.padEnd(13)} len=${len.toFixed(1)}ft  near: ${near.join(", ")}`);
  }
}
console.log(`Walls with a face OUTDOORS that are not paintable: ${rows.length}`);
console.log(rows.join("\n"));
