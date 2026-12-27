import type { GameModule } from "../../machine/src/game.ts";
import { chuckRock } from "../catalogue/games.ts";
import { watch } from "./panels.ts";
import { sameCode } from "./sprites.ts";
import { wideView } from "./wideview.ts";

export const game: GameModule = {
  ...chuckRock,
  // The game reads two of the three buttons.
  buttonNames: { B: "Belly-butt, throw; with Down, lift", C: "Jump" },
  touchNames: { B: "Butt", C: "Jump" },
  watch,
  // A copy with its code elsewhere, or changed, keeps the console's picture.
  wideView(machine) {
    if (sameCode(machine.rom)) return wideView(machine);
    return { viewWidth: 320, viewHeight: 224, panelsAtEdges: true, forceConsole: false, scene: "other layout", beforeFrame: () => false };
  },
};
