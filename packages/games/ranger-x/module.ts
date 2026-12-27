import type { GameModule } from "../../machine/src/game.ts";
import { rangerX } from "../catalogue/games.ts";
import { mapButtons } from "./buttons.ts";
import { places } from "./sprites.ts";
import { StageView } from "./wideview.ts";

export const game: GameModule = {
  ...rangerX,
  // The game reads X, Y and Z itself. Mode, which it does not, is for the bike (buttons.ts).
  sixButton: true,
  mapButtons,
  // A and C lie left and right of B on the controller, as they fire. 3 is the face button left free. The special weapon
  // is on the lower right shoulder too, so that the thumb can stay on the right stick; the page button there moves to
  // the lower left one alone.
  defaultButtons: { pad: { Mode: ["3"], Y: ["7"], panelNext: [""] }, keys: { Mode: ["KeyF"] } },
  // The stick is held, not tapped (buttons.ts): this line is for the lists of controls.
  rightStick: { left: "A", right: "C" },
  // With the control type the game starts with.
  buttonNames: {
    A: "Fire left",
    B: "Special weapon, next weapon",
    C: "Fire right",
    X: "Bike left",
    Y: "Special weapon, weapon before",
    Z: "Bike right",
    Mode: "Bike: call, get in, next weapon",
  },
  touchNames: { A: "Left", B: "Special", C: "Right", X: "Bike L", Y: "Special", Z: "Bike R", Mode: "Bike" },
  // A copy with its code changed there keeps the console's picture.
  wideView: (machine) => {
    const at = places(machine.rom);
    return at
      ? new StageView(machine, at)
      : { viewWidth: 320, viewHeight: 224, panelsAtEdges: false, forceConsole: false, scene: "other layout", beforeFrame: () => false };
  },
};
