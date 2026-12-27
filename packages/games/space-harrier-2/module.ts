import type { GameModule } from "../../machine/src/game.ts";
import { spaceHarrier2 } from "../catalogue/games.ts";

// The picture stays the console's: the floor is one plane of 512 pixels whose drawing ends in steps beside the
// console's picture, on some lines under 20 pixels from it, and nothing further out is kept.
export const game: GameModule = {
  ...spaceHarrier2,
  buttonNames: { A: "Fire, or settings on the title", B: "Fire", C: "Fire" },
  touchNames: { A: "Fire", B: "Fire", C: "Fire" },
  buttonsHelp:
    "On the title screen <b>A</b> opens the game's own settings: <b>Rapid fire</b>, so that a held button keeps firing, and <b>Direction</b>, for up and down the other way round. Before the first stage left and right choose where to start.",
};
