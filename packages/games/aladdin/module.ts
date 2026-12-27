// Aladdin (Sega Genesis, Virgin Games, 1993): the catalogue line with a wide view, Tweaks and a
// status panel. Pure.
//
// The wide view (wideview.ts) draws the scenery past the picture in the ten levels played on foot,
// from the level's layout in work RAM and the repeating far background; the console's size
// everywhere else. Tweaks (houserules.ts) are ROM patches, off by default. The second-screen pages
// (companion/, from status.ts and level.ts) are registered in ../index.ts, in the game's own gold
// letters by default (gamestyle.ts).

import type { GameModule } from "../../machine/src/game.ts";
import { aladdin } from "../catalogue/games.ts";
import { aladdinStyleWatch } from "./gamestyle.ts";
import { HOUSE_RULES } from "./houserules.ts";
import { levelWatch } from "./level.ts";
import { wideView } from "./wideview.ts";

export const game: GameModule = {
  ...aladdin,
  houseRules: HOUSE_RULES,
  wideView,
  // The game look, read from the ROM, and the level's picture for its map.
  watch(machine, sink) {
    const both = [aladdinStyleWatch(machine, sink), levelWatch(machine, sink)];
    return {
      afterFrame() {
        for (const w of both) w.afterFrame();
      },
      reset() {
        for (const w of both) w.reset();
      },
    };
  },
};
