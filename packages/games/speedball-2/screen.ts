// Which of Speedball 2's screens the player is on, told to the pages: no picture is read. The game
// waits for a button deep inside the routine that drew the screen, so the innermost of the calls below
// still on the 68000's stack names it. Pure.

import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import type { HookEvent } from "../../companion-kit/src/memory/source.ts";

const SCREEN_EVENT = "speedball_screen";
const EVERY = 6;

export type Screen = "gym" | "market" | "manager" | "fixture" | "table" | "match" | "";

/** Where each call goes back to. */
const CALLS: Record<number, Screen> = {
  // The gym, from the manager's page, the knockout and the two-player games.
  0x5fa4: "gym",
  0x52e4: "gym",
  0x369a: "gym",
  0x3722: "gym",
  0x5fbe: "market",
  0x3cce: "manager",
  // The next fixture, before a match and on the manager's button.
  0x3cca: "fixture",
  0x52e0: "fixture",
  0x5fce: "fixture",
  0x5fe2: "fixture",
  0x5fec: "fixture",
  // The week's results and the tables.
  0x3f5e: "table",
  0x3e8e: "table",
  0x3ebe: "table",
  0x5f96: "table",
  0x3ce2: "match",
  0x30f8: "match",
  0x3308: "match",
  0x3418: "match",
  0x3474: "match",
  0x52ee: "match",
};

export function screenOf(ram: Uint8Array, stack: number): Screen {
  if ((stack & 0xffffff) >>> 16 !== 0xff) return "";
  for (let at = stack & 0xfffe; at < 0xfffe; at += 2) {
    if (ram[at] || ram[at + 1]) continue;
    const seen = CALLS[(ram[at + 2]! << 8) | ram[at + 3]!];
    if (seen) return seen;
  }
  return "";
}

/** `GameModule.watch`: the screen, sent when it changes. */
export function screenWatch(machine: Genesis, sink: WatchFeed): GameWatch {
  let frames = 0;
  let last: Screen | null = null;
  let sent: Screen | null = null;
  return {
    afterFrame() {
      if (++frames % EVERY) return;
      const now = screenOf(machine.ram, machine.cpu.r[15]! >>> 0);
      // Twice the same: the screen stands.
      if (now === last && now !== sent) {
        sent = now;
        sink.push(SCREEN_EVENT, { at: now });
      }
      last = now;
    },
    reset() {
      last = sent = null;
    },
  };
}

export function screenFromEvent(ev: HookEvent): Screen | null {
  return ev.kind === SCREEN_EVENT ? ((ev.fields.at ?? "") as Screen) : null;
}
