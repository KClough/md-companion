import type { GameModule } from "../../machine/src/game.ts";
import { legendOfGalahad } from "../catalogue/games.ts";
import { mapButtons } from "./buttons.ts";
import { watch } from "./panels.ts";
import { wideView } from "./wideview.ts";

export const game: GameModule = {
  ...legendOfGalahad,
  // The game reads three buttons only. X is the sword as well (buttons.ts).
  sixButton: true,
  mapButtons,
  // The lower right shoulder; the lower left one still turns the second screen's pages.
  defaultButtons: { pad: { X: ["7"], panelNext: [""] } },
  // A, B and C with the layout the game starts with.
  buttonNames: { A: "Sword", B: "Jump", C: "Not used", X: "Sword, to hold" },
  touchNames: { A: "Sword", B: "Jump", C: "C", X: "Hold" },
  watch,
  wideView,
};
