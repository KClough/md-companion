import type { GameModule } from "../../machine/src/game.ts";
import { chuckRock2 } from "../catalogue/games.ts";
import { watch } from "./panels.ts";
import { sameCode } from "./sprites.ts";
import { wideView } from "./wideview.ts";

export const game: GameModule = {
  ...chuckRock2,
  // With the layout the game starts with; its own options change it.
  buttonNames: { A: "Stand on the club", B: "Swing the club", C: "Jump" },
  watch,
  // A copy with its code elsewhere, or changed, keeps the console's picture.
  wideView(machine) {
    if (sameCode(machine.rom)) return wideView(machine);
    return { viewWidth: 320, viewHeight: 224, panelsAtEdges: true, forceConsole: false, scene: "other layout", beforeFrame: () => false };
  },
};
