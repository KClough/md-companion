import { readFileSync } from "node:fs";
import { versionRegister } from "../../../machine/src/game.ts";
import { buttonMask, Genesis } from "../../../machine/src/genesis.ts";
import { drawWide } from "../../../wideview/render.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { game } from "../module.ts";

const found = findGames().find((g) => g.known.game.id === game.id && g.identity.support === "supported");
export const rom = found && cartridgeImage(new Uint8Array(readFileSync(found.path)));

export function power(wide = false): Genesis {
  if (!rom) throw new Error("Cartridge required");
  return new Genesis(rom, { version: versionRegister(game.region?.(rom)), sixButton: game.sixButton, render: wide ? drawWide : true });
}

/** Buttons held for some frames, and the right stick, through the game's own mapping. */
export function press(m: Genesis, frames: number, buttons = "", rightX = 0): void {
  const mask = buttons ? buttonMask(buttons) : 0;
  for (let i = 0; i < frames; i++) {
    m.setButtons(0, game.mapButtons!(m, mask, { x: 0, y: 0, rightX, rightY: 0 }));
    m.runFrame();
  }
}

/** From power-on past the title and the briefing to the first moment of the first stage. */
export const OPENING: readonly (readonly [number, string])[] = [
  ...Array.from({ length: 6 }, () => [[110, ""] as const, [5, "Start"] as const]).flat(),
  [140, ""],
];
