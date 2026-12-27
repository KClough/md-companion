// The things that are awake. The game keeps them alive up to 96 pixels past the picture and gives every piece of each its
// own fixed place in the chip's list, with nine bits for the place across and none at all for one above or below the
// picture. The pieces are counted again here, by the game's own sums, as the list goes to the chip, so that each entry
// gets its whole place.
import type { Genesis } from "../../machine/src/genesis.ts";
import { s16, u16, u32 } from "../shared/bytes.ts";

/** The list goes to the chip. */
const SEND = 0x8c94;
export const LIST = 0xf000;
/** Entries in the list. */
export const ENTRIES = 80;
/** The things, one after the other, the first of them Bubsy, and the last one in use. */
export const THINGS = 0x1b1e;
export const THINGS_END = 0x2a96;
export const THING_SIZE = 0x5a;
export const LAST_THING = 0x2dca;
/** A thing's words: marks, its frame, its place on the screen and in the level, its first entry of the list, flips, type. */
export const [FRAME, NEXT_FRAME, SCREEN_X, SCREEN_Y, FIRST, FLIPS, TYPE, X, Y] = [0x02, 0x06, 0x0a, 0x0c, 0x14, 0x30, 0x32, 0x34, 0x36];
export const LIVE = 0x80;
/** The frame of a thing that is awake but not shown yet: it has no pieces. */
export const NO_FRAME = 0xe1ae;
/** In the second byte: not shown just now (it blinks). */
const BLINKS = 4;
/** What the chip's list can hold above and below: past this an entry is put away. */
const [ABOVE, BELOW] = [-31, 256];

/** Gives each piece of a frame its place, from the thing's own. Every piece of a frame has the same size, 16 or 32 pixels. */
export function pieces(
  word: (at: number) => number,
  frame: number,
  flips: number,
  x: number,
  y: number,
  give: (n: number, x: number, y: number) => void,
): void {
  const long = (at: number): number => ((word(at) & 0xff) << 16) | word(at + 2);
  const signed = (at: number): number => (word(at) << 16) >> 16;
  const last = word(frame + 0x0c) === 4 ? 15 : 31;
  const [left, down] = [(flips & 0x800) !== 0, (flips & 0x1000) !== 0];
  if (down) y += signed(frame + 8) + signed(frame + 4);
  const [across, high, count] = [long(frame + 0x0e), long(frame + 0x12), word(frame + 0x0a)];
  for (let n = 0; n < count && n < ENTRIES; n++) {
    const [dx, dy] = [signed(across + n * 2), signed(high + n * 2)];
    give(n, left ? x - last - dx : x + dx, down ? y - last - dy : y + dy);
  }
}

export class Things {
  /** Each entry's whole place, from the picture's corner, and whether it is known. */
  readonly place = new Int16Array(ENTRIES * 2);
  readonly known = new Uint8Array(ENTRIES);
  /** Entries that were not where their thing puts them. */
  astray = 0;

  constructor(machine: Genesis) {
    const { ram, rom } = machine;
    const word = (at: number): number => (at < rom.length ? u16(rom, at) : u16(ram, at & 0xffff));
    machine.onExec(SEND, () => {
      this.known.fill(0);
      this.astray = 0;
      const end = Math.min(u32(ram, LAST_THING) & 0xffff, THINGS_END - THING_SIZE);
      for (let at = THINGS; at <= end; at += THING_SIZE) {
        if ((ram[at] & LIVE) === 0 || ram[at + 1] & BLINKS) continue;
        const first = u16(ram, at + FIRST);
        const frame = u32(ram, at + FRAME) & 0xffffff;
        if (frame === 0) continue;
        pieces(word, frame, u16(ram, at + FLIPS), s16(ram, at + SCREEN_X), s16(ram, at + SCREEN_Y), (n, x, y) => {
          const entry = first + n;
          if (entry >= ENTRIES) return;
          const [listY, listX] = [u16(ram, LIST + entry * 8), u16(ram, LIST + entry * 8 + 6)];
          const right = ((x + 128) & 0xffff) === listX && (listY === 0 ? y < ABOVE || y > BELOW : y + 128 === listY);
          // An orb just made is listed for one picture without its frame's own offset.
          const orb = u16(ram, at + SCREEN_X) + 128 === listX && u16(ram, at + SCREEN_Y) + 128 === listY;
          if (!right && !orb) {
            // Another thing just made has a place in the list, but is not shown before its first turn.
            if (listY !== 0) this.astray++;
            return;
          }
          this.place[entry * 2] = x;
          this.place[entry * 2 + 1] = y;
          this.known[entry] = 1;
        });
      }
    });
  }

  /** After a load: nothing is known until the game has sent its list once. */
  forget(): void {
    this.known.fill(0);
    this.astray = 0;
  }
}
