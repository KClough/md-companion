import type { GameModule } from "../../machine/src/game.ts";
import { jamesPond2 } from "../catalogue/games.ts";
import { mapButtons } from "./buttons.ts";
import { sameCode } from "./level.ts";
import { watch } from "./panels.ts";
import { wideView } from "./wideview.ts";

export const game: GameModule = {
  ...jamesPond2,
  mapButtons,
  // The game reads three buttons only: X is a second place to stretch, on the lower right shoulder. The page button
  // there keeps its place on the lower left one.
  defaultButtons: { pad: { X: ["7"], panelNext: [""] }, keys: { X: ["KeyF"] } },
  buttonNames: { A: "Stretch", B: "Jump", C: "Stretch", X: "Stretch" },
  buttonsHelp: "Push the <b>right stick</b> down or to a side while you stand still to look round.",
  watch,
  // A copy with its code elsewhere, or changed there, keeps the console's picture.
  wideView: (machine) =>
    sameCode(machine.rom)
      ? wideView(machine)
      : { viewWidth: 320, viewHeight: 224, panelsAtEdges: false, forceConsole: false, scene: "other layout", beforeFrame: () => false },
};
