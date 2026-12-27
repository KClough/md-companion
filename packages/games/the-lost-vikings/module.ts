import type { GameModule } from "../../machine/src/game.ts";
import { theLostVikings } from "../catalogue/games.ts";
import { watch } from "./panels.ts";
import { wideView } from "./wideview.ts";

export const game: GameModule = {
  ...theLostVikings,
  // Only Europe declares six buttons, but both releases read X and Z in play.
  sixButton: true,
  // Places no other action uses: 3 is the face button that A, B and C leave free, 10 a press of the left stick.
  defaultButtons: { pad: { Y: ["3"], Mode: ["10"] }, keys: { Mode: ["KeyF"] } },
  // A and B in the Vikings' order: Erik, Baleog, Olaf. Each word was seen in play on both releases.
  buttonNames: {
    A: "Charge, bow or shield",
    B: "Jump, sword or shield",
    C: "Use machine or hint",
    Start: "Pause, or give up",
    X: "Previous Viking",
    Y: "Use item",
    Z: "Next Viking",
    Mode: "Open bag",
  },
  // On the screen the letters stay, but for the two whose letter tells nothing.
  touchNames: { A: "A", B: "B", C: "C", X: "X", Z: "Z", Mode: "Bag" },
  watch,
  wideView,
  rightStick: { left: "X", right: "Z" },
};
