import type { GameModule } from "../../machine/src/game.ts";
import { crueBall } from "../catalogue/games.ts";
import { mapButtons } from "./buttons.ts";
import { watch } from "./picture.ts";
import { sameCode } from "./table.ts";
import { wideView } from "./wideview.ts";

export const game: GameModule = {
  ...crueBall,
  // L1 and R1 are the flippers here, so rewind and fast forward move to a press of the left and the right stick. The
  // second screen has one page, so the lower right shoulder is free for the nudge.
  defaultButtons: { pad: { X: ["4"], Y: ["5"], Z: ["7"], rewind: ["10"], fast: ["11"], panelNext: [""] } },
  buttonNames: { A: "Launch the ball", B: "Nudge", C: "Right flipper", X: "Left flipper", Y: "Right flipper", Z: "Nudge" },
  touchNames: { A: "Launch", B: "Nudge", C: "Right" },
  mapButtons: (_machine, mask) => mapButtons(mask),
  watch,
  tallTable: true,
  // A copy with its code elsewhere, or changed there, keeps the console's picture.
  wideView: (machine) =>
    sameCode(machine.rom)
      ? wideView(machine)
      : { viewWidth: 320, viewHeight: 224, panelsAtEdges: false, forceConsole: false, scene: "other layout", beforeFrame: () => false },
};
