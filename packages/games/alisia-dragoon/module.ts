import type { GameModule } from "../../machine/src/game.ts";
import { buttonMask, type Genesis } from "../../machine/src/genesis.ts";
import { alisiaDragoon } from "../catalogue/games.ts";
import { Caller } from "./caller.ts";
import { wideView } from "./wideview.ts";

/** The buttons of a six-button pad the game itself never reads, one for each beast in its order. */
const CALLS = ["X", "Y", "Z", "Mode"].map((b) => buttonMask(b));
const EXTRA = CALLS.reduce((all, bit) => all | bit, 0);
/** What would lead the choosing screen astray while a beast is being called. */
const KEPT_BACK = buttonMask("Up Down A C Start");

const callers = new WeakMap<Genesis, { caller: Caller; held: number }>();

/** X, Y, Z and Mode call a beast at once; called again, it goes. The rest are the console's. */
export function mapButtons(machine: Genesis, mask: number): number {
  let mine = callers.get(machine);
  if (!mine) callers.set(machine, (mine = { caller: new Caller(), held: 0 }));
  const pressed = mask & EXTRA & ~mine.held;
  mine.held = mask & EXTRA;
  const beast = CALLS.findIndex((bit) => pressed & bit);
  if (beast >= 0) mine.caller.ask(machine.ram, beast);
  const own = mine.caller.pad(machine.ram);
  const rest = mask & ~EXTRA;
  return mine.caller.busy ? (rest & ~KEPT_BACK) | own : rest;
}

export const game: GameModule = {
  ...alisiaDragoon,
  // For the four more buttons and their places on every device; the game reads three and Start.
  sixButton: true,
  // The right stick points at a beast. The first one, who is there from the start, also gets the face button that A, B
  // and C leave free (3); on the keys the four stand in a row, A, S, D and F.
  defaultButtons: { pad: { X: ["3"] }, keys: { Mode: ["KeyF"] } },
  rightStick: { left: "X", up: "Y", right: "Z", down: "Mode" },
  buttonNames: {
    A: "Choose a beast",
    B: "Thunder",
    C: "Jump",
    X: "Dragon Frye",
    Y: "Ball O’ Fire",
    Z: "Thunder Raven",
    Mode: "Boomerang Lizard",
  },
  touchNames: { A: "A", B: "B", C: "C", X: "Frye", Y: "Fire", Z: "Raven", Mode: "Lizard" },
  mapButtons,
  wideView,
};
