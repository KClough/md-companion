import type { GameModule } from "../../machine/src/game.ts";
import { alienSoldier } from "../catalogue/games.ts";
import { mapButtons } from "./buttons.ts";
import { knownCode } from "./memory.ts";
import { wideView } from "./wideview.ts";

export const game: GameModule = {
  ...alienSoldier,
  // Each cartridge stops at a notice on any console but its own. A changed copy still carries its cartridge's code.
  region: (rom) => (String.fromCharCode(...rom.subarray(0x183, 0x18b)) === "MK-01186" ? "europe" : "japan"),
  // The game reads three buttons only. X, Y and Z are for the moves it hides behind combinations (buttons.ts).
  sixButton: true,
  mapButtons,
  // 3 is the face button that A, B and C leave free. Counter has to come while shooting, so it gets a shoulder:
  // the lower right one, whose other use (the next page of the second screen) the lower left one also reaches.
  defaultButtons: { pad: { X: ["3"], Y: ["7"], panelNext: [""] } },
  rightStick: { up: "Y", down: "Z" },
  // A, B and C as the game's own control test names them, with the layout it starts with.
  buttonNames: {
    A: "Weapon select",
    B: "Shot",
    C: "Jump, hover in the air",
    X: "Dash",
    Y: "Counter Force",
    Z: "Shoot moving or standing",
  },
  // A copy with its code elsewhere, or changed, keeps the console's picture.
  wideView: (machine) =>
    knownCode(machine.rom)
      ? wideView(machine)
      : { viewWidth: 320, viewHeight: 224, panelsAtEdges: false, forceConsole: false, scene: "other layout", beforeFrame: () => false },
  touchNames: { A: "A", B: "B", C: "C", X: "Dash", Y: "Counter", Z: "Mode" },
};
