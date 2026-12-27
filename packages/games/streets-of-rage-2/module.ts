// Streets of Rage 2 (Sega Genesis, 1992).

import type { GameModule } from "../../machine/src/game.ts";
import { streetsOfRage2 } from "../catalogue/games.ts";
import { mapButtons } from "./buttons.ts";
import { HOUSE_RULES } from "./houserules.ts";
import { wideView } from "./wideview.ts";

export const game: GameModule = {
  ...streetsOfRage2,
  houseRules: HOUSE_RULES,
  wideView,
  // The game reads three buttons. X goes to the face button and the key that were free, so nothing the player has moves.
  sixButton: true,
  mapButtons,
  defaultButtons: { pad: { X: ["3"] }, keys: { X: ["KeyF"] } },
  buttonNames: { A: "Special", B: "Attack", C: "Jump", X: "Hit behind you", Y: "Forward special" },
  touchNames: { X: "Behind", Y: "Fwd special" },
};
