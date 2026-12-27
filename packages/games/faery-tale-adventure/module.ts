// The Faery Tale Adventure (Sega Genesis): the catalogue line with its second-screen pages (panels.ts,
// companion/pagepanels.ts): a map of the whole world, the brother and his bag, and the menu's commands
// by a tap. The game's own play is untouched: no Tweaks, and the picture stays the console's.
import type { GameModule } from "../../machine/src/game.ts";
import { faeryTale } from "../catalogue/games.ts";
import { inPlay } from "./facts.ts";

export const game: GameModule = {
  ...faeryTale,
  atTitle: (machine) => !inPlay(machine.ram),
  buttonNames: { A: "Fight, with a direction", B: "Open the menu", C: "Do what the menu has chosen" },
  touchNames: { A: "Fight", B: "Menu", C: "Do" },
};
