import type { GameModule } from "../../machine/src/game.ts";
import { bubsy2 } from "../catalogue/games.ts";
import { mapButtons } from "./buttons.ts";
import { sameCode } from "./map.ts";
import { watch } from "./panels.ts";
import { wideView } from "./wideview.ts";

export const game: GameModule = {
  ...bubsy2,
  mapButtons,
  watch,
  // The lower right shoulder picks the next item. The page button there stays on the lower left one.
  defaultButtons: { pad: { X: ["7"], panelNext: [""] } },
  // The stick is held, not tapped (buttons.ts): this line is for the lists of controls. Up and down go with it.
  rightStick: { left: "Y", right: "Z" },
  // With the buttons the game starts with; its own options change jump and glide.
  buttonNames: {
    A: "Jump (plane: fire)",
    B: "Glide (plane: drop a pie)",
    C: "Use the item",
    X: "Next item",
    Y: "Fire the ballzooka left",
    Z: "Fire the ballzooka right",
  },
  touchNames: { A: "Jump", B: "Glide", C: "Item" },
  // A copy with its code elsewhere, or changed there, keeps the console's picture.
  wideView: (machine) =>
    sameCode(machine.rom)
      ? wideView(machine)
      : { viewWidth: 320, viewHeight: 224, panelsAtEdges: true, forceConsole: false, scene: "other layout", beforeFrame: () => false },
};
