// The cartridge, if there is one here, and scripted presses from power-on into a phase.
import { readFileSync } from "node:fs";
import { versionRegister } from "../../../machine/src/game.ts";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { cannonFodderGame } from "../../catalogue/games.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { SCREENS, inPlay, screen } from "../phase.ts";
import { CannonFodderTouch } from "../touch.ts";

export function cartridge(): Uint8Array | undefined {
  const file = findGames().find((g) => g.known.game.id === cannonFodderGame.id && g.identity.support === "supported");
  return file && cartridgeImage(new Uint8Array(readFileSync(file.path)));
}
export function hold(m: Genesis, buttons: string, frames: number): void {
  for (let i = 0; i < frames; i++) {
    m.setButtons(0, buttons ? buttonMask(buttons.split("+")) : 0);
    m.runFrame();
  }
}
/** Runs frames with what the taps ask for, until the hand is done; the frames it took. */
export function settle(m: Genesis, touch: CannonFodderTouch, most = 900): number {
  let n = 0;
  do {
    m.setButtons(0, touch.pad(m, { buttons: 0, any: false }));
    m.runFrame();
  } while (++n < most && touch.hand.busy);
  m.setButtons(0, 0);
  return n;
}
/** Power-on to the first phase of a mission, by its code typed on the game's own screen, and by a tap a screen. */
export function phaseOf(rom: Uint8Array, code: string): Genesis {
  const m = new Genesis(rom, { render: true, sound: true, version: versionRegister("europe") });
  const touch = new CannonFodderTouch();
  hold(m, "", 1700);
  for (let i = 0; i < 6 && screen(m.ram) !== SCREENS.hill; i++) {
    hold(m, "Start", 3);
    hold(m, "", 130);
  }
  touch.tap(m, 16, 10, null);
  settle(m, touch);
  hold(m, "", 150);
  if (!touch.typingPrompt(m)) throw new Error("the code screen did not come");
  touch.typeText(m, code);
  settle(m, touch, 1600);
  hold(m, "", 300);
  for (let i = 0; i < 8 && !inPlay(m.ram); i++) {
    touch.tap(m, 160, 120, null);
    settle(m, touch);
    hold(m, "", 200);
  }
  if (!inPlay(m.ram)) throw new Error("the phase did not begin");
  return m;
}
