// Buck Rogers: Countdown to Doomsday (Sega Genesis): the catalogue line with a companion added:
// a map that draws itself, a journal of what has happened, and the team (companion.ts,
// companion/pagepanels.ts). The game's own play is untouched: no Tweaks and no wide view. The second
// screen wears the game's look by default (gamestyle.ts, companion/panelstyle.ts).

import type { GameModule } from "../../machine/src/game.ts";
import { buckRogers } from "../catalogue/games.ts";
import { buckStyleWatch } from "./gamestyle.ts";
import { buckWatch } from "./watch.ts";

const watch: GameModule["watch"] = (machine, feed) => {
  const watchers = [buckStyleWatch(machine, feed), buckWatch(machine, feed)];
  return {
    afterFrame() {
      for (const w of watchers) w.afterFrame();
    },
    reset() {
      for (const w of watchers) w.reset?.();
    },
  };
};

export const game: GameModule = { ...buckRogers, watch };
