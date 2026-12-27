import type { GameModule } from "../../machine/src/game.ts";
import { rocketKnightAdventures } from "../catalogue/games.ts";
import { mapButtons, releaseOf, SPARE_BUTTONS } from "./facts.ts";
import { watch } from "./panels.ts";
import { wideView } from "./wideview.ts";

export const game: GameModule = {
  ...rocketKnightAdventures,
  wideView(machine) {
    const release = releaseOf(machine.rom);
    if (release) return wideView(machine, release);
    return { viewWidth: 320, viewHeight: 224, panelsAtEdges: true, forceConsole: false, scene: "other layout", beforeFrame: () => false };
  },
  // The stage's picture and the status bar's own pieces for the second screen.
  watch,
  mapButtons,
  defaultButtons: SPARE_BUTTONS,
  buttonNames: { A: "Sword; hold for the rocket", B: "Jump", C: "Sword; hold for the rocket", X: "Hold for the rocket" },
  touchNames: { A: "Sword", B: "Jump", C: "Sword", X: "Rocket" },
};
