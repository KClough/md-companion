import type { GameModule } from "../../machine/src/game.ts";
import { rockNRollRacing } from "../catalogue/games.ts";
import { watch } from "./artmap.ts";
import { mapButtons } from "./buttons.ts";
import { knownLayout } from "./memory.ts";
import { wideView } from "./wideview.ts";

export const game: GameModule = {
  ...rockNRollRacing,
  sixButton: true,
  // The thumb stays on the accelerator (the lower face button): R1 fires, L1 drops, R2 is the nitro or the jump. Rewind
  // and fast forward move to a press of the left and the right stick; L2 still turns the second screen's pages.
  defaultButtons: { pad: { X: ["7"], Y: ["5"], Z: ["4"], Mode: ["3"], rewind: ["10"], fast: ["11"], panelNext: [""] } },
  buttonNames: {
    A: "Front weapon",
    B: "Accelerate",
    C: "Rear weapon",
    X: "Nitro or jump",
    Y: "Front weapon",
    Z: "Rear weapon",
    Mode: "Sharp turn, with left or right",
  },
  touchNames: { A: "Fire", B: "Gas", C: "Drop", X: "Boost", Y: "Fire", Z: "Drop", Mode: "Sharp" },
  mapButtons,
  watch,
  wideView(machine) {
    if (knownLayout(machine.rom)) return wideView(machine);
    return { viewWidth: 320, viewHeight: 224, panelsAtEdges: true, forceConsole: false, scene: "other layout", beforeFrame: () => false };
  },
};
