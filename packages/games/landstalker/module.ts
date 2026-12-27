// Landstalker (Sega Genesis): the catalogue line with a wide view, the second screen's Game theme and its Tweaks added. Pure.
//
// The wide view draws the current room beyond the console's picture from the block grids in work
// RAM (wideview.ts), in play only. The page panels read the room and the player in status.ts; the
// watcher sends the talk box's letters, frame and colours for the panels (gamestyle.ts). The
// Tweaks are in houserules.ts, each off unless chosen. Which copies get all this: builds.ts.

import type { GameModule } from "../../machine/src/game.ts";
import { landstalker } from "../catalogue/games.ts";
import { identifyWith } from "./builds.ts";
import { lsStyleWatch } from "./gamestyle.ts";
import { houseRules } from "./houserules.ts";
import { wideView } from "./wideview.ts";

export const game: GameModule = {
  ...landstalker,
  identify: identifyWith(landstalker.identify),
  wideView,
  watch: lsStyleWatch,
  houseRules,
};
