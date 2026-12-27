// The land above ground as one picture in the game's own art, for the Map panel: the castle and the
// valley lie on one sheet of 768 by 768 cells that the cartridge holds whole (wideview.ts reads the
// same tables for the wide picture). The tiles in video memory differ between the castle and the
// valley, so each gives a picture of its own, and the panel lays the castle's over the valley's.
// What has not been seen is covered on the panel; nothing here knows what the party has walked.

import type { Genesis } from "../../machine/src/genesis.ts";
import type { ArtMapFacts } from "../shared/artmap.ts";
import { artMapWatch, decodeArtMap } from "../shared/artmap.ts";
import { isDark } from "../shared/fog.ts";
import { landTile, overhead } from "./wideview.ts";

/** The land's side in pixels, and a square of the Map panel's record in pixels. */
export const LAND_PIXELS = 768 * 8;
export const SQUARE_PIXELS = 48;
/** Squares a side of the land. */
export const LAND_SQUARES = LAND_PIXELS / SQUARE_PIXELS;
/** Which land the party is on: 0 the castle, 1 the valley. */
const LAND = 0x8f3d;

/** The castle inside its walls, in the land's pixels (left, top, right, bottom): its main block and the wing of the hall. */
export const CASTLE_WALLS: readonly (readonly [number, number, number, number])[] = [
  [2690, 3456, 3458, 4222],
  [2496, 3836, 2700, 4222],
];

/** The start of a picture's key: "castle" or "valley"; any other land has no picture. */
export const landOfKey = (key: string): "castle" | "valley" | null =>
  key.startsWith("castle#") ? "castle" : key.startsWith("valley#") ? "valley" : null;

export const landArtFacts: ArtMapFacts = {
  areaSize: (_rom, ram) => (overhead(ram) && ram[LAND] < 2 ? [LAND_PIXELS, LAND_PIXELS] : null),
  cell: (rom, _ram, layer, x, y) => landTile(rom, layer, x, y),
  inPlay: (machine: Genesis) => overhead(machine.ram) && machine.ram[LAND] < 2 && !isDark(machine),
  areaKey: (_rom, ram) => (ram[LAND] === 0 ? "castle" : "valley"),
};

/** Builds the land's picture eight rows a frame (some 6,000 cells), after each fade: about a hundred frames for the whole. */
export const landArtWatch = artMapWatch(landArtFacts, { rowsPerFrame: 8 });

/**
 * Of a picture's tiles, the share that may differ from the last picture's while it still counts as
 * the same land: the game builds a picture after every fade, and the tiles that move (water, flames,
 * banners) are caught at another moment each time. Counted by button presses: 5 to 217 of 3,958.
 */
export const MOVING_TILES = 1 / 8;

/**
 * True when two pictures show the same land: the same cells and colours, and tiles that differ in no
 * more than the moving ones. Such a picture need not be kept, sent or drawn a second time.
 */
export function samePicture(a: Uint8Array, b: Uint8Array): boolean {
  const p = decodeArtMap(a);
  const q = decodeArtMap(b);
  if (!p || !q || p.width !== q.width || p.height !== q.height || p.tileCount !== q.tileCount) return false;
  for (let i = 0; i < 64; i++) if (p.cram[i] !== q.cram[i]) return false;
  for (let i = 0; i < p.grid.length; i++) if (p.grid[i] !== q.grid[i]) return false;
  let moved = 0;
  for (let t = 0; t < p.tileCount; t++)
    for (let k = t * 64; k < t * 64 + 64; k++)
      if (p.tiles[k] !== q.tiles[k]) {
        moved++;
        break;
      }
  return moved <= p.tileCount * MOVING_TILES;
}

/** Where the two pictures are kept in the game's companion storage, for a panel on another page. */
export const LAND_STORE = { castle: "artmap-castle.bin", valley: "artmap-valley.bin" } as const;

/** Seen squares as runs in base 36, unseen first ("" for none seen): short enough to send with every look. */
export function encodeSeen(seen: Uint8Array): string {
  const runs: string[] = [];
  let from = 0;
  let value = 0;
  for (let i = 0; i <= seen.length; i++) {
    if (i < seen.length && (seen[i] ? 1 : 0) === value) continue;
    if (i === seen.length && !value) break;
    runs.push((i - from).toString(36));
    from = i;
    value ^= 1;
  }
  return runs.join(".");
}

/** The squares `encodeSeen` wrote; anything that does not read as runs gives none seen. */
export function decodeSeen(text: string): Uint8Array {
  const out = new Uint8Array(LAND_SQUARES * LAND_SQUARES);
  let at = 0;
  let value = 0;
  for (const run of text ? text.split(".") : []) {
    const n = Number.parseInt(run, 36);
    if (!(n >= 0) || at + n > out.length) return new Uint8Array(out.length);
    if (value) out.fill(1, at, at + n);
    at += n;
    value ^= 1;
  }
  return out;
}

/** How far round a walked square the console's picture has shown the land: two squares each way (224 pixels across). */
export const SEEN_ROUND = 2;

/**
 * The squares of the land the party has seen, one byte a square (LAND_SQUARES a side): every walked
 * square and those within SEEN_ROUND of it. `walked` holds squares as row x LAND_SQUARES + column.
 */
export function seenSquares(walked: Iterable<number>): Uint8Array {
  const out = new Uint8Array(LAND_SQUARES * LAND_SQUARES);
  for (const cell of walked) {
    const cx = cell % LAND_SQUARES;
    const cy = Math.floor(cell / LAND_SQUARES);
    for (let y = Math.max(0, cy - SEEN_ROUND); y <= Math.min(LAND_SQUARES - 1, cy + SEEN_ROUND); y++)
      for (let x = Math.max(0, cx - SEEN_ROUND); x <= Math.min(LAND_SQUARES - 1, cx + SEEN_ROUND); x++) out[y * LAND_SQUARES + x] = 1;
  }
  return out;
}
