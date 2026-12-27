// Aerobiz's look for "Second screen theme: Game": the facts the shared reader (../shared/gamestyle.ts)
// needs, measured from the cells of the game's message window. Pure.
//
// The small font is ASCII from tile $478 (code c is tile $478 + c, the code screen.ts reads), one
// colour: 1 of palette line 0 ($EEE, white), see-through behind. The message window is a white line
// on plane A in line 0, $404 $40A $406 / $408 $409 / $405 $40B $407, over the screen's blue (colour 0,
// $C64). Green and red cannot be read on that blue, so the panels stand on the same line's darkest
// blue (colour 8, $200).

import type { GameStyleFacts } from "../shared/gamestyle.ts";

/** Codes whose tiles are pictures or empty: a yen sign, blocks, the registered mark and parts of figures. */
const PICTURES = new Set(["@", "\\", "^", "_", "`"]);

export const AEROBIZ_STYLE: GameStyleFacts = {
  fontTile: 0x478,
  lastCode: 0x7a,
  charOf: (code) => (code > 0x20 && code <= 0x7a && !PICTURES.has(String.fromCharCode(code)) ? String.fromCharCode(code) : ""),
  textColour: 1,
  backColour: 0,
  frameTiles: [0x404, 0x40a, 0x406, 0x408, 0x000, 0x409, 0x405, 0x40b, 0x407],
  accents: { night: [0, 8] },
  stillLines: [0],
};
