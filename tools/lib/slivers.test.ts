/**
 * Floating patches of decking.
 *
 * A visitor spotted "a fragment of a few pixels west of the garage's south-west
 * corner". It was a disconnected group of four deck rectangles totalling 4.4 SF
 * — the largest 1.88 SF — hanging a few inches below the second floor, with
 * nothing under it. A diagonal edge rasterised at 0.25 ft leaves hairline
 * spurs, and subtracting the slab had cut one adrift from the deck it belonged
 * to. L1 carried a second, 12.4 SF, five of whose seven rects were 0.25 ft wide
 * and up to 9.5 ft long.
 *
 * ⚠️ The trap here is over-correction. Several components is NORMAL: this house
 * has a rear deck, an entry landing, an ADU terrace and a balcony, six
 * legitimate components across the two levels, the smallest 34.3 SF. A rule
 * that keeps only the largest would delete most of the decks in the building.
 */
import { describe, it, expect } from "vitest";
import { rectComponents, dropSlivers, type SlabRect } from "./slab.ts";

const rect = (x: number, y: number, w: number, h: number): SlabRect => [x, y, w, h];
/** A solid block, as one rect. */
const block = (x: number, y: number, w: number, h: number): SlabRect[] => [rect(x, y, w, h)];

describe("rectComponents", () => {
  it("joins rectangles that touch", () => {
    const c = rectComponents([rect(0, 0, 5, 5), rect(5, 0, 5, 5)]);
    expect(c).toHaveLength(1);
  });

  it("separates rectangles that do not", () => {
    const c = rectComponents([rect(0, 0, 5, 5), rect(20, 0, 5, 5)]);
    expect(c).toHaveLength(2);
  });

  it("joins a chain through its middle link", () => {
    const c = rectComponents([rect(0, 0, 5, 5), rect(5, 0, 5, 5), rect(10, 0, 5, 5)]);
    expect(c).toHaveLength(1);
  });

  it("handles an empty set", () => {
    expect(rectComponents([])).toEqual([]);
  });
});

describe("dropSlivers", () => {
  it("drops a floating patch of hairlines", () => {
    // The real L2 fragment, verbatim.
    const fragment: SlabRect[] = [
      rect(-578.25, 267.0, 0.5, 1.5),
      rect(-579.75, 267.25, 1.5, 1.25),
      rect(-581.0, 267.5, 1.25, 1.0),
      rect(-581.75, 267.75, 0.75, 0.75),
    ];
    const deck = block(-560, 300, 20, 18);
    const { kept, dropped } = dropSlivers([...deck, ...fragment]);
    expect(dropped).toHaveLength(1);
    expect(dropped[0]).toHaveLength(4);
    expect(kept).toEqual(deck);
  });

  it("drops the L1 fragment, whose rects are 0.25 ft wide", () => {
    const hairlines: SlabRect[] = [
      rect(-575.5, 275.25, 0.25, 9.5),
      rect(-575.25, 277.5, 0.25, 7.25),
      rect(-575.0, 278.5, 0.25, 6.25),
    ];
    const { kept, dropped } = dropSlivers([...block(-560, 300, 20, 18), ...hairlines]);
    expect(dropped).toHaveLength(1);
    expect(kept).toHaveLength(1);
  });

  it("KEEPS the smallest real deck in the building", () => {
    /*
     * 34.3 SF with an 11.38 SF rect in it — the L2 balcony. This is the
     * assertion that stops the rule becoming "keep only the biggest".
     */
    const balcony: SlabRect[] = [rect(0, 0, 3.25, 3.5), rect(3.25, 0, 6.5, 3.5)];
    const { kept, dropped } = dropSlivers([...block(-560, 300, 20, 18), ...balcony]);
    expect(dropped).toEqual([]);
    expect(kept).toHaveLength(3);
  });

  it("keeps a small patch that is nonetheless a real surface", () => {
    // Under the area threshold, but one 9 SF rectangle — something you can
    // stand on. Both conditions have to hold before a patch is dropped.
    const landing: SlabRect[] = [rect(0, 0, 3, 3)];
    expect(dropSlivers([...block(-560, 300, 20, 18), ...landing]).dropped).toEqual([]);
  });

  it("keeps every component when they are all real", () => {
    const three = [
      ...block(0, 0, 20, 20),
      ...block(100, 0, 10, 10),
      ...block(200, 0, 8, 8),
    ];
    const { kept, dropped } = dropSlivers(three);
    expect(dropped).toEqual([]);
    expect(kept).toHaveLength(3);
  });

  it("empties a surface that is nothing but slivers, rather than keeping one", () => {
    /*
     * Stated because it is a real decision and not an obvious one. If every
     * component of a deck is noise then the deck is noise, and keeping the
     * least-bad sliver so the result is non-empty would leave exactly the
     * floating fragment this function exists to remove. The build logs each
     * dropped patch with its area and position, so an emptied deck is loud.
     */
    const only: SlabRect[] = [rect(0, 0, 0.25, 2), rect(0.25, 0.1, 0.25, 2)];
    const { kept, dropped } = dropSlivers(only);
    expect(dropped).toHaveLength(1);
    expect(kept).toEqual([]);
  });
});
