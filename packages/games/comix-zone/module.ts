// Comix Zone (Sega Genesis / Mega Drive, 1995).
//
// The US, Europe and Japan releases are recognised by the catalogue line; each one stops at a
// screen of its own on any console but the one it was made for, so the line also names the
// console. The game reads a six-button pad (X, Y and Z use the three item slots) and falls back
// to its own three-button way (one button chooses an item, the attack button uses it).

import type { GameModule } from "../../machine/src/game.ts";
import { comixZone } from "../catalogue/games.ts";
import { HOUSE_RULES } from "./houserules.ts";
import { pageArtWatch } from "./pageart.ts";

export const game: GameModule = {
  ...comixZone,
  // X, Y and Z use the left, middle and right item slot, and no controller has them by itself.
  // A push of the right stick points at the slot. The left slot fills first, so it also gets the
  // face button that A, B and C leave free (3). The stick presses stay free: the game uses no
  // item while the hero walks, and a pressed stick is seldom a still one.
  defaultButtons: { pad: { X: ["3"] } },
  rightStick: { left: "X", up: "Y", right: "Z" },
  buttonNames: { X: "Left item", Y: "Middle item", Z: "Right item" },
  touchNames: { X: "X", Y: "Y", Z: "Z" },
  houseRules: HOUSE_RULES,
  watch: pageArtWatch,
};
