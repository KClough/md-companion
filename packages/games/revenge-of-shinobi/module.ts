import type { GameModule } from "../../machine/src/game.ts";
import { revengeOfShinobi } from "../catalogue/games.ts";
import { watch } from "./panels.ts";
import { sameCode } from "./sprites.ts";
import { wideView } from "./wideview.ts";

export const game: GameModule = {
  ...revengeOfShinobi,
  watch,
  wideView(machine) {
    if (sameCode(machine.rom)) return wideView(machine);
    return { viewWidth: 320, viewHeight: 224, panelsAtEdges: true, forceConsole: false, scene: "other layout", beforeFrame: () => false };
  },
};
