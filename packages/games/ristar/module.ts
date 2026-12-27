import type { GameModule } from "../../machine/src/game.ts";
import { ristar } from "../catalogue/games.ts";
import { ristarStyleWatch } from "./gamestyle.ts";
import { roundWatch } from "./round.ts";
import { hasBuilder } from "./sprites.ts";
import { wideView } from "./wideview.ts";

export const game: GameModule = {
  ...ristar,
  wideView(machine) {
    if (hasBuilder(machine.rom)) return wideView(machine);
    return { viewWidth: 320, viewHeight: 224, panelsAtEdges: true, forceConsole: false, scene: "other layout", beforeFrame: () => false };
  },
  // The second screen: the game's own look (gamestyle.ts) and the round's picture for its map (round.ts).
  watch(machine, sink) {
    const both = [ristarStyleWatch(machine, sink), roundWatch(machine, sink)];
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
