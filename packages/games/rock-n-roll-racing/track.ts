// The whole track as the game holds it in work RAM: two layers of 96 by 114 blocks, four tiles each, that name rows of
// tiles in the cartridge (or, where a mine, oil, money or a repair kit lies, in work RAM).
import { u16, u32 } from "../shared/bytes.ts";

const ACROSS = 96;
export const TILES_ACROSS = ACROSS * 4;
/** The map has one row more, which the game never draws ($A28A). */
export const TILES_DOWN = 114;
/**
 * The planet's own list of blocks (a pointer); four of them are the bare ground the game draws past the ends of the track
 * ($A284). Which two it takes hangs on a row it looked up before for something else; here they lie in order.
 */
const BLOCKS = 0x0450;
const BARE = 4;
/** The layer in front, and the ground. */
const LAYERS = [0x0458, 0x5a98];
/** Where the cartridge's rows of four tiles begin (a pointer). */
const ROWS = 0x0454;
const OWN_ROWS = 0xb0d8;
const OWN = 0x4000;
const LIES = 0x8000;
/** The first of eight tiles, two for each thing that lies about ($F07E): oil, a mine, money, a repair kit. */
const THINGS = 0x3f7;
export const KINDS = ["oil", "mine", "cash", "fix"] as const;
export type Kind = (typeof KINDS)[number];

/** What the game would put in its plane at a tile of the track, as its own drawing does ($A36A). */
export function tileAt(rom: Uint8Array, ram: Uint8Array, layer: number, x: number, y: number): number {
  const tiles = u32(ram, ROWS) & 0xffffff;
  if (x < 0 || y < 0 || x >= TILES_ACROSS || y >= TILES_DOWN)
    return u16(rom, tiles + (u16(rom, (u32(ram, BLOCKS) & 0xffffff) + BARE + (y & 3) * 2) & 0x7ff8) + (x & 3) * 2);
  const block = u16(ram, LAYERS[layer] + (y * ACROSS + (x >> 2)) * 2);
  const at = (block & 0x3ff8) + (x & 3) * 2;
  return block & OWN ? u16(ram, OWN_ROWS + at) : u16(rom, tiles + at);
}

export interface Thing {
  kind: Kind;
  /** Its middle in pixels of the track's picture. */
  x: number;
  y: number;
}
const kindOf = (tile: number): number => (tile & LIES ? (tile & 0x7ff) - THINGS : -1);

/** Everything lying on the track. */
export function things(ram: Uint8Array): Thing[] {
  const out: Thing[] = [];
  for (let i = 0; i < ACROSS * TILES_DOWN; i++) {
    const block = u16(ram, LAYERS[1] + i * 2);
    if (!(block & OWN)) continue;
    for (let k = 0; k < 4; k++) {
      const kind = kindOf(u16(ram, OWN_ROWS + (block & 0x3ff8) + k * 2));
      // Two tiles each; the left one stands for both.
      if (kind >= 0 && kind < 8 && !(kind & 1))
        out.push({ kind: KINDS[kind >> 1], x: ((i % ACROSS) * 4 + k + 1) * 8, y: Math.floor(i / ACROSS) * 8 + 4 });
    }
  }
  return out;
}

/** The same tile without what lies on it: the ground two tiles to the left. */
export function groundAt(rom: Uint8Array, ram: Uint8Array, layer: number, x: number, y: number): number {
  for (let at = x; at >= 0; at -= 2) {
    const tile = tileAt(rom, ram, layer, at, y);
    const kind = layer === 1 ? kindOf(tile) : -1;
    if (kind < 0 || kind > 7) return tile;
  }
  return 0;
}
