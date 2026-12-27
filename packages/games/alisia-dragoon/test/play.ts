import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { drawWide } from "../../../wideview/render.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { game } from "../module.ts";

const found = findGames().find((g) => g.known.game.id === game.id && g.identity.support === "supported");
/** Every checked copy here, by its version. */
export const copies = (found?.copies ?? []).filter((c) => c.identity.support === "supported");
export const rom = found && cartridgeImage(new Uint8Array(readFileSync(found.path)));

export function power(wide = false): Genesis {
  if (!rom) throw new Error("Cartridge required");
  return new Genesis(rom, { version: 0xa0, sixButton: game.sixButton, sound: true, render: wide ? drawWide : true });
}

/**
 * Buttons by frame from power-on: START for the menu, START for the game, START past the story, then over the bridge
 * into the forest of the first stage, jumping and with the lightning, a pause, and back.
 */
export function buttons(frame: number): number {
  const at = (from: number): boolean => frame >= from && frame < from + 6;
  if (at(700) || at(1000) || at(1400) || at(2900) || at(2990)) return buttonMask("Start");
  if (frame < 2230 || (frame > 2890 && frame < 3000)) return 0;
  if (frame > 3000) return buttonMask("Left");
  return buttonMask("Right") | (frame % 90 < 25 ? buttonMask("C") : 0) | (frame % 300 > 200 ? buttonMask("B") : 0);
}
export const END = 3100;
