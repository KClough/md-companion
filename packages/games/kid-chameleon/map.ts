// The level's picture for the Map page: all of it in the game's own art, from the plan the widescreen draws its sides
// with. Built again when a block breaks. Kid's place and the console's picture come with each look at work RAM.
import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { artMapWatch } from "../shared/artmap.ts";
import { s16, u16, u32 } from "../shared/bytes.ts";
import {
  blankPattern,
  CAMERA_X,
  CAMERA_Y,
  GAME_MODE,
  HEIGHT_BLOCKS,
  LAYOUT,
  layoutEntry,
  LEVEL,
  levelReady,
  MODE_PLAY,
  WIDTH_BLOCKS,
} from "./wideview.ts";

export { LEVEL };
export const KID_X = 0xfa2c;
export const KID_Y = 0xfa2e;
/** Set from the flag's tally on: its hologram covers the level. */
const FAR_STILL = 0xfb4a;
const PAUSED = 0xfad0;

/** The level's size in pixels, or null when none is in memory. */
export function levelSize(r: Uint8Array): [number, number] | null {
  const w = u16(r, WIDTH_BLOCKS),
    h = u16(r, HEIGHT_BLOCKS);
  if (u16(r, GAME_MODE) !== MODE_PLAY || !w || !h || LAYOUT + w * h * 2 > r.length) return null;
  return [w * 16, h * 16];
}

export interface Whereabouts {
  level: number;
  size: [number, number];
  kid: { x: number; y: number };
  /** The console's picture. */
  screen: { x: number; y: number };
}
export function whereabouts(r: Uint8Array): Whereabouts | null {
  const size = levelSize(r);
  if (!size) return null;
  return {
    level: u16(r, LEVEL),
    size,
    kid: { x: u16(r, KID_X), y: u16(r, KID_Y) },
    screen: { x: s16(r, CAMERA_X), y: s16(r, CAMERA_Y) },
  };
}

/** Which level a picture is of, from its key. */
export const pictureLevel = (areaKey: string): number => Number(/^kid (\d+) /.exec(areaKey)?.[1] ?? -1);

/** Ghost blocks: a list of rows of them, each with its first block, how many and whether they stand one under the other. */
const GHOSTS = 0xf8da;
const GHOST = [0xe3, 0x04];

/** The memory with every ghost block there: they come and go by themselves, and the map shows them all. */
function steady(r: Uint8Array): Uint8Array {
  const copy = r.slice();
  const from = u32(r, GHOSTS) & 0xffff;
  const count = u16(r, GHOSTS - 2);
  if (from < 0x3b24 || from + count * 16 > 0x43bc) return copy;
  for (let entry = from, n = 0; n < count; n++, entry += 16) {
    const step = r[entry + 15] ? 2 * u16(r, WIDTH_BLOCKS) : 2;
    for (let i = 0, at = u16(r, entry + 8); i < r[entry + 14] && at >= LAYOUT; i++, at += step) copy.set(GHOST, at);
  }
  return copy;
}

/** A block in the middle of its bounce has the number of the ground behind it, and some blocks turn without end. */
const moves = (high: number): boolean => (high & 0xf0) === 0x60 || high === 0x8d;

function areaKey(r: Uint8Array): string {
  const end = Math.min(r.length, LAYOUT + 2 * u16(r, WIDTH_BLOCKS) * u16(r, HEIGHT_BLOCKS));
  let hash = 0;
  for (let i = LAYOUT; i < end; i += 2) if (!moves(r[i])) hash = (Math.imul(hash, 31) + r[i] * 256 + r[i + 1] + i) | 0;
  return `kid ${u16(r, LEVEL)} ${hash}`;
}

/** Colours the ground keeps: the others glow, or flash when Kid is hurt. */
const KEPT = Array.from({ length: 32 }, (_, i) => i).filter((i) => i < 7 || i > 10);

export function watch(machine: Genesis, feed: WatchFeed): GameWatch {
  // The far picture moves at speeds of its own: the map has the ground on the backdrop colour. The other plane must point
  // at a transparent pattern, and pattern 0 holds other data.
  let blank = 0;
  let key = "";
  let asked = 0;
  let still: Uint8Array = machine.ram;
  return artMapWatch(
    {
      areaSize: (_rom, ram) => levelSize(ram),
      areaKey(_rom, ram) {
        if (asked++ % 16 === 0 || !key.startsWith(`kid ${u16(ram, LEVEL)} `)) {
          still = steady(ram);
          key = areaKey(still);
        }
        return key;
      },
      // The pause is dim. The page keeps the picture it has.
      inPlay: (m) => levelReady(m) && !m.ram[FAR_STILL] && !m.ram[PAUSED] && !!levelSize(m.ram),
      prepare(m) {
        blank = blankPattern(m.vdp.vram);
        return true;
      },
      settleSum: (cram) => KEPT.reduce((sum, i) => sum + ((cram[i] >> 1) & 7) + ((cram[i] >> 5) & 7) + ((cram[i] >> 9) & 7), 0),
      cell: (rom, _ram, layer, x, y) => (layer === 0 && layoutEntry(rom, still, x, y)) || blank,
    },
    { rowsPerFrame: 12 },
  )(machine, feed);
}
