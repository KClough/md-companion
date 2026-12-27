// Ecco Jr.'s task pictures for the panels: the small pictures the game shows in its two boxes,
// drawn from the cartridge's own sprite set in the colours the console shows now. The page host
// sees only work RAM, so this runs on the machine (the game module's watcher) and sends each
// picture as an event, "jr_icon": the picture's number, its size, and its pixels (red, green,
// blue, opacity). Reads only.

import type { Genesis } from "../../machine/src/genesis.ts";
import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import type { Piece } from "../shared/eccoobjects.ts";
import { framePieces, place } from "../shared/eccoobjects.ts";
import { FACTS } from "./objects.ts";
import { ICON_SET, readTasks } from "./tasks.ts";
import { inPlay } from "./wideview.ts";

/** How often the tasks are looked at, in frames. */
const EVERY = 30;
/** The flags the game hands its draw routine for a task picture (in front of the planes). */
const ICON_FLAGS = 0x8000;
const LIMIT = 96;

const cellsWide = (size: number) => ((size >> 2) & 3) + 1;
const cellsHigh = (size: number) => (size & 3) + 1;

export interface Icon {
  width: number;
  height: number;
  /** Four bytes a pixel, row by row. */
  rgba: Uint8Array;
}

/** A frame's pieces as one picture, in the chip's colours. Null when it has no tiles in the cartridge or is too large. */
export function drawPieces(rom: Uint8Array, ram: Uint8Array, cram: Uint16Array, pieces: readonly Piece[]): Icon | null {
  if (pieces.length === 0 || pieces.some((p) => p.vram)) return null;
  const left = Math.min(...pieces.map((p) => p.dx));
  const top = Math.min(...pieces.map((p) => p.dy));
  const width = Math.max(...pieces.map((p) => p.dx + cellsWide(p.size) * 8)) - left;
  const height = Math.max(...pieces.map((p) => p.dy + cellsHigh(p.size) * 8)) - top;
  if (width <= 0 || height <= 0 || width > LIMIT || height > LIMIT) return null;
  const rgba = new Uint8Array(width * height * 4);
  // The first piece is in front: draw from the last.
  for (let k = pieces.length - 1; k >= 0; k--) {
    const p = pieces[k];
    const w = cellsWide(p.size);
    const h = cellsHigh(p.size);
    const from = place(rom, ram, p.tiles, w * h * 32);
    if (!from) return null;
    const [mem, at] = from;
    const line = ((p.attr >> 13) & 3) * 16;
    const flipX = (p.attr & 0x0800) !== 0;
    const flipY = (p.attr & 0x1000) !== 0;
    for (let y = 0; y < h * 8; y++) {
      for (let x = 0; x < w * 8; x++) {
        const sx = flipX ? w * 8 - 1 - x : x;
        const sy = flipY ? h * 8 - 1 - y : y;
        // A sprite's tiles run down each column in turn.
        const tile = (sx >> 3) * h + (sy >> 3);
        const byte = mem[at + tile * 32 + (sy & 7) * 4 + ((sx & 7) >> 1)];
        const colour = sx & 1 ? byte & 15 : byte >> 4;
        if (colour === 0) continue;
        const c = cram[line + colour];
        const o = ((p.dy - top + y) * width + (p.dx - left + x)) * 4;
        rgba[o] = ((c >> 1) & 7) * 36;
        rgba[o + 1] = ((c >> 5) & 7) * 36;
        rgba[o + 2] = ((c >> 9) & 7) * 36;
        rgba[o + 3] = 255;
      }
    }
  }
  return { width, height, rgba };
}

/** Task picture `n` as the game would draw it now. */
export function taskIcon(machine: Genesis, n: number): Icon | null {
  return drawPieces(machine.rom, machine.ram, machine.vdp.cram, framePieces(FACTS, machine.rom, machine.ram, ICON_SET, 0, n, ICON_FLAGS));
}

const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);

/** Sends the pictures of the tasks on screen, each once and again when its colours change. */
export function iconWatch(machine: Genesis, feed: WatchFeed): GameWatch {
  const sent = new Map<number, Uint8Array>();
  let wait = 0;
  return {
    afterFrame() {
      if (++wait < EVERY) return;
      wait = 0;
      if (!inPlay(machine)) return;
      for (const task of readTasks(machine.ram).list) {
        const icon = taskIcon(machine, task.picture);
        if (!icon) continue;
        const before = sent.get(task.picture);
        if (before && same(before, icon.rgba)) continue;
        sent.set(task.picture, icon.rgba);
        feed.push("jr_icon", { picture: String(task.picture), width: String(icon.width), height: String(icon.height) }, icon.rgba);
      }
    },
    reset() {
      sent.clear();
      wait = 0;
    },
  };
}
