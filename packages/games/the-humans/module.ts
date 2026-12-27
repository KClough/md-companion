// The Humans: the catalogue line with touch (touch.ts), the shoulders and the right stick (pad.ts) and
// widescreen (wideview.ts). It reads the game's memory and presses its buttons; it writes nothing.
import type { GameModule } from "../../machine/src/game.ts";
import { humansGame } from "../catalogue/games.ts";
import { mapButtons } from "./pad.ts";
import { menuInput } from "./touch.ts";
import { wideView } from "./wideview.ts";

export const game: GameModule = {
  ...humansGame,
  // The game itself never asks for X, Y, Z or Mode: they are places for the steps of pad.ts.
  sixButton: true,
  // The shoulders step from human to human, so running fast goes to the face button A, B and C
  // leave free and rewinding to a press of the left stick; the right stick steps along the actions.
  defaultButtons: { pad: { X: ["4"], Y: ["5"], fast: ["3"], rewind: ["10"] } },
  rightStick: { left: "Z", right: "Mode" },
  buttonNames: {
    A: "Human before",
    B: "Do it; hold for strength",
    C: "Next action",
    Start: "Pause",
    X: "Human before",
    Y: "Next human",
    Z: "Action before",
    Mode: "Next action",
  },
  touchNames: { A: "Human", B: "Do it", C: "Action", X: "Human -", Y: "Human +", Z: "Action -", Mode: "Action +" },
  mapButtons,
  menuInput,
  wideView,
};
