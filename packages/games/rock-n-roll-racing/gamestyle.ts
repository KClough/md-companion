// The game's look for the second screen: the white capitals of its garage and shops, read from the player's own console.
// Character c is tile $774 + c in the last palette line; the pages stand on that line's black, with its red and gold.
import { contrast, type GameStyleFacts } from "../shared/gamestyle.ts";

const FONT = 0x774;
const LINE = 3;
const SPACE = FONT + 0x20;

export const RACER_STYLE: GameStyleFacts = {
  fontTile: FONT,
  lastCode: 0x5a,
  charOf: (code) => (code <= 0x20 || code > 0x5a || code === 0x25 ? "" : code === 0x27 ? "’" : String.fromCharCode(code)),
  textColour: 5,
  backColour: 10,
  shadowColours: [0],
  frameTiles: Array.from({ length: 9 }, () => SPACE),
  frameLine: LINE,
  stillLines: [LINE],
  accents: { wine: [LINE, 4], red: [LINE, 1], gold: [LINE, 13], green: [LINE, 15] },
  // In a race other tiles and colours stand there.
  accept: (look) => look.back === "#000000" && contrast(look.text, look.back) >= 15,
};
