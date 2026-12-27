// Cannon Fodder: the catalogue line with the squad led by touch (touch.ts) and by the sticks, and a
// button that throws (pad.ts). It reads the game's memory and presses its buttons; it writes nothing.
import type { GameModule } from "../../machine/src/game.ts";
import { cannonFodderGame } from "../catalogue/games.ts";
import { mapButtons } from "./pad.ts";
import { menuInput } from "./touch.ts";

export const game: GameModule = {
  ...cannonFodderGame,
  // The right shoulder throws, with both thumbs on the sticks, so running fast goes to the face
  // button A, B and C leave free. X is no button of this game's: pad.ts makes A with B of it. V is the key beside Z, X and C.
  defaultButtons: { pad: { X: ["5"], fast: ["3"] }, keys: { X: ["KeyV"] } },
  buttonNames: {
    A: "Go there",
    B: "Shoot",
    C: "Grenade or rocket",
    Start: "The bar at the left",
    X: "Throw or fire it",
  },
  touchNames: { A: "Go", B: "Shoot", C: "Swap", X: "Throw", Start: "Bar" },
  mapButtons,
  menuInput,
};
