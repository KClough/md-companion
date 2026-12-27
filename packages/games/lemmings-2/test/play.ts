// The cartridge, if there is one here, and scripted taps from power-on into the first beach level.
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { lemmings2Game } from "../../catalogue/games.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { inLevel } from "../level.ts";
import { Lemmings2Touch } from "../touch.ts";

export function cartridge(): Uint8Array | undefined {
  const file = findGames().find((g) => g.known.game.id === lemmings2Game.id && g.identity.support === "supported");
  return file && cartridgeImage(new Uint8Array(readFileSync(file.path)));
}
export function hold(m: Genesis, buttons: string, frames: number): void {
  for (let i = 0; i < frames; i++) {
    m.setButtons(0, buttons ? buttonMask(buttons.split("+")) : 0);
    m.runFrame();
  }
}
/** Runs frames with what the taps ask for, until the hand is done; the frames it took. */
export function settle(m: Genesis, touch: Lemmings2Touch, most = 500): number {
  let n = 0;
  do {
    m.setButtons(0, touch.pad(m, { buttons: 0, any: false }));
    m.runFrame();
  } while (++n < most && touch.hand.busy);
  return n;
}
/** Power-on to the first beach level with its lemmings walking, the two menus by a tap each. The game waits for its sound chip. */
export function firstLevel(rom: Uint8Array): Genesis {
  const m = new Genesis(rom, { render: true, sound: true, sixButton: true });
  const touch = new Lemmings2Touch();
  hold(m, "", 1200);
  hold(m, "Start", 5);
  hold(m, "", 400);
  touch.tap(m, 195, 142, null);
  settle(m, touch);
  hold(m, "", 400);
  touch.tap(m, 230, 130, null);
  settle(m, touch);
  hold(m, "", 1000);
  if (!inLevel(m.ram)) throw new Error("the first level did not begin");
  return m;
}
