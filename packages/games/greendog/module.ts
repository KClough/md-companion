import type { GameModule } from "../../machine/src/game.ts";
import { greendog } from "../catalogue/games.ts";
import { sameCode } from "./sprites.ts";
import { wideView } from "./wideview.ts";

export const game: GameModule = {
  ...greendog,
  wideView(machine) {
    if (sameCode(machine.rom)) return wideView(machine);
    return { viewWidth: 320, viewHeight: 224, panelsAtEdges: true, forceConsole: false, scene: "other layout", beforeFrame: () => false };
  },
};
