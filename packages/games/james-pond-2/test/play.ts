// The cartridge on this computer and scripted presses. Nothing is written into the game.
import { readFileSync } from "node:fs";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { game } from "../module.ts";

const found = findGames().find((g) => g.known.game.id === game.id && g.identity.support === "supported");
const path = found?.copies?.[0]?.path;
export const rom = path ? cartridgeImage(new Uint8Array(readFileSync(path))) : undefined;

/** Through the titles to the outside of the factory, right to the first door, and on into the first level with a jump now and then. */
export function play(f: number): string {
  if (f < 1050) return f % 150 < 6 ? "Start" : "";
  if (f < 1260) return "";
  if (f < 1266) return "Start";
  if (f < 1290) return "";
  return "Right" + (f > 1900 && f % 90 < 24 ? "+B" : "");
}
