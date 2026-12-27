import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { readCartridge } from "../../../machine/src/cartridge.ts";
import { sha1Hex } from "../../../machine/src/hash.ts";
import { resolveConsole, versionRegister } from "../../../machine/src/game.ts";
import { drawWide } from "../../../wideview/render.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { game } from "../module.ts";

const found = findGames().find((g) => g.known.game.id === game.id && g.identity.support === "supported");

export const copies = (found?.copies ?? []).map((c) => {
  const rom = cartridgeImage(new Uint8Array(readFileSync(c.path)));
  return { rom, sha1: sha1Hex(rom) };
});
export const rom = copies[0]?.rom;

export function power(hz: 50 | 60, wide = false, cartridge = rom): Genesis {
  if (!cartridge) throw new Error("Cartridge required");
  const version = versionRegister(resolveConsole(game.region?.(cartridge), readCartridge(cartridge).regions, String(hz)));
  return new Genesis(cartridge, { version, sound: true, render: wide ? drawWide : true });
}

export function press(m: Genesis, buttons: string, frames: number): void {
  m.setButtons(0, buttonMask(buttons));
  for (let i = 0; i < frames; i++) m.runFrame();
}

function tap(m: Genesis, buttons: string, wait: number): void {
  press(m, buttons, 5);
  press(m, "", wait);
}

/** From power-on to the game's own private options, opened with its button code on the Options page. */
function toPrivateOptions(m: Genesis): void {
  press(m, "", 1100);
  for (let i = 0; i < 4; i++) tap(m, "Start", 90);
  tap(m, "Down", 20);
  tap(m, "Start", 150);
  for (const b of ["A", "B", "B", "A", "Down", "A", "B", "B", "A"]) tap(m, b, 12);
  press(m, "", 150);
}

const options = new Map<string, ReturnType<Genesis["snapshot"]>>();

/** Starts day `n` (0 to 15) by buttons only, with the start level the game itself offers. It stops as the day's number is set. */
export function toDay(m: Genesis, n: number, hz: 50 | 60, key = ""): void {
  const held = options.get(hz + key);
  if (held) m.restore(held);
  else {
    toPrivateOptions(m);
    options.set(hz + key, m.snapshot());
  }
  tap(m, "Down", 20);
  tap(m, "Down", 20);
  for (let i = 0; i < n; i++) tap(m, "Right", 20);
  for (let i = 0; i < 40 && m.ram[0xc47e] !== n; i++) {
    m.setButtons(0, buttonMask("Start"));
    for (let f = 0; f < 125 && m.ram[0xc47e] !== n; f++) {
      if (f === 5) m.setButtons(0, 0);
      m.runFrame();
    }
  }
  if (m.ram[0xc47e] !== n) throw new Error("day " + n + " did not start");
}

/** Walks one way and jumps and fires all the time. */
export function walk(f: number, way = "Right"): string {
  return way + (f % 60 < 20 ? "+C" : "") + (f % 8 < 4 ? "+B" : "");
}
