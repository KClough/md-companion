import type { GameModule } from "../../machine/src/game.ts";
import { sonicSpinball } from "../catalogue/games.ts";
import { watch } from "./artmap.ts";
import { mapButtons } from "./buttons.ts";
import { knownSprites } from "./sprites.ts";
import { knownTables } from "./table.ts";
import { wideView } from "./wideview.ts";

export const game: GameModule = {
  ...sonicSpinball,
  // L1 and R1 are the flippers here, so rewind and fast forward move to a press of the left and the right stick.
  defaultButtons: { pad: { X: ["4"], Y: ["5"], rewind: ["10"], fast: ["11"] } },
  buttonNames: { A: "Left flipper", B: "Right flipper", C: "Both flippers, jump", X: "Left flipper", Y: "Right flipper" },
  touchNames: { A: "Left", B: "Right", C: "Both" },
  mapButtons,
  watch,
  wideView(machine) {
    if (knownTables(machine.rom) && knownSprites(machine.rom)) return wideView(machine);
    return { viewWidth: 320, viewHeight: 224, panelsAtEdges: true, forceConsole: false, scene: "other layout", beforeFrame: () => false };
  },
};
