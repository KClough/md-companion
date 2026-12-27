// The things beside the console's picture. The game keeps every thing alive up to 112 pixels past the picture's sides and
// lists its pieces for the chip, but with nine bits for the place across: what stands more than 127 pixels past an edge
// comes out at the other side. The routine that lists a thing is watched, so that each entry gets its whole place, and
// what the routine leaves out, for being too far or for want of room in the list, is listed here.
import type { Genesis } from "../../machine/src/genesis.ts";
import { s16, u16, u32 } from "../shared/bytes.ts";
import { CAMERA_X, CAMERA_Y } from "./map.ts";

/** The things' turns begin and are over; a thing (A5) is drawn. */
export const BEGIN = 0x140742;
const OVER = 0x140768;
export const DRAW = 0xf3464;
/** The list the chip gets, and where its next entry goes. Before the things come the counters. */
export const LIST = 0x2524;
export const NEXT = 0xd4;
/** Bit 1: the list is full. */
const FULL = 0xce;
/** Entries in the chip's list, and pieces listed here at most. */
export const ENTRIES = 64;
const MAX = 160;
const STEP = [0, 8, 16, 32];
/** The things, one after the other. */
export const THINGS = 0x1f84;
export const THINGS_END = LIST;
export const THING_SIZE = 0x24;
/** A thing: its number (below 0: none), its place, its entry (tile, flips, colours), its table of pictures and which of them it shows. */
export const TYPE = 0x08;
export const [X, Y, ENTRY, PICTURES, PICTURE] = [0x00, 0x04, 0x0c, 0x16, 0x23];

/** Gives each piece of a picture: its place, size and entry. `pictures` is the table, `entry` the thing's own. */
export function pieces(
  read: (at: number) => number,
  pictures: number,
  picture: number,
  x: number,
  y: number,
  entry: number,
  give: (x: number, y: number, size: number, entry: number) => void,
): void {
  const word = (at: number): number => (((read(at) << 8) | read(at + 1)) << 16) >> 16;
  const flipX = (entry & 0x800) !== 0 ? -1 : 1;
  const flipY = (entry & 0x1000) !== 0 ? -1 : 1;
  const at = pictures + picture * 32;
  const first = x + flipX * word(at);
  let across = first;
  let down = y + flipY * word(at + 2);
  let from = ((word(at + 4) & 0xff) << 16) | (word(at + 6) & 0xffff);
  for (let n = 0; n < 128; n++) {
    const a = read(from);
    if (a === 0xff) return;
    if (a === 0xfe) {
      across = first;
      from++;
      continue;
    }
    const b = read(from + 1);
    if ((a & 0x9f) !== 0x80) {
      const wide = ((b & 12) << 1) + 8;
      const high = ((b & 3) << 3) + 8;
      give(flipX < 0 ? across - wide : across, flipY < 0 ? down - high : down, b & 15, (entry + (a & 31)) & 0xffff);
    }
    across += flipX * (a & 0x40 ? -1 : 1) * STEP[b >> 6];
    down += flipY * (a & 0x20 ? -1 : 1) * STEP[(b >> 4) & 3];
    from += 2;
  }
}

export class Round {
  /** Entries of the chip's list that are the counters. */
  counters = 0;
  /** The whole place of each entry of the chip's list, from the picture's corner, and whether it is known. */
  readonly place = new Int16Array(ENTRIES * 2);
  readonly known = new Uint8Array(ENTRIES);
  /** What the list lacks: four numbers a piece, as the renderer takes them, but with places in the chapter. */
  count = 0;
  readonly entry = new Int32Array(MAX * 4);
}

export class Things {
  /** The last full round of turns, for the picture the chip shows next. */
  ready = new Round();
  private filling = new Round();
  private open = false;

  constructor(machine: Genesis) {
    const { ram, rom } = machine;
    const next = (): number => Math.max(0, (u16(ram, NEXT + 2) - LIST) >> 3);
    machine.onExec(BEGIN, () => {
      this.filling.count = 0;
      this.filling.known.fill(0);
      this.filling.counters = Math.min(ENTRIES, next());
      this.open = true;
    });
    machine.onExec(OVER, () => {
      if (!this.open) return;
      [this.ready, this.filling] = [this.filling, this.ready];
      this.open = false;
    });
    const read = (at: number): number => (at >= 0xff0000 ? ram[at & 0xffff] : at < rom.length ? rom[at] : 0xff);
    machine.onExec(DRAW, (m) => {
      const thing = m.cpu.r[13] & 0xffff;
      if (!this.open || thing > 0xffdc) return;
      const cameraX = u16(ram, CAMERA_X);
      const cameraY = u16(ram, CAMERA_Y);
      const [x, y] = [s16(ram, thing + X), s16(ram, thing + Y)];
      const near = x > cameraX - 0x80 && x <= cameraX + 0x180 && y > cameraY - 0x40 && y <= cameraY + 0x120 && (ram[FULL] & 2) === 0;
      const { filling } = this;
      let n = near ? next() : ENTRIES;
      pieces(read, u32(ram, thing + PICTURES) & 0xffffff, ram[thing + PICTURE], x, y, u16(ram, thing + ENTRY), (px, py, size, entry) => {
        if (n < ENTRIES) {
          filling.place.set([px - cameraX, py - cameraY], n * 2);
          filling.known[n++] = 1;
        } else if (filling.count < MAX) filling.entry.set([px, py, size, entry], filling.count++ * 4);
      });
    });
  }

  /** After a load: nothing is known until the game has listed once. */
  forget(): void {
    this.ready.count = 0;
    this.ready.known.fill(0);
    this.ready.counters = 0;
    this.open = false;
  }
}
