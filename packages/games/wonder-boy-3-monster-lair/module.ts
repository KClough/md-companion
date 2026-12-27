import type { GameModule } from "../../machine/src/game.ts";
import { buttonMask } from "../../machine/src/genesis.ts";
import { monsterLair } from "../catalogue/games.ts";
import { sameCode } from "./code.ts";
import { wideView } from "./wideview.ts";

const [B, C, X, Y, Z] = ["B", "C", "X", "Y", "Z"].map((b) => buttonMask(b));

export const game: GameModule = {
  ...monsterLair,
  // The game reads three buttons: B shoots once a press, A and C both jump. X and Y shoot too and Z jumps, so that one
  // hand can shoot while the other finger jumps.
  sixButton: true,
  mapButtons: (_machine, mask) => (mask & ~(X | Y | Z)) | (mask & (X | Y) ? B : 0) | (mask & Z ? C : 0),
  // Jump on the lower face button and shoot beside it. Shoot has a second place on the lower right shoulder, whose
  // other use (the next page of the second screen) the lower left one also reaches.
  defaultButtons: { pad: { A: ["0"], B: ["2"], X: ["7"], panelNext: [""] } },
  buttonNames: { A: "Jump", B: "Shoot", C: "Jump", X: "Shoot", Y: "Shoot", Z: "Jump" },
  wideView: (machine) =>
    sameCode(machine.rom)
      ? wideView(machine)
      : { viewWidth: 320, viewHeight: 224, panelsAtEdges: true, forceConsole: false, scene: "other layout", beforeFrame: () => false },
};
