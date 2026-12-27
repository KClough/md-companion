// Where Mickey is on the map of the room, and the watcher that draws the room's foreground from the map the
// game holds in work RAM (the layout the wide view reads). Never writes the game's memory.
import type { Genesis } from "../../machine/src/genesis.ts";
import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import { artMapWatch } from "../shared/artmap.ts";
import { s16, u16 } from "../shared/bytes.ts";
import type { Place } from "./companion/mappanel.ts";
import { status } from "./status.ts";
import { FIELD_LINES, LAYER, UPSIDE_DOWN, bounds, cellEntry, inPlay, recordSane } from "./wideview.ts";

/** Mickey's place in the room. */
const MICKEY_X = 0xdc10;
const MICKEY_Y = 0xdc14;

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
    key: `room ${u16(ram, 0xff42)} ${minX}-${maxX} ${minY}-${maxY}${ram[UPSIDE_DOWN] ? " turned" : ""}`,
  };
}

/** Null outside a stage, and in a room of one screen. */
export function place(ram: Uint8Array): Place | null {
  if (!status(ram) || !recordSane(ram, 0)) return null;
  const { left, top, key } = room(ram);
  const cameraX = s16(ram, LAYER[0] + 4);
  const cameraY = s16(ram, LAYER[0]);
  const x = u16(ram, MICKEY_X);
  // His place is at his feet; the dot goes to his middle. A turned room is shown as the screen shows it.
  const y = u16(ram, MICKEY_Y) - 16;
  return {
    key,
    x: x - left * 8,
    y: (ram[UPSIDE_DOWN] ? cameraY + FIELD_LINES - (y - cameraY) : y) - top * 8,
    screenX: cameraX - left * 8,
    screenY: cameraY - top * 8,
  };
}

export function watch(machine: Genesis, sink: WatchFeed): GameWatch {
  return artMapWatch({
    areaSize: (_rom, ram) => (recordSane(ram, 0) ? [room(ram).across * 8, room(ram).down * 8] : null),
    areaKey: (_rom, ram) => room(ram).key,
    inPlay: (m) => status(m.ram) !== null && inPlay(m),
    // The foreground alone: what is behind it moves at a speed of its own.
    cell: (_rom, ram, _layer, x, y) => {
      const { left, top } = room(ram);
      return cellEntry(ram, 0, left + x, top + y);
    },
  })(machine, sink);
}
