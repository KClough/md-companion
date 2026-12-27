import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { readCartridge } from "../../../machine/src/cartridge.ts";
import { resolveConsole, versionRegister } from "../../../machine/src/game.ts";
import { drawWide } from "../../../wideview/render.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { game } from "../module.ts";

const found = findGames().find((g) => g.known.game.id === game.id && g.identity.support === "supported");
export const rom = found && cartridgeImage(new Uint8Array(readFileSync(found.path)));

export function power(hz: 50 | 60, wide = false) {
  if (!rom) throw new Error("Cartridge required");
  const version = versionRegister(resolveConsole(game.region?.(rom), readCartridge(rom).regions, String(hz)));
  return new Genesis(rom, { version, sound: true, render: wide ? drawWide : true });
}

export function play(i: number): string {
  if ((i >= 200 && i < 205) || (i >= 505 && i < 510) || (i >= 810 && i < 815)) return "Start";
  return i >= 1000 ? "Right+A" : "";
}
export function options(i: number): string {
  return i < 305 ? play(i) : i < 315 ? "Down" : i >= 350 && i < 355 ? "Start" : "";
}
export function advance(m: Genesis, end: number, input = play) {
  while (m.frame < end) {
    m.setButtons(0, buttonMask(input(m.frame)));
    m.runFrame();
  }
}
