// The cartridge on this computer and scripted presses. Nothing is written into the game.
import { readFileSync } from "node:fs";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { game } from "../module.ts";

const found = findGames().find((g) => g.known.game.id === game.id && g.identity.support === "supported");
const path = found?.copies?.[0]?.path;
export const rom = path ? cartridgeImage(new Uint8Array(readFileSync(path))) : undefined;

/** The first frame with the first level lit. */
export const IN_LEVEL = 2300;
/** Through the titles and the story into the first level, and to the right in it with a jump now and then. */
export function play(f: number): string {
  if ([1400, 1506, 2112].some((at) => f >= at && f < at + 6)) return "Start";
  if (f < IN_LEVEL + 60) return "";
  return "Right" + (f % 90 < 24 ? "+B" : "");
}
