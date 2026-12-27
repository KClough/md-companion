// Where the player is on the map of the room, and the watcher that draws the room's foreground from the chunk
// layout the game holds in work RAM (the one the wide view reads). Never writes the game's memory.
import type { Genesis } from "../../machine/src/genesis.ts";
import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import type { Place } from "../castle-of-illusion/companion/mappanel.ts";
import { artMapWatch } from "../shared/artmap.ts";
import { s16, u16 } from "../shared/bytes.ts";
import { status } from "./status.ts";
import { LAYER, bounds, cellEntry, inAct, oneScreen, recordSane } from "./wideview.ts";

/** Where the two players' slots of the object lists are: each holds a record's address. */
const PLAYERS = [0xf280, 0xf282] as const;

/** The room's part of the map: its first cell and its size in cells, from the camera's limits. */
function room(ram: Uint8Array) {
  const [minX, maxX, minY, maxY] = bounds(ram, 0);
  const left = minX >> 3;
  const top = minY >> 3;
  return {
    left,
    top,
    across: ((maxX + 320) >> 3) - left,
    down: ((maxY + 224) >> 3) - top,
    key: `room ${u16(ram, 0xffda)}.${u16(ram, 0xffdc)} ${minX}-${maxX} ${minY}-${maxY}`,
  };
}

const hasMap = (ram: Uint8Array): boolean => status(ram) !== null && recordSane(ram, 0) && !oneScreen(ram);

/** Null outside a one-player stage, and in a room of one screen. */
export function place(ram: Uint8Array): Place | null {
  if (!hasMap(ram)) return null;
  const a = PLAYERS.map((slot) => u16(ram, slot)).find((at) => at >= 0x9000 && at < 0xa680 && !(at & 63) && u16(ram, at));
  if (!a) return null;
  const { left, top, key } = room(ram);
  return {
    key,
    // The dot goes to the player's middle; the game keeps the feet.
    x: s16(ram, a + 16) - left * 8,
    y: s16(ram, a + 20) - 16 - top * 8,
    screenX: s16(ram, LAYER[0] + 0x20) - left * 8,
    screenY: s16(ram, LAYER[0] + 0x38) - top * 8,
  };
}

export function watch(machine: Genesis, sink: WatchFeed): GameWatch {
  return artMapWatch({
    areaSize: (_rom, ram) => (recordSane(ram, 0) ? [room(ram).across * 8, room(ram).down * 8] : null),
    areaKey: (_rom, ram) => room(ram).key,
    inPlay: (m) => hasMap(m.ram) && inAct(m),
    // The foreground alone: what is behind it moves at a speed of its own.
    cell: (_rom, ram, _layer, x, y) => {
      const { left, top } = room(ram);
      return cellEntry(ram, 0, left + x, top + y);
    },
  })(machine, sink);
}
