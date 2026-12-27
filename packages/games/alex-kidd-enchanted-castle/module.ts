import type { GameModule } from "../../machine/src/game.ts";
import { alexKidd } from "../catalogue/games.ts";
import { sameCode } from "./code.ts";
import { watch } from "./panels.ts";
import { wideView } from "./wideview.ts";

export const game: GameModule = {
  ...alexKidd,
  // The console's A and C both jump. Jump goes on the lower face button and punch beside it, where a handheld's thumb rests.
  defaultButtons: { pad: { A: ["0"], B: ["2"] } },
  // As the cartridge starts; its own options can change them over.
  buttonNames: { A: "Jump", B: "Punch", C: "Jump" },
  watch,
  wideView(machine) {
    if (sameCode(machine.rom)) return wideView(machine);
    return { viewWidth: 320, viewHeight: 224, panelsAtEdges: true, forceConsole: false, scene: "other layout", beforeFrame: () => false };
  },
};
