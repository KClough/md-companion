import { readFileSync } from "node:fs";
import { versionRegister } from "../../../machine/src/game.ts";
import { buttonMask, Genesis } from "../../../machine/src/genesis.ts";
import { drawWide } from "../../../wideview/render.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { game } from "../module.ts";

// The copy the app itself would start: the Japanese one where both are there.
const found = findGames().find((g) => g.known.game.id === game.id && g.identity.support === "supported");
export const rom = found && cartridgeImage(new Uint8Array(readFileSync(found.path)));

export function power(wide = false): Genesis {
  if (!rom) throw new Error("Cartridge required");
  return new Genesis(rom, { version: versionRegister(game.region!(rom)), sixButton: game.sixButton, render: wide ? drawWide : true });
}

/** Buttons held for some frames, through the game's own mapping or straight to the pad. */
export function press(m: Genesis, frames: number, buttons = "", mapped = true): void {
  const mask = buttons ? buttonMask(buttons) : 0;
  for (let i = 0; i < frames; i++) {
    m.setButtons(0, mapped ? game.mapButtons!(m, mask) : mask);
    m.runFrame();
  }
}

/** From power-on past the title and four Buster Forces to the first enemy of stage 1. */
export const OPENING: readonly (readonly [number, string])[] = [
  [600, ""],
  [5, "Start"],
  [200, ""],
  [5, "Start"],
  [200, ""],
  ...Array.from({ length: 6 }, () => [[5, "Start"] as const, [120, ""] as const]).flat(),
  [5, "Start"],
  [240, ""],
];
