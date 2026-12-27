// Rings of Power's look for the second screen ("Second screen theme: Game"): the lettering of its side
// menu, read from the running console, in light letters on the dark brown of the menu's own palette
// line. The menu itself writes black on a dusty rose stone, 5.7 to 1: too little for figures read at a
// glance on a small screen, so the rose is kept for lines and outlines. Nothing of the game is
// stored here.
//
// The font stays in video memory from the start of play: code c is ASCII c at tile $114 + c, so
// the space is tile $134 (all see-through) and 'A' is tile $155. Each letter is colour 1 on
// see-through 0; the lower case is drawn as small capitals. Codes $7C and up are pictures, not
// letters. The tiles are not kept uncompressed in the ROM, so they are read from the console.
//
// The menu's text is drawn on the window plane in palette line 1 (its headings in line 2, the
// same black), over plane B's stone, whose plain tile is colour 12 of line 1 ($66C, a dusty rose).
// The menu has no box round it: the frame is nine see-through spaces, so the panels' box is the
// stone colour. The panels take the white of the menu's marked row for letters and that row, the
// yellow for headings and power bars and the red of the menu's upper bar for health. All are from
// lines 1 and 2, which hold still; line 0 darkens at night.

import type { Genesis } from "../../machine/src/genesis.ts";
import type { WatchFeed } from "../../machine/src/game.ts";
import { contrast, gameStyleWatch } from "../shared/gamestyle.ts";
import type { GameStyleFacts, GameStyleView } from "../shared/gamestyle.ts";

/** Tile of code 0; code c is tile FONT_TILE + c and ASCII c. */
export const FONT_TILE = 0x114;
const LAST_CODE = 0x7a;
const SPACE = FONT_TILE + 0x20;
/** The palette line of the menu's lettering, and the colour of the stone behind it. */
export const LINE = 1;
export const STONE = 12;

export const ROP_STYLE: GameStyleFacts = {
  fontTile: FONT_TILE,
  lastCode: LAST_CODE,
  charOf: (code) => (code > 0x20 && code <= LAST_CODE ? String.fromCharCode(code) : ""),
  textColour: 1,
  backColour: STONE,
  // The letters stand on see-through 0, over the stone.
  shadowColours: [0],
  frameTiles: Array.from({ length: 9 }, () => SPACE),
  frameLine: LINE,
  accents: { bark: [LINE, 4], stone: [LINE, STONE], yellow: [LINE, 15], red: [2, 3] },
  accept: ropLookFits,
};

/** The panels' back, from the look. */
const bark = (look: GameStyleView) => /(?:^|,)bark=(#[0-9a-f]{6})/.exec(look.accents ?? "")?.[1];

/** A look worth keeping: the letters at full light on the brown, not a fade's, nor one kept from when the letters were black. */
export function ropLookFits(look: GameStyleView): boolean {
  const back = bark(look);
  return back !== undefined && look.back !== "#000000" && contrast(look.text, back) >= 9;
}

/** The console's video memory with the letters' black turned to the white of the menu's marked row (line 2, colour 15). */
export function lit(vdp: { vram: Uint8Array; cram: Uint16Array; reg: Uint8Array }) {
  const cram = vdp.cram.slice();
  cram[LINE * 16 + 1] = cram[2 * 16 + 15];
  return { vram: vdp.vram, cram, reg: vdp.reg };
}

export function ropStyleWatch(machine: Genesis, feed: WatchFeed) {
  return gameStyleWatch(ROP_STYLE, (m) => lit(m.vdp))(machine, feed);
}
