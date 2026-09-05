/**
 * Two properties the render actually depends on:
 *
 *   1. Doorways carry no glass. Three door families in the schedule are named
 *      "...Full Glass..." after Revit's stock library; trusting those names put
 *      tinted panels across doorways that are open in the real house.
 *   2. Glazing is grouped by level, so the level toggles can hide it. When it
 *      was merged whole-house, hiding a level left its windows in mid-air.
 */
import { describe, it, expect } from "vitest";
import { buildGlazing } from "./buildGlazing";
import { loadModel } from "../model/loadModel";
import type { HouseModel } from "../model/schema";

const house = loadModel();

describe("buildGlazing", () => {
  it("glazes windows only — never a doorway", () => {
    // The trap this guards: door types whose names contain GLASS/LITE/GLAZ.
    const glassyDoors = Object.entries(house.openings).filter(
      ([, s]) => s.kind === "door" && /GLASS|LITE|GLAZ/i.test(s.type),
    );
    expect(glassyDoors.length).toBeGreaterThan(0); // the trap is present in the data

    const paneCount = (m: HouseModel): number => {
      const built = buildGlazing(m);
      return Object.values(built.glass).reduce(
        (n, g) => n + (g.getAttribute("position")?.count ?? 0),
        0,
      );
    };

    // Removing every window must remove every pane. If doors were glazed too,
    // panes would survive.
    const windowless = {
      ...house,
      walls: house.walls.map((w) => ({
        ...w,
        openings: w.openings.filter((o) => house.openings[o.ref]?.kind !== "window"),
      })),
    };

    expect(paneCount(house)).toBeGreaterThan(0);
    expect(paneCount(windowless)).toBe(0);
  });

  it("keys glass and frames by level so they can be hidden", () => {
    const built = buildGlazing(house);
    const ids = new Set(house.levels.map((l) => l.id));

    expect(Object.keys(built.glass).length).toBeGreaterThan(1);
    for (const id of Object.keys(built.glass)) expect(ids.has(id)).toBe(true);
    for (const id of Object.keys(built.frames)) expect(ids.has(id)).toBe(true);
  });

  it("puts a frame on doorways even though they get no glass", () => {
    const doorOnly = {
      ...house,
      walls: house.walls.map((w) => ({
        ...w,
        openings: w.openings.filter((o) => house.openings[o.ref]?.kind === "door"),
      })),
    };
    const built = buildGlazing(doorOnly);
    expect(Object.keys(built.frames).length).toBeGreaterThan(0);
    expect(Object.keys(built.glass).length).toBe(0);
  });
});
