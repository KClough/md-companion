import type { Genesis } from "../../machine/src/genesis.ts";
import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import { readGameStyle, type GameStyleFacts, type GameStyleView } from "../shared/gamestyle.ts";
import { u16 } from "../shared/bytes.ts";
import { ROM_SIZE } from "./builds.ts";
import { watchBlocks } from "./journey.ts";

export const CENTY_STYLE: GameStyleFacts = {
  fontTile: 0x40,
  lastCode: 26,
  charOf: (c) => String.fromCharCode(c + 64),
  textColour: 15,
  backColour: 14,
  shadowColours: [8, 13],
  frameTiles: [0xc0, 0x1a, 0x8c0, 0xc2, 0x20, 0x8c2, 0xd3, 0xd5, 0x8d3],
  frameLine: 2,
  accents: { vine: [2, 12] },
};
// The menu's alphabet and the vine frame are in one packed block of the cartridge, which unpacks to the start
// of video memory; the window's colours are palette 5 of the table at $FF000.
const BLOCK_AT = 0xf3000;
const BLOCK_SIZE = 0x2e00;
const PALETTE_AT = 0xff000 + 4 * 32;

/** The game's packing ($36424): LZSS with a 4 KiB window that starts out filled with set bytes. */
export function unpack(rom: Uint8Array, at: number, size: number): Uint8Array {
  const window = new Uint8Array(4096);
  for (let i = 0; i < 256 * 13; i++) window[i] = i / 13;
  for (let i = 0; i < 256; i++) {
    window[0xd00 + i] = i;
    window[0xe00 + i] = 255 - i;
  }
  window.fill(0x20, 0xf80, 0xfee);
  const out = new Uint8Array(size);
  let n = 0;
  let to = 0xfee;
  const put = (byte: number) => {
    out[n++] = byte;
    window[to] = byte;
    to = (to + 1) & 0xfff;
  };
  while (n < size && at < rom.length) {
    let flags = rom[at++]!;
    for (let bit = 0; bit < 8 && n < size; bit++, flags >>= 1) {
      if (flags & 1) {
        put(rom[at++]!);
        continue;
      }
      const low = rom[at++]!;
      const high = rom[at++]!;
      let from = low | ((high & 0xf0) << 4);
      for (let count = (high & 15) + 3; count && n < size; count--, from = (from + 1) & 0xfff) put(window[from]!);
    }
  }
  return out;
}

/** The menu window's look, straight from the cartridge; null when this one holds something else there. */
export function readCentyStyle(rom: Uint8Array): GameStyleView | null {
  if (rom.length < ROM_SIZE) return null;
  // The unpacked size, the second of the block's two little-endian longs.
  if (u16(rom, BLOCK_AT + 4) !== BLOCK_SIZE >> 8 || u16(rom, BLOCK_AT + 6)) return null;
  const vram = new Uint8Array(0x10000);
  vram.set(unpack(rom, BLOCK_AT + 8, BLOCK_SIZE));
  const cram = new Uint16Array(64);
  // The table's words hold green, red and blue from the top; colour memory wants blue, green, red.
  for (let i = 1; i < 16; i++) {
    const w = u16(rom, PALETTE_AT + 2 * i);
    cram[32 + i] = (((w >> 8) & 7) << 1) | (((w >> 13) & 7) << 5) | (((w >> 3) & 7) << 9);
  }
  if (cram[46] !== 0x442 || cram[47] !== 0xeee) return null;
  return readGameStyle(CENTY_STYLE, { vram, cram, reg: new Uint8Array(0) });
}
function windowOpen(vram: Uint8Array) {
  return u16(vram, 0x2a80) === 0xc0c2 && u16(vram, 0x2d00) === 0xc0d3;
}
export function watch(machine: Genesis, feed: WatchFeed): GameWatch {
  let previous = "";
  const blocks = watchBlocks(machine, feed);
  return {
    reset() {
      previous = "";
      blocks.reset();
    },
    afterFrame() {
      if (feed.holding) return;
      blocks.afterFrame();
      const r = machine.ram;
      const menu = !u16(r, 0xac00) && windowOpen(machine.vdp.vram);
      // Behind a door the screen is black while the new area is set up: nothing is shown then (journey.ts).
      const lit = machine.vdp.cram.some((colour) => colour !== 0);
      const key = [
        menu,
        lit,
        u16(r, 0xfe72),
        u16(r, 0xfe74),
        menu ? u16(r, 0xb648) : -1,
        menu ? u16(r, 0xb646) : -1,
        menu ? u16(r, 0xb64e) : -1,
      ].join();
      if (previous === key) return;
      previous = key;
      feed.push("panel_refresh", { animals: menu ? "1" : "0", lit: lit ? "1" : "0" });
    },
  };
}
