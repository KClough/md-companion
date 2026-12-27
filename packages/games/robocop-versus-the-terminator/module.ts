import type { GameModule } from "../../machine/src/game.ts";
import { robocopVersusTheTerminator } from "../catalogue/games.ts";
import { mapButtons } from "./buttons.ts";
import { knownCode } from "./memory.ts";
import { LevelView } from "./wideview.ts";

export const game: GameModule = {
  ...robocopVersusTheTerminator,
  // The game reads three buttons. X jumps too, on the lower right shoulder, so that the thumb can stay on the right
  // stick, which aims and fires (buttons.ts); the page button there moves to the lower left one alone.
  sixButton: true,
  mapButtons,
  defaultButtons: { pad: { X: ["7"], panelNext: [""] } },
  // With the buttons the game starts with.
  buttonNames: { A: "Change guns", B: "Fire (or aim with the right stick)", C: "Jump", X: "Jump" },
  touchNames: { A: "Guns", B: "Fire", C: "Jump", X: "Jump" },
  // A copy with other code keeps the console's picture.
  wideView: (machine) =>
    knownCode(machine.rom)
      ? new LevelView(machine)
      : { viewWidth: 320, viewHeight: 224, panelsAtEdges: false, forceConsole: false, scene: "other layout", beforeFrame: () => false },
};
