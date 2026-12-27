import type { GameModule } from "../../machine/src/game.ts";
import { microMachines } from "../catalogue/games.ts";
import { watch } from "./artmap.ts";
import { mapButtons } from "./buttons.ts";
import { knownCartridge } from "./track.ts";
import { wideView } from "./wideview.ts";

export const game: GameModule = {
  ...microMachines,
  // Accelerate lies under the thumb and on the lower right shoulder, brake beside it and on the left one. The second screen has one
  // page here, so the shoulders' other use, the next page, is not missed.
  defaultButtons: { pad: { X: ["7"], Y: ["6"], panelPrev: [""], panelNext: [""] } },
  buttonNames: { A: "Brake, reverse", B: "Accelerate", C: "Fire (tanks)", Start: "Choose, pause", X: "Accelerate", Y: "Brake, reverse" },
  touchNames: { A: "Brake", B: "Go", C: "Fire" },
  mapButtons,
  watch,
  wideView: (machine) =>
    knownCartridge(machine.rom)
      ? wideView(machine)
      : { viewWidth: 320, viewHeight: 224, panelsAtEdges: true, forceConsole: false, scene: "other layout", beforeFrame: () => false },
};
