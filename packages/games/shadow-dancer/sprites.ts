// The things beside the console's picture. The game keeps a thing alive for a while past its picture, but lists
// sprites only for what is close to it. Here its builder ($B658 in the checked cartridge) is watched: what it leaves
// out for being too far to a side is listed too, and a piece whose place does not fit the chip's nine bits gets its
// whole place. The status display has a builder of its own ($B794), so its pieces are known one by one.
import type { Genesis } from "../../machine/src/genesis.ts";
import { long, s16, word } from "./map.ts";
import { Resting } from "./resting.ts";
import { TileBank } from "./tiles.ts";

const WIDTH = 320;

/** The list is begun, a thing is asked for, a piece has its place, and the status display's piece count is known. */
const BEGIN = 0xb018;
const BEGIN_STAGE = 0xad76;
const THING = 0xb658;
const PIECE = 0xb73c;
const PIECE_WIDE = 0xb780;
const DISPLAY = 0xb7ba;
/** The list goes to the chip. */
const SENT = 0x13a8a;
/** Pieces listed so far. */
const COUNT = 0x1016;
const MAX = 160;
/** Bytes between a picture's first byte and its pieces, by two bits of that byte. */
const SKIP = 0xb654;
/** A thing whose number of pieces is in the thing. */
const COUNTED = 0x74;

/** The code this was read from, so that nothing is asked of another cartridge. */
const CODE: readonly (readonly [number, number])[] = [
  [BEGIN, 0x429a429a],
  [THING, 0x10280001],
  [PIECE, 0x024301ff],
  [PIECE_WIDE, 0x024301ff],
  [DISPLAY, 0x534133c0],
  [BEGIN_STAGE, 0x4a3900ff],
  [SENT, 0x36bc9340],
  [0x113d6, 0x41f900ff],
  [0x12238, 0x08eb0001],
  [0xe9be, 0x42401028],
  [0x11498, 0x48e71040],
  [0x11608, 0x78404a2b],
];
export const sameCode = (rom: Uint8Array): boolean => rom.length >= 0x80000 && CODE.every(([at, code]) => long(rom, at) === code);

/** Things thrown, then everybody else. */
const NEAR_THINGS = 0x1178;
const THINGS = 0x1500;
const LAST_THING = 0x1c80;
const THING_SIZE = 0x78;

/** How many pieces the status display has: it is listed first, part by part ($AD76). */
export function displayPieces(rom: Uint8Array, ram: Uint8Array): number {
  const parts = [0x1092, 0x107c];
  if (ram[0xd0c]) parts.push(0x1066);
  if (word(ram, 0xcc8) !== 4) parts.push(0x10a8);
  if (!ram[0x1026]) {
    parts.push(0x10d4);
    if (!ram[0x1042]) parts.push(0x10ea);
  }
  if (ram[0x13e4] && (ram[0x1026] || !ram[0x1042])) parts.push(0x10be);
  let count = 0;
  for (const part of parts) {
    const pictures = long(ram, part + 0xc) & 0xffffff;
    if (ram[part + 1] & 0x10 || pictures < 0x200 || pictures + 512 >= rom.length) continue;
    count += word(rom, pictures + s16(word(rom, pictures + ram[part + 0x10] * 2)));
  }
  return Math.min(80, count);
}

class List {
  /** The game's own pieces: the whole place across, as the chip counts; 1 in `display` for the status display's. */
  readonly across = new Int16Array(80);
  readonly display = new Uint8Array(80);
  /** What it left out. */
  count = 0;
  readonly entries = new Int16Array(MAX * 4);
  clear(): void {
    this.count = 0;
    this.across.fill(0);
    this.display.fill(0);
  }
}

export class Pieces {
  private making = new List();
  /** The list that belongs to the picture being shown. */
  shown = new List();
  /** Pixels wanted beside the console's picture. */
  left = 0;
  right = 0;
  private readonly resting: Resting;
  readonly tiles: TileBank;
  private readonly rom: Uint8Array;
  private readonly ram: Uint8Array;

