import type { GameModule } from "../../machine/src/game.ts";
import { theTerminator } from "../catalogue/games.ts";
import { mapButtons } from "./buttons.ts";
import { watch } from "./panels.ts";
import { sameCode } from "./stage.ts";
import { wideView } from "./wideview.ts";

export const game: GameModule = {
  ...theTerminator,
  // The game reads three buttons only. X fires as well (buttons.ts).
  sixButton: true,
  mapButtons,
  // The lower right shoulder. There is one page only, so nothing is lost by taking it from the next page.
  defaultButtons: { pad: { X: ["7"], panelNext: [""] } },
  // A, B and C with the layout the game starts with.
  buttonNames: { A: "Grenade", B: "Fire", C: "Jump", X: "Fire" },
  watch,
  // A copy with its code elsewhere, or changed, keeps the console's picture.
  wideView: (machine) =>
    sameCode(machine.rom)
      ? wideView(machine)
      : { viewWidth: 320, viewHeight: 224, panelsAtEdges: false, forceConsole: false, scene: "other layout", beforeFrame: () => false },
};
