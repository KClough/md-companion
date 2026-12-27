// The game counts its sand in frames, so the seconds left hang on the console's speed: told to the panels once.
import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";

export const SPEED = "chakan_speed";
export function watch(machine: Genesis, feed: WatchFeed): GameWatch {
  let sent = false;
  return {
    afterFrame() {
      if (sent || feed.holding) return;
      feed.push(SPEED, { hz: machine.vdp.pal ? "50" : "60" });
      sent = true;
    },
    reset() {
      sent = false;
    },
  };
}
