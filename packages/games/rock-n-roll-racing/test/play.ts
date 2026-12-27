// The cartridge on this computer and scripted presses: through the title into a new game, the first car and the first race.
import { readFileSync } from "node:fs";
import { buttonMask, type Genesis } from "../../../machine/src/genesis.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { mapButtons } from "../buttons.ts";
import { game } from "../module.ts";

const found = findGames().find((g) => g.known.game.id === game.id && g.identity.version?.startsWith("US"));
const path = found?.copies?.[0]?.path;
export const rom = path ? cartridgeImage(new Uint8Array(readFileSync(path))) : undefined;

/** Frames without a press before each Start: the last one of the first six is in the car shop. */
export const TO_CAR_SHOP = [1050, 200, 150, 200, 200];

export function press(machines: Genesis[], buttons: string, frames: number, before = (): void => {}, after = (): void => {}): void {
  for (let i = 0; i < frames; i++) {
    before();
    for (const m of machines) {
      m.setButtons(0, mapButtons(m, buttonMask(buttons)));
      m.runFrame();
    }
    after();
  }
}
