// A level as the game keeps it: a plan in work RAM, one word for every 32 x 32 pixel block, and a table of blocks in the
// cartridge, sixteen of the chip's entries each. Switches and other moving parts change the plan itself, so what is read
// here is always the level as it is now. The hub goes round: its plan is a ring.
import { u16, u32 } from "../shared/bytes.ts";

/** The plan's memory, up to the copy of plane A. */
const PLAN = 0x7000;
const PLAN_END = 0xd000;
const BLOCKS = 0x1b06;
/** Each kind of place has a record in the cartridge, which names its map; the map says where its blocks are. */
const PLACES = 0x2b31c;
const PLACE_SIZE = 0x10a;
const MAP = 0x82;
/** Blocks in a row of the plan, and rows. */
const ACROSS = 0x1b12;
const DOWN = 0x1b14;
/** The last rows are a store of blocks that switches and doors swap in. Nobody sees them there. */
const STORE = 6;
/** Not 0 where the plan goes round. */
const RING = 0x33b4;

/** Which kind of place this is, and which of its kind. */
export const WORLD = 0x396;
export const FLOOR = 0x3a8;
/** 3 in the east wing, 0 in the west. */
export const WING = 0x362;
export const HUB = 6;
export const [MUSIC, FLIGHT, BOSS] = [7, 10, 12];
/** The small games: the pond, the pipes, under water. */
export const [POND, PIPES, WATER] = [13, 14, 15];

export const CAMERA_X = 0x31f6;
export const CAMERA_Y = 0x31f8;
/** The camera's least and greatest place across. */
export const LEAST_X = 0x1afc;
export const MOST_X = 0x1afa;

/** Code of the checked cartridge: the plan's reader, the drawing of a thing, the making of one, the list sent to the chip, the item button, the zones. */
const CODE: readonly (readonly [number, readonly number[]])[] = [
  [0x13df8, [0xd7f9, 0x00ff, 0x1b06]],
  [0x37a8, [0x23c2, 0x00ff, 0x1b0e]],
  [0xdfc8, [0x4e56, 0xfffa, 0x48e7]],
  [0xde70, [0x4e56, 0xffe8, 0x48e7]],
  [0xe55a, [0x48e7, 0x3c18, 0x342f]],
  [0x8c94, [0x20bc, 0x9402, 0x9300]],
  [0x9a5e, [0x2679, 0x00ff, 0x2dc6]],
  [0x14f1e, [0x5279, 0x00ff, 0x041c]],
  [0x5cc0, [0x302c, 0x0008]],
  [0x1b7d0, [1, 25, 10, 5]],
];

/** False for a copy whose code lies elsewhere or was changed there. */
export function sameCode(rom: Uint8Array): boolean {
  return rom.length >= 0x200000 && CODE.every(([at, words]) => words.every((w, i) => u16(rom, at + i * 2) === w));
}

export class Ground {
  /** The level's size in cells of 8 pixels, without the store. */
  width = 0;
  height = 0;
  ring = false;
  private across = 0;
  /** Its blocks in the cartridge: another level, or the page of scores, has others. */
  private blocks = 0;
  private readonly ram: Uint8Array;
  private readonly rom: Uint8Array;

  constructor(ram: Uint8Array, rom: Uint8Array) {
    this.ram = ram;
    this.rom = rom;
  }

  /** Reads the plan's size. False when no level is there. */
  read(): boolean {
    const { ram, rom } = this;
    const world = u16(ram, WORLD);
    this.across = u16(ram, ACROSS);
    const down = u16(ram, DOWN);
    this.blocks = u32(ram, BLOCKS);
    this.ring = u16(ram, RING) !== 0;
    this.width = this.across * 4;
    this.height = (down - STORE) * 4;
    if (world < HUB || world > WATER || this.across === 0 || down <= STORE || PLAN + this.across * down * 2 > PLAN_END) return false;
    // The title, the cards and the pages of scores have a map of their own, under the last level's number.
    const map = u32(rom, PLACES + world * PLACE_SIZE + MAP);
    return this.blocks === map + u32(rom, map + 4);
  }

  /** False once another plan has taken this one's place. */
  same(): boolean {
    return u32(this.ram, BLOCKS) === this.blocks && u16(this.ram, ACROSS) === this.across;
  }

  /** The chip's entry for a cell of the plan. */
  entry(x: number, y: number): number {
    if (this.ring) x = ((x % this.width) + this.width) % this.width;
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return 0;
    const block = u16(this.ram, PLAN + ((y >> 2) * this.across + (x >> 2)) * 2);
    return u16(this.rom, this.blocks + block * 32 + ((y & 3) * 4 + (x & 3)) * 2);
  }
}

/** A part of the level where Up does something, or in the plane levels flying in, in cells of 8 pixels. */
export interface Zone {
  left: number;
  top: number;
  right: number;
  bottom: number;
  /** 1 a switch, 2 and 5 a way to another part of the level, 3 a way into a level, 4 a small game. */
  kind: number;
  /** Where a way leads, by how far the game is on. */
  to: readonly [number, number];
}
export const [SWITCH, WAY, ENTRANCE, GAME, SHAFT] = [1, 2, 3, 4, 5];
const ZONES = 0x19aa;
const ZONE_SIZE = 22;
/** 0 to 2: how hard the game is, from the floor chosen first. A way can lead elsewhere on each. */
const HARD = 0x199e;

const read = new WeakMap<Uint8Array, { from: number; hard: number; zones: Zone[] }>();

/** The level's zones, from its list in the cartridge. */
export function zones(ram: Uint8Array, rom: Uint8Array): readonly Zone[] {
  const from = u32(ram, ZONES);
  const hard = Math.min(2, u16(ram, HARD));
  const known = read.get(ram);
  if (known && known.from === from && known.hard === hard) return known.zones;
  const out: Zone[] = [];
  for (let at = from; from !== 0 && at + ZONE_SIZE <= rom.length && out.length < 64 && u16(rom, at + 8) !== 0; at += ZONE_SIZE) {
    const word = (n: number): number => u16(rom, at + n * 2);
    // The high bit says which way Bubsy faces after it.
    const to = [word(5 + hard * 2) & 0x7fff, word(6 + hard * 2) & 0x7fff] as const;
    out.push({ left: word(0), top: word(1), right: word(2), bottom: word(3), kind: word(4), to });
  }
  read.set(ram, { from, hard, zones: out });
  return out;
}
