// Contra: Hard Corps (Sega Genesis, 1994): cartridge recognition, three Tweaks and the buttons.

import type { GameModule } from "../../machine/src/game.ts";
import { mapButtons } from "./buttons.ts";
import { FACTS, identify } from "./facts.ts";
import { HOUSE_RULES } from "./houserules.ts";

export { FACTS, RAM, identify } from "./facts.ts";

export const game: GameModule = {
  id: "contra-hard-corps",
  title: FACTS.title,
  identify,
  houseRules: HOUSE_RULES,
  mapButtons,
  // On the right shoulders, so that the thumb can stay on the right stick, which shoots (buttons.ts). Fast forward moves
  // to the free face button; the page button on the lower left shoulder stays.
  defaultButtons: { pad: { X: ["7"], Y: ["5"], fast: ["3"], panelNext: [""] }, keys: { X: ["KeyF"], Y: ["KeyV"] } },
  buttonNames: { A: "Next weapon (with fire held: stand or walk)", B: "Fire", C: "Jump", X: "Slide", Y: "Next weapon" },
  touchNames: { A: "Weapon", B: "Fire", C: "Jump", X: "Slide", Y: "Next" },
};
