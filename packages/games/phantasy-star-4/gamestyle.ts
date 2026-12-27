// Phantasy Star IV's window look for "Second screen theme: Game" (packages/games/shared/gamestyle.ts).
// The window font stays in video memory at tile $680 plus the game's own character code, each letter in
// colour 15 on colour 14 of the window's palette line. The codes are the window charset `letter()` in
// panels.ts decodes, with the digits taken from the font's second set (codes 37 to 46), whose strokes
// are as thick as the letters'.
//
// The Japanese copies' font has kana under those codes and no Latin letters at all, so the panels'
// own words cannot be drawn in it: their look has the window's colours and frame and no letters, and
// the panels use the ordinary font.

import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { base64ToBytes, bytesToBase64 } from "../shared/artmap.ts";
import { gameStyleWatch } from "../shared/gamestyle.ts";
import type { GameStyleFacts, GameStyleView } from "../shared/gamestyle.ts";
import { isJapanese } from "./japanese.ts";
import { letter } from "./panels.ts";

/** Marks drawn in the window font that `letter()` leaves out. */
const MARKS: Record<number, string> = { 50: "!", 51: "?", 52: ":", 85: "," };

export const PS4_STYLE: GameStyleFacts = {
  fontTile: 0x680,
  lastCode: 85,
  charOf(code) {
    if (code >= 37 && code <= 46) return String(code - 37);
    if (code >= 27 && code <= 36) return "";
    return MARKS[code] ?? letter(code).trim();
  },
  textColour: 15,
  backColour: 14,
};

/** A look's `glyphs` holding no letter: one byte is less than a letter's eight. */
export const NO_LETTERS = bytesToBase64(new Uint8Array(1));

/** Sends the look of the copy that is running. */
export function styleWatch(machine: Genesis, sink: WatchFeed): GameWatch {
  if (!isJapanese(machine.rom)) return gameStyleWatch(PS4_STYLE)(machine, sink);
  return gameStyleWatch(PS4_STYLE)(machine, {
    push: (kind, fields, data) => sink.push(kind, fields.glyphs ? { ...fields, glyphs: NO_LETTERS } : fields, data),
    get holding() {
      return sink.holding;
    },
  });
}

/**
 * False for a look whose letters are a Japanese copy's kana, as earlier versions kept on the device:
 * its full stop (code $53) has pixels in the top three rows.
 */
export function lettersAreLatin(look: GameStyleView): boolean {
  const at = (0x53 - 1) * 8;
  const top = base64ToBytes(look.glyphs)?.subarray(at, at + 3) ?? [];
  return top.every((row) => row === 0);
}
