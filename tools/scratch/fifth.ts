import fs from "node:fs";
import { wallRoles } from "../../src/scene/themes.ts";
import { wallFaces } from "../../src/geometry/buildWalls.ts";
import { planOffset, frameToPage } from "../../src/geometry/coords.ts";
import { parseModel } from "../../src/model/loadModel.ts";

const model = parseModel(JSON.parse(fs.readFileSync("src/model/house.model.json", "utf8")));
const off = planOffset(model);
const roles = wallRoles(model);
const faces = wallFaces(model, off);

const lenOf = (id: string): number => {
  const w = model.walls.find((q) => q.id === id)!;
  const fr = model.frames.find((f) => f.id === w.frame)!;
  const a = frameToPage(w.start, fr);
  const b = frameToPage(w.end, fr);
  return Math.hypot(b[0] - a[0], b[1] - a[1]);
};

// How much of each role is actually VISIBLE — i.e. has a face outdoors —
// measured in feet of wall, not wall count. A buried foundation wall counts
// for nothing on screen.
console.log("role      walls  outdoor  ft outdoors  ft total");
for (const role of ["site", "plinth", "base", "accent"] as const) {
  const ids = [...roles].filter(([, r]) => r === role).map(([id]) => id);
  const out = ids.filter((id) => faces.get(id)?.outer);
  const ftOut = out.reduce((s, id) => s + lenOf(id), 0);
  const ftAll = ids.reduce((s, id) => s + lenOf(id), 0);
  console.log(
    role.padEnd(9),
    String(ids.length).padStart(5),
    String(out.length).padStart(8),
    ftOut.toFixed(0).padStart(12),
    ftAll.toFixed(0).padStart(9),
  );
}

// Is the garage a candidate 5th mass? Which walls bound room 217 / 218.
const garage = model.rooms.filter((r) => /GARAGE|218/.test(r.name) || r.num === "217" || r.num === "218");
console.log("\ngarage rooms:", garage.map((r) => `${r.num} ${r.name} region=${r.regionIndex}`).join(", "));
const gRects = garage
  .filter((r) => r.regionIndex !== null)
  .flatMap((r) => model.roomRegions[r.regionIndex!] ?? [])
  .map(([x, y, w, h]) => ({ x0: x - off.x, x1: x + w - off.x, z0: -(y + h - off.z), z1: -(y - off.z) }));
console.log("garage region rects:", gRects.length);

// ── where the plinth's and base's footage actually sits ──────────────────
const hit = (rs: { x0: number; x1: number; z0: number; z1: number }[], x: number, z: number) =>
  rs.some((r) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1);
const regionsFor = (pred: (name: string, num: string) => boolean, level: string) =>
  model.rooms
    .filter((r) => r.level === level && r.regionIndex !== null && pred(r.name, r.num))
    .flatMap((r) => model.roomRegions[r.regionIndex!] ?? [])
    .map(([x, y, w, h]) => ({ x0: x - off.x, x1: x + w - off.x, z0: -(y + h - off.z), z1: -(y - off.z) }));

/** Feet of wall in `role` that bounds any of `rects`. */
const footageTouching = (role: string, rects: { x0: number; x1: number; z0: number; z1: number }[]) => {
  let ft = 0;
  const ids: string[] = [];
  for (const [id, r] of roles) {
    if (r !== role) continue;
    const w = model.walls.find((q) => q.id === id)!;
    const fr = model.frames.find((f) => f.id === w.frame)!;
    const a = frameToPage(w.start, fr), b = frameToPage(w.end, fr);
    // A wall bounds the space if a probe just off either face lands in it.
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const nx = -(b[1] - a[1]) / len, ny = (b[0] - a[0]) / len;
    let n = 0;
    for (let i = 1; i <= 9; i++) {
      const t = i / 10;
      const px = a[0] + (b[0] - a[0]) * t, py = a[1] + (b[1] - a[1]) * t;
      for (const s of [1, -1]) {
        const qx = px + nx * s * (w.thickness / 2 + 0.8);
        const qy = py + ny * s * (w.thickness / 2 + 0.8);
        if (hit(rects, qx - off.x, -(qy - off.z))) n++;
      }
    }
    if (n >= 3) { ft += len; ids.push(id); }
  }
  return { ft, n: ids.length };
};

const adu = regionsFor((name) => /^ADU/.test(name), "L1");
const garageR = regionsFor((_n, num) => num === "217" || num === "218", "L2");
console.log("\nADU regions:", adu.length, " garage regions:", garageR.length);
const a = footageTouching("plinth", adu);
const g = footageTouching("base", garageR);
console.log(`plinth walls bounding the ADU:   ${a.n} walls, ${a.ft.toFixed(0)} ft of 460 total`);
console.log(`base walls bounding the garage:  ${g.n} walls, ${g.ft.toFixed(0)} ft of 276 total`);
