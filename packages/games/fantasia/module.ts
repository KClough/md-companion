import type { GameModule } from "../../machine/src/game.ts";
import { fantasia } from "../catalogue/games.ts";
import { mapButtons } from "./buttons.ts";
import { sameCode } from "./level.ts";
import { watch } from "./panels.ts";
import { wideView } from "./wideview.ts";

export const game: GameModule = {
  ...fantasia,
  mapButtons,
  // The game reads three buttons only: X is the jump that comes down on an enemy, on the lower right shoulder. The page
  // button there keeps its place on the lower left one.
  defaultButtons: { pad: { X: ["7"], panelNext: [""] }, keys: { X: ["KeyF"] } },
  buttonNames: { A: "Small spell", B: "Big spell", C: "Jump", X: "Jump on enemy" },
  touchNames: { X: "Stomp" },
  watch,
  // A copy with its code elsewhere, or changed there, keeps the console's picture.
  wideView: (machine) =>
    sameCode(machine.rom)
      ? wideView(machine)
      : { viewWidth: 320, viewHeight: 224, panelsAtEdges: false, forceConsole: false, scene: "other layout", beforeFrame: () => false },
};
