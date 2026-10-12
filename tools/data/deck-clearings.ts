/**
 * Deck that was read where the drawing has none.
 *
 * Deck is whatever the floor edges and walls of a sheet enclose, placed at that
 * sheet's floor. Around the east site stairs the enclosures are the stairs' own
 * concrete walls, so each sheet read the space between them as a floor at its
 * own height: a deck at L2 hanging 4 to 11 ft above S2 and the side yard beside
 * it, a deck at L1 through S2's first step, and slivers at L2 along S5 and over its walls. Neither
 * plan draws a floor edge (A-FLOR) anywhere inside these outlines except the
 * stairs' own top risers.
 *
 * Each entry clears the deck read inside its outline on its level. Plan feet;
 * the comments give the stairwell frame (s east along the main stair, t north
 * across it, inches) that the outlines were measured in.
 */
export interface DeckClearing {
  level: string;
  outline: [number, number][];
  because: string;
}

export const DECK_CLEARINGS: DeckClearing[] = [
  // s 31 (the house's east face) to 126 (S2's east wall), t 116 (S2's head) to 280 (its foot).
  {
    level: "L2",
    outline: [
      [-525.238, 288.937],
      [-517.813, 286.19],
      [-513.072, 299.008],
      [-520.497, 301.755],
    ],
    because: "S2 and the side yard west of it are open to the sky; A102 draws no floor edge there.",
  },
  // Between S2's walls (s 77.6 to 117.6), from its head (t 116) to its first riser (t 270).
  {
    level: "L1",
    outline: [
      [-521.596, 287.59],
      [-518.47, 286.433],
      [-514.018, 298.47],
      [-517.144, 299.626],
    ],
    because:
      "S2 fills it; its foot is grade, 6 in below L1, so a deck at L1 buries the first step.",
  },
  // S5 and both its walls (t -27.1 to 29.3, their outer faces), from the stairwell's
  // east wall (s 104) to S5's head riser (s 228.6). The landing is rebuilt at its
  // own height by PAD-D101A.
  {
    level: "L2",
    outline: [
      [-523.67, 275.642],
      [-513.932, 272.04],
      [-512.301, 276.448],
      [-522.04, 280.05],
    ],
    because:
      "S5 and the landing it climbs from are 0 to 4.29 ft below L2; the walls beside them now top out below it.",
  },
];
