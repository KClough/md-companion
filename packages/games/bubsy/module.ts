import type { GameModule } from "../../machine/src/game.ts";
import { bubsy } from "../catalogue/games.ts";
import { mapButtons } from "./buttons.ts";
import { sameCode } from "./map.ts";
import { watch } from "./panels.ts";
import { wideView } from "./wideview.ts";

export const game: GameModule = {
  ...bubsy,
  mapButtons,
  watch,
  // The lower right shoulder glides, so that the thumb can stay on the jump. The page button there stays on the lower left one.
  defaultButtons: { pad: { X: ["7"], panelNext: [""] } },
  // The stick is held, not tapped (buttons.ts): this line is for the lists of controls. Up and down go with it.
  rightStick: { left: "Y", right: "Z" },
  // With the buttons the game starts with; its own options change jump and glide.
  buttonNames: { A: "Glide", B: "Jump", C: "Hold with left or right: look there", X: "Glide", Y: "Look left", Z: "Look right" },
  touchNames: { A: "Glide", B: "Jump", C: "Look" },
  // A copy with its code elsewhere, or changed there, keeps the console's picture.
  wideView: (machine) =>
    sameCode(machine.rom)
      ? wideView(machine)
      : { viewWidth: 320, viewHeight: 224, panelsAtEdges: true, forceConsole: false, scene: "other layout", beforeFrame: () => false },
};
