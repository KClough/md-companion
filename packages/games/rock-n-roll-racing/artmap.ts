// The whole track as a picture for the Race page, in the game's own art, taken once when a race has come up.
import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { artMapWatch } from "../shared/artmap.ts";
import { gameStyleWatch } from "../shared/gamestyle.ts";
import { RACER_STYLE } from "./gamestyle.ts";
import { knownLayout } from "./memory.ts";
import { inRace, trackKey } from "./race.ts";
import { groundAt, TILES_ACROSS, TILES_DOWN } from "./track.ts";

const track = artMapWatch({
  areaSize: (_, ram) => (inRace(ram) ? [TILES_ACROSS * 8, TILES_DOWN * 8] : null),
  areaKey: (_, ram) => trackKey(ram),
  cell: groundAt,
  inPlay: (machine) => inRace(machine.ram),
  // Lava and lights glow in turn: the colours never hold still as a whole.
  settleSum: () => 0,
});
const letters = gameStyleWatch(RACER_STYLE);

export function watch(machine: Genesis, sink: WatchFeed): GameWatch {
  if (!knownLayout(machine.rom)) return { afterFrame() {}, reset() {} };
  const watches = [track(machine, sink), letters(machine, sink)];
  return {
    afterFrame() {
      for (const one of watches) one.afterFrame();
    },
    reset() {
      for (const one of watches) one.reset?.();
    },
  };
}
