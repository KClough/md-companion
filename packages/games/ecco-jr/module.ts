// Ecco Jr. (Sega Genesis): the catalogue line with a wide view and a Map panel added. Pure.
//
// The wide view draws the level beyond the console's picture from the two plane contexts
// (wideview.ts), in play only, with the far animals the game holds (objects.ts). The Map panel
// (map.ts) draws the whole level with the dolphin on it and, above it, what the level asks the
// player to find (tasks.ts, icons.ts). The game has no air, no health and nothing that can hurt
// him, so there are no bars and no Tweaks.

import type { GameModule } from "../../machine/src/game.ts";
import { eccoJr } from "../catalogue/games.ts";
import { wideView } from "./wideview.ts";
import { watch as mapWatch } from "./map.ts";
import { iconWatch } from "./icons.ts";

export const game: GameModule = {
  ...eccoJr,
  wideView,
  watch(machine, feed) {
    const watchers = [mapWatch(machine, feed), iconWatch(machine, feed)];
    return {
      afterFrame() {
        for (const w of watchers) w.afterFrame();
      },
      reset() {
        for (const w of watchers) w.reset();
      },
    };
  },
};
