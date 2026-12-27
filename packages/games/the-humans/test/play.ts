// The cartridge, if there is one here, and a level of it with everyone in place.
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { WideRenderer } from "../../../wideview/render.ts";
import { humansGame } from "../../catalogue/games.ts";
import { u16 } from "../../shared/bytes.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { box, chosen, inLevel, inPlay } from "../level.ts";
import type { Orders } from "../orders.ts";

export function cartridge(): Uint8Array | undefined {
  const file = findGames().find((g) => g.known.game.id === humansGame.id && g.identity.support === "supported");
  return file && cartridgeImage(new Uint8Array(readFileSync(file.path)));
}
export function hold(m: Genesis, buttons: string, frames: number): void {
  for (let i = 0; i < frames; i++) {
    m.setButtons(0, buttons ? buttonMask(buttons.split("+")) : 0);
    m.runFrame();
  }
}
/** Runs frames with what the orders ask for, until they are done; the frames it took. */
export function settle(m: Genesis, orders: Orders, most = 300): number {
  let n = 0;
  while (orders.busy && n++ < most) {
    m.setButtons(0, orders.pad(m.ram, { buttons: 0, any: false }));
    m.runFrame();
  }
  hold(m, "", 2);
  return n;
}
/** Where the game is about to start its first level, with the number of it in D6 and of those after it in D7. */
const FIRST_LEVEL = 0x8e32;
const LEVELS = 80;
/** Power-on to a level, its boxes closed. The level is chosen by hand in the processor: a made-up case, not play. */
export function atLevel(rom: Uint8Array, level: number): Genesis {
  const m = new Genesis(rom, { render: (vdp) => new WideRenderer(vdp), sound: true, sixButton: true });
  hold(m, "", 1100);
  let begun = false;
  for (let i = 0; i < 3000; i++) {
    const closing = box(m.ram) !== null || (begun && !inLevel(m.ram));
    m.setButtons(0, i % 60 < 3 && (!begun || closing) ? buttonMask("Start") : 0);
    m.runFrame((cpu) => {
      if (begun || cpu.pc !== FIRST_LEVEL) return;
      begun = true;
      cpu.r[6] = level;
      cpu.r[7] = LEVELS - level;
    });
    // The level's box comes up a moment after the level.
    if (begun && inPlay(m.ram) && u16(m.ram, 0x4c68) > 0) {
      hold(m, "", 60);
      if (inPlay(m.ram)) return m;
    }
  }
  throw new Error("the level did not begin");
}
/** Puts the chosen human at a place, by hand. */
export function put(m: Genesis, x: number, y: number, at = chosen(m.ram)): void {
  const a = 0x8bc + at * 18;
  for (const [i, n] of [x, y].entries()) {
    m.ram[a + i * 2] = n >> 8;
    m.ram[a + i * 2 + 1] = n;
  }
}
/** The first thing of a kind lying about. */
export function lying(m: Genesis, kind: number): { x: number; y: number } {
  for (let i = 0; i < 20; i++) if (m.ram[0x8a7 + i] === kind) return { x: u16(m.ram, 0x95e + i * 18), y: u16(m.ram, 0x960 + i * 18) };
  throw new Error("no such thing");
}
