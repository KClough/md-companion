// Dungeons & Dragons: Warriors of the Eternal Sun (Sega Genesis): the catalogue line with a
// party panel and Tweaks added.
//
// The companion (host.ts, panels.ts, companion/) shows the four characters, and a map, journal and
// goals of the player's own game (watch.ts, record.ts, companion.ts, guide.ts, places.ts). Tweaks (houserules.ts)
// are ROM patches, off by default. Overhead scenes use the ROM map. The second screen wears the
// game's look by default (gamestyle.ts, companion/panelstyle.ts). Above ground the Map panel shows the
// land in the game's own art (landart.ts).

import type { GameModule } from "../../machine/src/game.ts";
import { ddWarriors } from "../catalogue/games.ts";
import { ddStyleWatch } from "./gamestyle.ts";
import { HOUSE_RULES } from "./houserules.ts";
import { landArtWatch } from "./landart.ts";
import { ddWatch } from "./watch.ts";
import { wideView } from "./wideview.ts";

const watch: GameModule["watch"] = (machine, feed) => {
  const watchers = [ddStyleWatch(machine, feed), ddWatch(machine, feed), landArtWatch(machine, feed)];
  return {
    afterFrame() {
      for (const w of watchers) w.afterFrame();
    },
    reset() {
      for (const w of watchers) w.reset();
    },
  };
};

export const game: GameModule = { ...ddWarriors, wideView, houseRules: HOUSE_RULES, watch };
