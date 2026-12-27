import type { GameModule } from "../../machine/src/game.ts";
import { newZealandStory } from "../catalogue/games.ts";
import { watch } from "./artmap.ts";
import { mapButtons } from "./buttons.ts";
import { knownCartridge } from "./level.ts";
import { wideView } from "./wideview.ts";

export const game: GameModule = {
  ...newZealandStory,
  // Jump lies under the thumb with fire on both sides of it. The second screen has one page here, so R2's other use, the next page,
  // is not missed.
  defaultButtons: { pad: { X: ["7"], panelNext: [""] } },
  buttonNames: { A: "Fire", B: "Jump", C: "Fire", X: "Fire while held" },
  touchNames: { A: "Fire", B: "Jump", C: "Fire", X: "Fire on" },
  mapButtons,
  watch,
  wideView: (machine) =>
    knownCartridge(machine.rom)
      ? wideView(machine)
      : { viewWidth: 256, viewHeight: 224, panelsAtEdges: true, forceConsole: false, scene: "other layout", beforeFrame: () => false },
};
