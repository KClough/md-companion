import type { GameModule } from "../../machine/src/game.ts";
import { hook } from "../catalogue/games.ts";
import { mapButtons } from "./buttons.ts";
import { sameCode } from "./level.ts";
import { watch } from "./panels.ts";
import { wideView } from "./wideview.ts";

export const game: GameModule = {
  ...hook,
  mapButtons,
  // The game reads two buttons and Start. C, under the thumb beside the jump, takes off; X is the run on the lower right
  // shoulder, so that the thumb can stay on the jump. The page button there keeps its place on the lower left one.
  defaultButtons: { pad: { X: ["7"], panelNext: [""] }, keys: { X: ["KeyF"] } },
  buttonNames: { A: "Sword, hold to run", B: "Jump", C: "Take off", X: "Sword, hold to run" },
  touchNames: { A: "Sword", B: "Jump", C: "Fly" },
  buttonsHelp: "With something in the FLY bar <b>C</b> takes off in one press; <b>Jump</b> lets go.",
  watch,
  // A copy with its code elsewhere, or changed there, keeps the console's picture.
  wideView: (machine) =>
    sameCode(machine.rom)
      ? wideView(machine)
      : { viewWidth: 320, viewHeight: 224, panelsAtEdges: false, forceConsole: false, scene: "other layout", beforeFrame: () => false },
};
