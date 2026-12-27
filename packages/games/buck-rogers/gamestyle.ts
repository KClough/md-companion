// Buck Rogers: Countdown to Doomsday's look for the second screen ("Second screen theme: Game"): the
// capitals of its message boxes in their blue frame, read from the running console. Nothing of the
// game is stored here.
//
// The font is in video memory at ASCII less $1A: the space is tile 6, '!' tile 7, '0' tile $16,
// 'A' tile $27 and 'Z' tile $40, capitals only. In play each letter is colour 1 on colour 2 (black);
// before play the same tiles stand on colour 0, so no look is read at the title. The game writes
// every box with these tiles and changes the palette line for meaning: line 0 is its ordinary
// yellow, line 1 red, line 2 the green of a name, line 3 the white of a heading. The boxes stand on
// the window plane, framed by tiles that never leave video memory: corners $46, $48, $4C and $4E,
// the band $50 above and below, the bar $4F at the sides, in the blues of line 0. Lines 0 and 1
// hold still all through play, and so does colour 1 of line 2; line 3 is the picture's, and its
// colours change many times a minute, so nothing is read from it.

import type { Genesis } from "../../machine/src/genesis.ts";
import type { WatchFeed } from "../../machine/src/game.ts";
import { gameStyleWatch } from "../shared/gamestyle.ts";
import type { GameStyleFacts } from "../shared/gamestyle.ts";

/** Tile of code 0; code c is tile FONT_TILE + c and ASCII c. */
export const FONT_TILE = -0x1a;
const LAST_CODE = 0x5a;
export const SPACE = FONT_TILE + 0x20;
/** The palette line of ordinary text and of the frame, and the colour numbers of a letter and its back. */
export const LINE = 0;
export const LETTER = 1;
export const BACK = 2;

export const BUCK_STYLE: GameStyleFacts = {
  fontTile: FONT_TILE,
  lastCode: LAST_CODE,
  charOf: (code) => (code > 0x20 && code <= LAST_CODE ? String.fromCharCode(code) : ""),
  textColour: LETTER,
  backColour: BACK,
  frameTiles: [0x46, 0x50, 0x48, 0x4f, SPACE, 0x4f, 0x4c, 0x50, 0x4e],
  frameLine: LINE,
  // The letter colour of lines 1 and 2, as the game uses them; white from the text's own line, since
  // the heading's line 3 is the picture's and its colours never hold still; and the frame's light blue.
  accents: { warning: [1, LETTER], name: [2, LETTER], heading: [LINE, 15], frame: [LINE, 9] },
  // The picture's lines 2 and 3 change from scene to scene; only the text's own line must hold still.
  stillLines: [LINE],
};

/** The shared watcher on the console's own letters and colours. */
export function buckStyleWatch(machine: Genesis, feed: WatchFeed) {
  return gameStyleWatch(BUCK_STYLE)(machine, feed);
}
