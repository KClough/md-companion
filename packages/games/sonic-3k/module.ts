// Sonic 3 & Knuckles (the 4 MB locked-on file, Sega Genesis): its catalogue line with a
// wide view added. Pure.
//
// The catalogue still owns identification and save memory. The level layout supplies the
// margins and the companion's maps. No ROM changes. The second screen's Game theme is read
// from the ROM (gamestyle.ts), the act's land for its map from the running game (act.ts).

import type { GameModule } from "../../machine/src/game.ts";
import { sonic3AndKnuckles } from "../catalogue/games.ts";
import { landWatch } from "./act.ts";
import { sonic3kStyleWatch } from "./gamestyle.ts";
import { wideView } from "./wideview.ts";

export const game: GameModule = {
  ...sonic3AndKnuckles,
  // The level drawn beyond the picture from the game's layout, in a one-player act only.
  wideView,
  watch(machine, feed) {
    const watchers = [sonic3kStyleWatch(machine, feed), landWatch(machine, feed)];
    return {
      reset() {
        for (const w of watchers) w.reset();
      },
      afterFrame() {
        for (const w of watchers) w.afterFrame();
      },
    };
  },
};
