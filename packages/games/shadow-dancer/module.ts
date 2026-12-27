import type { GameModule } from "../../machine/src/game.ts";
import { shadowDancer } from "../catalogue/games.ts";
import { mapButtons } from "./buttons.ts";
import { watch } from "./panels.ts";
import { sameCode } from "./sprites.ts";
import { wideView } from "./wideview.ts";

export const game: GameModule = {
  ...shadowDancer,
  // The game reads three buttons only. X is for the dog (buttons.ts).
  sixButton: true,
  mapButtons,
  // 3 is the face button that A, B and C leave free.
  defaultButtons: { pad: { X: ["3"] } },
  // A, B and C with the control type the game starts with.
  buttonNames: { A: "Ninja magic", B: "Attack", C: "Jump", X: "Send the dog" },
  touchNames: { A: "Magic", B: "Attack", C: "Jump", X: "Dog" },
  watch,
  // A copy with its code elsewhere, or changed there, keeps the console's picture.
  wideView: (machine) =>
    sameCode(machine.rom)
      ? wideView(machine)
      : { viewWidth: 320, viewHeight: 224, panelsAtEdges: false, forceConsole: false, scene: "other layout", beforeFrame: () => false },
};
