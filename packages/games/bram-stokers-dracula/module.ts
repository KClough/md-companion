import type { GameModule } from "../../machine/src/game.ts";
import { bramStokersDracula } from "../catalogue/games.ts";
import { watch } from "./panels.ts";
import { sameCode } from "./stage.ts";
import { wideView } from "./wideview.ts";

export const game: GameModule = {
  ...bramStokersDracula,
  // With the layout the game starts with.
  buttonNames: { A: "Sword", B: "Jump", C: "Missile" },
  watch,
  // A copy with its code elsewhere, or changed there, keeps the console's picture.
  wideView: (machine) =>
    sameCode(machine.rom)
      ? wideView(machine)
      : { viewWidth: 320, viewHeight: 224, panelsAtEdges: false, forceConsole: false, scene: "other layout", beforeFrame: () => false },
};
