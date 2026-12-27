import type { GameModule } from "../../machine/src/game.ts";
import { jurassicPark } from "../catalogue/games.ts";
import { mapButtons } from "./buttons.ts";
import { sameCode } from "./memory.ts";
import { watch } from "./panels.ts";
import { wideView } from "./wideview.ts";

export const game: GameModule = {
  ...jurassicPark,
  // The game reads three buttons only. X and Y are for the weapons (buttons.ts), on the shoulders, so running fast goes
  // to the face button A, B and C leave free, and rewinding to a press of the left stick.
  sixButton: true,
  mapButtons,
  defaultButtons: { pad: { X: ["4"], Y: ["5"], fast: ["3"], rewind: ["10"] } },
  // A, B and C with the control type the game starts with.
  buttonNames: { A: "Next weapon", B: "Fire", C: "Jump", X: "Weapon before", Y: "Next weapon", Start: "Pause" },
  touchNames: { A: "Weapon", B: "Fire", C: "Jump", X: "Weapon -", Y: "Weapon +" },
  watch,
  // A copy whose code is not known keeps the console's picture.
  wideView: (machine) =>
    sameCode(machine.rom)
      ? wideView(machine)
      : { viewWidth: 320, viewHeight: 224, panelsAtEdges: false, forceConsole: false, scene: "other layout", beforeFrame: () => false },
};
