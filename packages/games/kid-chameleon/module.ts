// Keep the catalogue identity so existing saves and settings still match.
import type { GameModule } from "../../machine/src/game.ts";
import { kidChameleon } from "../catalogue/games.ts";
import { wideView } from "./wideview.ts";
import { styleWatch } from "./gamestyle.ts";
import { TOUCH_NAMES } from "./levels.ts";
import { watch as mapWatch } from "./map.ts";

export const game: GameModule = {
  ...kidChameleon,
  wideView,
  // By the game's own Controls option as it is from the start.
  buttonNames: { A: "Run", B: "Jump", C: "Helmet's move" },
  touchNames: TOUCH_NAMES,
  watch(machine, feed) {
    const map = mapWatch(machine, feed),
      style = styleWatch(machine, feed);
    return {
      afterFrame() {
        map.afterFrame();
        style.afterFrame();
      },
      reset() {
        map.reset();
        style.reset();
      },
    };
  },
};
