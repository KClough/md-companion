// The way to the league's gym by buttons, for the tests: power on, one player, league, new game.
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { game } from "../module.ts";

const found = findGames().find((g) => g.known.game.id === game.id);
export const rom = found ? cartridgeImage(new Uint8Array(readFileSync(found.path))) : null;

/** The buttons from power-on: [button or "" for none, frames held, frames after]. */
export const TO_GYM: [string, number, number][] = [
  ["", 0, 860],
  ["Start", 8, 60],
  ["Start", 8, 60],
  ["Down", 8, 20],
  ["A", 8, 90],
  ["A", 8, 90],
  ["A", 8, 90],
  ["A", 8, 120],
  ["Start", 8, 120],
  ["Left", 4, 30],
  ["A", 8, 200],
];

/** From the gym's first key to its BUY key; Aggression for the whole team is what it opens with. */
export const TO_BUY: [string, number, number][] = [
  ["Right", 4, 30],
  ["Down", 4, 30],
];
/** The market, from the manager's page. It opens only when somebody is for sale. */
export const TO_MARKET: [string, number, number][] = [
  ...TO_GYM.slice(0, -2),
  ["Left", 4, 30],
  ["Up", 4, 30],
  ["Left", 4, 30],
  ["A", 4, 200],
];

/** The first match, from the manager's page. */
export const TO_MATCH: [string, number, number][] = [...TO_GYM.slice(0, -2), ["Up", 4, 30], ["A", 4, 0]];

export function inGym(): Genesis {
  return press(new Genesis(rom!, { render: false, sound: true }), TO_GYM);
}
export function press(machine: Genesis, buttons: [string, number, number][], before = () => {}): Genesis {
  for (const [button, hold, after] of buttons) {
    machine.setButtons(0, button ? buttonMask(button) : 0);
    for (let f = 0; f < hold + after; f++) {
      if (f === hold) machine.setButtons(0, 0);
      before();
      machine.runFrame();
    }
  }
  return machine;
}
