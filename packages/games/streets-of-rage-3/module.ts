// Streets of Rage 3 / Bare Knuckle III (Sega Genesis, 1994).

import type { GameModule } from "../../machine/src/game.ts";
import { streetsOfRage3 } from "../catalogue/games.ts";
import { SHEET } from "./facts.ts";
import { HOUSE_RULES } from "./houserules.ts";
import { wideView } from "./wideview.ts";

export const game: GameModule = {
  ...streetsOfRage3,
  houseRules: HOUSE_RULES,
  wideView,
  // On a controller the six-button pad's X, Y and Z have places too: nothing that has a button loses it.
  defaultButtons: SHEET.defaults,
  buttonNames: { A: "Special", B: "Attack", C: "Jump", X: "X", Y: "Y attack", Z: "Hit behind you" },
  touchNames: { Y: "Y", Z: "Behind" },
};
