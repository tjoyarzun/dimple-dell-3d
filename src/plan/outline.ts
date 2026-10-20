/**
 * The edge of a union of plan rectangles on the 3 in lattice the slab and deck
 * are rasterized on: every cell side with no cell beyond it. Stroking each
 * rectangle instead would draw the seams between them as well.
 */
export function outline(
  rects: readonly (readonly [number, number, number, number])[],
  cell = 0.25,
): [number, number, number, number][] {
  const on = new Set<string>();
  for (const [x, y, w, h] of rects) {
    const [i0, j0] = [Math.round(x / cell), Math.round(y / cell)];
    for (let i = 0; i < Math.round(w / cell); i++) {
      for (let j = 0; j < Math.round(h / cell); j++) on.add(`${i0 + i},${j0 + j}`);
    }
  }
  const out: [number, number, number, number][] = [];
  for (const key of on) {
    const [i, j] = key.split(",").map(Number) as [number, number];
    const [x, y] = [i * cell, j * cell];
    if (!on.has(`${i - 1},${j}`)) out.push([x, y, x, y + cell]);
    if (!on.has(`${i + 1},${j}`)) out.push([x + cell, y, x + cell, y + cell]);
    if (!on.has(`${i},${j - 1}`)) out.push([x, y, x + cell, y]);
    if (!on.has(`${i},${j + 1}`)) out.push([x, y + cell, x + cell, y + cell]);
  }
  return out;
}
