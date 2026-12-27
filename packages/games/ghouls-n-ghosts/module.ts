import type { GameModule } from "../../machine/src/game.ts";
import { ghoulsNGhosts } from "../catalogue/games.ts";
import { mapButtons } from "./buttons.ts";
import { codeOf } from "./code.ts";
import { wideView } from "./wideview.ts";

export const game: GameModule = {
  ...ghoulsNGhosts,
  // The game reads three buttons only. X and Y are for firing up and down (buttons.ts).
  sixButton: true,
  mapButtons,
  // 3 is the face button that A, B and C leave free.
  defaultButtons: { pad: { X: ["3"] } },
  rightStick: { up: "X", down: "Y" },
  buttonNames: { A: "Jump", B: "Fire", C: "Jump", X: "Fire up", Y: "Fire down" },
  touchNames: { X: "Up", Y: "Down" },
  wideView(machine) {
    const code = codeOf(machine.rom);
    if (code) return wideView(machine, code);
    return { viewWidth: 320, viewHeight: 224, panelsAtEdges: true, forceConsole: false, scene: "other layout", beforeFrame: () => false };
  },
};