  constructor(machine: Genesis) {
    this.rom = machine.rom;
    this.ram = machine.ram;
    this.resting = new Resting(machine);
    this.tiles = new TileBank(machine.rom);
    const { ram, cpu } = machine;
    const begin = (): void => {
      if (word(ram, COUNT) === 0) this.making.clear();
    };
    machine.onExec(BEGIN, begin);
    machine.onExec(BEGIN_STAGE, begin);
    machine.onExec(THING, () => this.leftOut(ram, cpu.r[8] & 0xffff));
    const piece = (): void => {
      // D2 is the number of the next piece, D3 this one's place.
      const n = (cpu.r[2] & 0xff) - 1;
      if (n >= 0 && n < 80) this.making.across[n] = s16(cpu.r[3]);
    };
    machine.onExec(PIECE, piece);
    machine.onExec(PIECE_WIDE, piece);
    machine.onExec(DISPLAY, () => {
      const from = cpu.r[3] & 0xffff;
      this.making.display.fill(1, from, from + (cpu.r[1] & 0xffff));
    });
    machine.onExec(SENT, () => {
      const { making, shown } = this;
      shown.count = making.count;
      shown.entries.set(making.entries);
      shown.across.set(making.across);
      shown.display.set(making.display);
      if (this.left + this.right > 0)
        this.resting.draw(-this.left - 64, WIDTH + this.right + 64, (thing, x, y) => this.add(shown, thing, 0, x, y, false));
    });
  }

  /** After a jump to a saved moment, a rewind above all, the list about to be sent is made again from work RAM. */
  forget(): void {
    const { making, ram } = this;
    making.clear();
    this.shown.clear();
    this.resting.forget();
    making.display.fill(1, 0, displayPieces(this.rom, ram));
    for (let thing = NEAR_THINGS; thing <= LAST_THING; thing += THING_SIZE) {
      if (thing === NEAR_THINGS + 4 * THING_SIZE) thing = THINGS;
      if (ram[thing] && ram[thing + 1] & 1) this.leftOut(ram, thing);
    }
  }

  private leftOut(ram: Uint8Array, thing: number): void {
    const flags = ram[thing + 1];
    // $80 and $20: too far; $10: not to be seen.
    if (!(flags & 0xa0) || flags & 0x10) return;
    this.add(this.making, ram, thing, s16(word(ram, thing + 0x24)), s16(word(ram, thing + 0x26)), true);
  }

  /** The builder's own sums for a thing at a place as the chip counts. */
  private add(list: List, ram: Uint8Array, thing: number, x: number, y: number, started: boolean): void {
    const { rom } = this;
    const flags = ram[thing + 1];
    const pictures = long(ram, thing + 0xc) & 0xffffff;
    if (ram[thing + 0x10] === 0xfd) return;
    if (pictures < 0x200 || pictures >= rom.length || y < 0x20 || y > 0x1c0) return;
    let at = pictures + s16(word(rom, pictures + ram[thing + 0x10] * 2));
    const first = rom[at];
    let pieces = first & 0x1f;
    if (ram[thing] === COUNTED && ram[thing + 0x54]) pieces = ram[thing + 0x54];
    at += rom[SKIP + ((first >> 5) & 3)];
    const mirrored = (flags & 0x40) !== 0;
    const turned = ((ram[thing + 6] & 7) << 13) | (mirrored ? 0x800 : 0);
    const moved = this.tiles.move(ram, thing, started);
    if (moved === null) return;
    const s8 = (v: number): number => (v << 24) >> 24;
    for (; pieces > 0 && list.count < MAX && at + 8 <= rom.length; pieces--) {
      let dx = 0;
      let dy = 0;
      if (first & 0x80) {
        dx = s16(word(rom, at));
        dy = s16(word(rom, at + 2));
        at += 4;
      } else {
        dx = s8(rom[at]);
        dy = s8(rom[at + 1]);
        at += 2;
      }
      const size = rom[at];
      if (mirrored) dx = -(dx + ((size & 0xc) << 1) + 8);
      const look = ((word(rom, at + 2) ^ turned) + word(ram, thing + 0x14)) & 0xffff;
      // A size of $100 more says that the tile is in the bank.
      list.entries.set([x + dx - 128, y + dy - 128, moved ? size | 0x100 : size, look + moved], list.count++ * 4);
      at += 4;
    }
  }
}
