// Lemmings 2: the catalogue line with the hand by touch (touch.ts), the sticks (pad.ts) and the
// shoulder buttons. It reads the game's memory and presses its buttons; it writes nothing.
import type { GameModule } from "../../machine/src/game.ts";
import { lemmings2Game } from "../catalogue/games.ts";
import { mapButtons } from "./pad.ts";
import { menuInput } from "./touch.ts";

export const game: GameModule = {
  ...lemmings2Game,
  // The game itself uses X, Y and Z of the console's six-button pad.
  sixButton: true,
  // The shoulders step along the skills, so running fast goes to the face button A, B and C leave
  // free, rewinding to a press of the left stick, and the game's own fast forward to the right one.
  defaultButtons: { pad: { X: ["4"], Y: ["5"], Z: ["11"], fast: ["3"], rewind: ["10"] } },
  buttonNames: {
    A: "Press, give the skill",
    B: "Look, with a direction",
    C: "Follow; twice for the fan",
    Start: "Pause",
    X: "Skill before",
    Y: "Next skill",
    Z: "Game's fast forward",
  },
  touchNames: { A: "Give", B: "Look", C: "Follow", X: "Skill -", Y: "Skill +", Z: "Faster" },
  mapButtons,
  menuInput,
};
