// The layers of a stage as the game keeps them in work RAM ($8CEC draws from the same records). A stage is made of
// regions: a rectangle of the stage's world, the plane it is drawn on, the map it shows and how that map scrolls.
// Other regions draw nothing and only set the scroll of a band of lines.
import { MAPS, REGIONS, REGION_COUNT, s16, word } from "./facts.ts";

const REGION = 64;
const MAX = 32;
/** Bits of a region's flags: drawn as the camera goes sideways or up and down; its rows drawn whole, 64 cells that go round. */
const DRAWN = 6;
const WHOLE_ROWS = 0x20;

/** What the planes hold where no region is drawn. */
export const NOTHING = 0x7ff;

export interface Region {
  plane: number;
  /** The place on the console's picture, in pixels. */
  left: number;
  top: number;
  right: number;
  bottom: number;
  /** Its first column of the plane. */
  column: number;
  /** The map's pixel at the picture's top-left corner. */
  x: number;
  y: number;
  wholeRows: boolean;
  /** Blocks after which the map goes round, less one. */
  roundX: number;
  roundY: number;
  /** The map: its header in the cartridge or in work RAM, and its first tile. */
  map: number;
  tiles: number;
}

const blank = (): Region => ({
  plane: 0,
  left: 0,
  top: 0,
  right: 0,
  bottom: 0,
  column: 0,
  x: 0,
  y: 0,
  wholeRows: false,
  roundX: 0,
  roundY: 0,
  map: 0,
  tiles: 0,
});

export class Layers {
  /** The regions that draw, in the game's order: a later one is drawn over an earlier one. */
  readonly regions: Region[] = Array.from({ length: MAX }, blank);
  count = 0;
  /** The world's pixel at the picture's left edge. */
  cameraX = 0;
  private readonly ram: Uint8Array;
  private readonly rom: Uint8Array;

  constructor(ram: Uint8Array, rom: Uint8Array) {
    this.ram = ram;
    this.rom = rom;
  }

  private word(at: number): number {
    return (at & 0xffffff) >= 0xff0000 ? word(this.ram, at) : at + 1 < this.rom.length ? (this.rom[at] << 8) | this.rom[at + 1] : 0;
  }

  private long(at: number): number {
    return ((this.word(at) << 16) | this.word(at + 2)) & 0xffffff;
  }

  read(): boolean {
    const { ram } = this;
    const n = word(ram, REGION_COUNT);
    this.count = 0;
    if (n < 1 || n > MAX) return false;
    this.cameraX = s16(word(ram, REGIONS)) - s16(word(ram, REGIONS + 0x1a));
    for (let i = 0, at = REGIONS; i < n; i++, at += REGION) {
      const flags = ram[at + 0x32];
      if ((flags & DRAWN) === 0) continue;
      const maps = MAPS + word(ram, at + 0x2e) * 8;
      const map = this.long(0xff0000 + maps);
      const place = this.long(0xff0000 + maps + 4);
      if (map === 0 || place === 0) continue;
      const r = this.regions[this.count++];
      r.plane = word(ram, at + 0x30) === 0 ? 0 : 1;
      r.left = s16(word(ram, at + 0x1a));
      r.top = s16(word(ram, at + 0x1c));
      r.right = r.left + word(ram, at + 4);
      r.bottom = r.top + word(ram, at + 6);
      r.column = word(ram, at) >> 3;
      r.x = s16(word(ram, at + 0x10)) - r.left;
      r.y = s16(word(ram, at + 0x16)) - r.top;
      r.wholeRows = (flags & WHOLE_ROWS) !== 0;
      r.roundX = word(ram, at + 0x34);
      r.roundY = word(ram, at + 0x36);
      r.map = map;
      r.tiles = this.word(place + 2) >> 5;
    }
    return this.count > 0;
  }

  /** The region shown on a plane at a pixel of the console's picture, or beside it. */
  at(plane: number, x: number, y: number): Region | null {
    for (let i = this.count - 1; i >= 0; i--) {
      const r = this.regions[i];
      if (r.plane === plane && y >= r.top && y < r.bottom && x >= r.left && x < r.right) return r;
    }
    return null;
  }

  /** The chip's entry for a cell of a region's map, as the game's drawer makes it. */
  entry(r: Region, x: number, y: number): number {
    const bx = (x >> 2) & r.roundX;
    const by = (y >> 2) & r.roundY;
    const inside = by <= this.word(r.map + 2) && bx <= this.word(r.map);
    const block = inside ? this.word(this.long(r.map + 0xc + by * 4) + bx * 2) : this.word(r.map + 4);
    return (this.word(this.long(r.map + 8) + block * 32 + (y & 3) * 8 + (x & 3) * 2) + r.tiles) & 0xffff;
  }
}
