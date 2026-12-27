// The cartridge, if there is one here, and scripted presses from power-on into the first level.
import { readFileSync } from "node:fs";
import { versionRegister } from "../../../machine/src/game.ts";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { lemmingsGame } from "../../catalogue/games.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { inLevel } from "../level.ts";
import type { LemmingsTouch } from "../touch.ts";

/** The best copy in the folders, or the file named in LEMMINGS_ROM. */
export function cartridge(): Uint8Array | undefined {
  if (process.env.LEMMINGS_ROM) return cartridgeImage(new Uint8Array(readFileSync(process.env.LEMMINGS_ROM)));
  const file = findGames().find((g) => g.known.game.id === lemmingsGame.id && g.identity.support === "supported");
  return file && cartridgeImage(new Uint8Array(readFileSync(file.path)));
}
export function hold(m: Genesis, buttons: string, frames: number): void {
  for (let i = 0; i < frames; i++) {
    m.setButtons(0, buttons ? buttonMask(buttons.split("+")) : 0);
    m.runFrame();
  }
}
/** Power-on to the first level with its lemmings walking. */
export function firstLevel(rom: Uint8Array): Genesis {
  const m = new Genesis(rom, { render: true, sixButton: true, version: versionRegister(lemmingsGame.region?.(rom)) });
  hold(m, "", 600);
  for (let i = 0; i < 4; i++) {
    hold(m, "Start", 5);
    hold(m, "", 200);
  }
  hold(m, "", 750);
  if (!inLevel(m.ram)) throw new Error("the first level did not begin");
  return m;
}
/** Runs frames with what the taps ask for, until the hand is done; the frames it took. */
export function settle(m: Genesis, touch: LemmingsTouch, most = 500): number {
  let n = 0;
  do {
    m.setButtons(0, touch.pad(m, { buttons: 0, any: false }));
    m.runFrame();
  } while (++n < most && touch.hand.busy);
  return n;
}
