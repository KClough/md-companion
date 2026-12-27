// Aerobiz (Sega Genesis, 1992): the catalogue line with second-screen panels. Pure.
//
// The panels (companion/pagepanels.ts) read the four airlines, their routes, the cities and the goal
// from work RAM (panels.ts), and the choice the player is looking at from the words on the screen
// (screen.ts), which the watcher sends. No wider picture: every screen is 256 pixels wide on planes
// exactly one screen wide, with nothing beside it. The game waits on the sound processor and stops at
// a still screen without it; the player always runs it, and headless tools must too (`sound: true`).

import type { GameModule } from "../../machine/src/game.ts";
import { aerobiz } from "../catalogue/games.ts";
import { gameStyleWatch } from "../shared/gamestyle.ts";
import { AEROBIZ_STYLE } from "./gamestyle.ts";
import { screenWatch } from "./screen.ts";

const styleWatch = gameStyleWatch(AEROBIZ_STYLE);

export const game: GameModule = {
  ...aerobiz,
  watch(machine, feed) {
    const parts = [styleWatch(machine, feed), screenWatch(machine, feed)];
    return {
      afterFrame: () => {
        for (const p of parts) p.afterFrame();
      },
      reset: () => {
        for (const p of parts) p.reset();
      },
    };
  },
  // What the map screen's buttons do, which the game itself never says.
  buttonNames: { A: "Point at a city on the map", B: "Go back", C: "Choose", Start: "See the next airline" },
  touchNames: { A: "City", B: "Back", C: "OK" },
};
