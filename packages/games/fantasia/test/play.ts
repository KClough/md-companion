// The cartridge on this computer and scripted presses.
import { readFileSync } from "node:fs";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { game } from "../module.ts";

const found = findGames().find((g) => g.known.game.id === game.id && g.identity.support === "supported");
const path = found?.copies?.[0]?.path;
export const rom = path ? cartridgeImage(new Uint8Array(readFileSync(path))) : undefined;

/** The first frame of the first part in the light. */
export const LIT = 3560;
/** Past the titles, the options and the hall, then right, with a jump and a spell now and then. */
export function play(f: number): string {
  if (f < 2412) return f >= 1200 && f % 606 < 6 ? "Start" : "";
  if (f < 2418) return "Start";
  if (f < LIT) return "";
  return "Right" + (f % 90 < 24 ? "+C" : f % 200 < 10 ? "+A" : "");
}
