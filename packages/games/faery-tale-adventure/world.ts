// The Faery Tale Adventure: the whole world as the cartridge holds it, and its pictures at any size.
//
// The world is 32768 x 32768 pixels: 128 x 128 squares of 256 x 256, each a number in a map (four
// maps of 128 x 32, one a pair of regions). Everything under a roof or underground is a fifth map of
// the same width below it, 32 squares high. A square is 16 x 8 blocks of 16 x 32 pixels, a block is 8
// tiles. Which blocks and tiles a number means depends on the region: a file table names them.
//
// `packWorld` takes what is needed out of the cartridge once (about 240 KB), so that a panel on
// another page can draw from it with no cartridge at hand. Pure.
import { u16, u32 } from "../shared/bytes.ts";
import { packed } from "../shared/sheet.ts";

/** Pixels along a square, squares along the world, and the rows of squares: 128 outside, then 32 inside. */
export const SQUARE = 256;
export const ACROSS = 128;
export const OUTSIDE_ROWS = 128;
export const ROWS = 160;
/** The first pixel row of the map of what is under a roof. */
export const INSIDE_Y = OUTSIDE_ROWS * SQUARE;

const FILES = 0x1ac92;
const CHARSETS = 0x1acf6;
const CHARSET_TABLE = 0x1ad18;
const CHARSET_COUNT = 11;
const BLOCKS = 0x1e742;
const BANKS = 18;
const BANK_BYTES = 0x300;
const SQUARE_TABLES = [0x21d58, 0x21f5c];
const SQUARES = 256;
const SQUARE_BLOCKS = 128;
const MAPS = 0x30568;
const MAP_BYTES = 0x1000;
const MAP_COUNT = 5;
const TILES = 0x385b4;
/** The first tile number the regions' tiles go to in the console's video memory. */
const FIRST_TILE = 32;
const PALETTE = 0x13b88;
const REGIONS = 10;
/** Palettes and region records together, then the maps, the squares, the blocks and the tiles. */
const HEAD = 64 + REGIONS * 8 + CHARSET_COUNT * 6 + REGIONS * 3;
const AT_MAPS = HEAD + (HEAD & 1);
const AT_SQUARES = AT_MAPS + MAP_COUNT * MAP_BYTES;
const AT_BLOCKS = AT_SQUARES + 2 * SQUARES * SQUARE_BLOCKS;
/** After the blocks, what the pages need beside the map: the places' table, the doors, the letters and the menu's pictures. */
const PLACES = 0x1c7c0;
const PLACE_BYTES = 0xca;
const DOORS = 0x1b0ca;
const DOOR_COUNT = 83;
const LETTERS = 0x12ac2;
const LETTER_BYTES = 90 * 8;
const ICON_TABLE = 0x1a998;
const ICON_TABLE_BYTES = 0x2e2;
const ICON_TILES = 0x13dc8;
const ICON_TILE_COUNT = 274;
const ICON_PALETTE = 0x13be8;
export const AT_PLACES = AT_BLOCKS + BANKS * BANK_BYTES;
export const AT_DOORS = AT_PLACES + PLACE_BYTES;
export const AT_LETTERS = AT_DOORS + DOOR_COUNT * 10;
const AT_ICONS = AT_LETTERS + LETTER_BYTES;
const AT_ICON_TILES = AT_ICONS + 32 + ICON_TABLE_BYTES;
const AT_TILES = AT_ICON_TILES + ICON_TILE_COUNT * 32;

/** Outside and inside, the bytes a square's number is looked up in: from, to, and which place. */
export const OUTSIDE_PLACES = 0;
export const INSIDE_PLACES = 0x58;

/** Tiles as the cartridge keeps them, one after another: four ways of writing the 32 bytes, told by the first byte. */
export function unpackTiles(rom: Uint8Array, at: number, count: number): Uint8Array {
  const out = new Uint8Array(count * 32);
  for (let t = 0; t < count; t++) {
    const to = t * 32;
    const kind = rom[at];
    if (kind === 0xff) {
      out.set(rom.subarray(at + 1, at + 33), to);
      at += 33;
    } else if (kind === 0xaa) {
      // Two colours, a bit a pixel.
      const two = [rom[at + 1] >> 4, rom[at + 1] & 15];
      for (let p = 0; p < 64; p += 2) {
        const bits = rom[at + 2 + (p >> 3)] >> (6 - (p & 6));
        out[to + (p >> 1)] = (two[(bits >> 1) & 1] << 4) | two[bits & 1];
      }
      at += 10;
    } else if (kind === 0x11) {
      // Runs: a nibble says how many follow, or how many times the next colour stands.
      const end = at + rom[at + 1];
      let n = (at + 2) * 2;
      const nibble = () => (rom[n >> 1] >> (n++ & 1 ? 0 : 4)) & 15;
      let p = 0;
      const put = (colour: number) => {
        if (p < 64) out[to + (p >> 1)] |= p & 1 ? colour : colour << 4;
        p++;
      };
      while (p < 64 && n >> 1 < end) {
        const head = nibble();
        if (head & 8) {
          const colour = nibble();
          for (let k = 16 - head + 1; k > 0; k--) put(colour);
        } else for (let k = head + 1; k > 0; k--) put(nibble());
      }
      at = end;
    } else {
      // Four colours, two bits a pixel, the last pixel of a byte first.
      const four = [rom[at] >> 4, rom[at] & 15, rom[at + 1] >> 4, rom[at + 1] & 15];
      for (let k = 0; k < 16; k++) {
        const b = rom[at + 2 + k];
        out[to + k * 2] = (four[(b >> 6) & 3] << 4) | four[(b >> 4) & 3];
        out[to + k * 2 + 1] = (four[(b >> 2) & 3] << 4) | four[b & 3];
      }
      at += 18;
    }
  }
  return out;
}

/** What the maps are drawn from, out of the cartridge. */
export function packWorld(rom: Uint8Array): Uint8Array {
  const last = CHARSET_TABLE + (CHARSET_COUNT - 1) * 6;
  const tiles = u16(rom, last) + u16(rom, last + 2);
  const out = new Uint8Array(AT_TILES + tiles * 32);
  out.set(rom.subarray(PALETTE, PALETTE + 64), 0);
  for (let r = 0; r < REGIONS; r++) out.set(rom.subarray(FILES + r * 10, FILES + r * 10 + 8), 64 + r * 8);
  out.set(rom.subarray(CHARSET_TABLE, CHARSET_TABLE + CHARSET_COUNT * 6), 64 + REGIONS * 8);
  out.set(rom.subarray(CHARSETS, CHARSETS + REGIONS * 3), 64 + REGIONS * 8 + CHARSET_COUNT * 6);
  out.set(rom.subarray(MAPS, MAPS + MAP_COUNT * MAP_BYTES), AT_MAPS);
  SQUARE_TABLES.forEach((table, set) => {
    const data = table + u32(rom, table);
    for (let s = 0; s < SQUARES; s++) {
      const at = data + u16(rom, table + 4 + s * 2);
      out.set(rom.subarray(at, at + SQUARE_BLOCKS), AT_SQUARES + (set * SQUARES + s) * SQUARE_BLOCKS);
    }
  });
  out.set(rom.subarray(BLOCKS, BLOCKS + BANKS * BANK_BYTES), AT_BLOCKS);
  out.set(rom.subarray(PLACES, PLACES + PLACE_BYTES), AT_PLACES);
  out.set(rom.subarray(DOORS, DOORS + DOOR_COUNT * 10), AT_DOORS);
  out.set(rom.subarray(LETTERS, LETTERS + LETTER_BYTES), AT_LETTERS);
  out.set(rom.subarray(ICON_PALETTE, ICON_PALETTE + 32), AT_ICONS);
  out.set(rom.subarray(ICON_TABLE, ICON_TABLE + ICON_TABLE_BYTES), AT_ICONS + 32);
  out.set(unpackTiles(rom, ICON_TILES, ICON_TILE_COUNT), AT_ICON_TILES);
  out.set(unpackTiles(rom, TILES, tiles), AT_TILES);
  return out;
}

const BLACK = 0xff000000;
const level = (n: number) => Math.round((n * 255) / 14);
const pixel = (c: number) => packed((level(c & 14) << 16) | (level((c >> 4) & 14) << 8) | level((c >> 8) & 14));

export interface Door {
  /** Where it stands outside, and where it leads to under a roof, in pixels of the world. */
  x: number;
  y: number;
  insideX: number;
  insideY: number;
  /** The region it leads to: 8 for houses, 9 for caves. */
  region: number;
}

/** A picture of the game's menu: columns of tiles, 0 where nothing is drawn. */
export interface Icon {
  w: number;
  h: number;
  px: Uint32Array;
}

export class World {
  private readonly pack: Uint8Array;
  /** The two palettes in daylight, 32 colours as pixels. */
  private readonly colours: Uint32Array;
  private readonly lit: Uint32Array;
  /** By region: the tile in the pack for each of the 2048 tile numbers, or -1. */
  private readonly tilesOf: Int32Array[] = [];
  /** Pictures drawn so far, by size, blocks, tiles and square. */
  private readonly pictures = new Map<string, Uint32Array>();
  private held = 0;
  readonly doors: readonly Door[];
  /** The squares under a roof that are caves: their tiles are the other region's. */
  private readonly caves: Set<number>;
  private readonly icons = new Map<number, Icon>();

  constructor(pack: Uint8Array) {
    this.pack = pack;
    this.colours = Uint32Array.from({ length: 32 }, (_, i) => pixel(u16(pack, i * 2)));
    this.lit = this.colours.map((c) => {
      const twice = (shift: number) => Math.min(255, ((c >>> shift) & 255) * 2) << shift;
      return (BLACK | twice(0) | twice(8) | twice(16)) >>> 0;
    });
    this.doors = Array.from({ length: DOOR_COUNT }, (_, i) => {
      const at = AT_DOORS + i * 10;
      const [x, y, insideX, insideY] = [0, 2, 4, 6].map((o) => u16(pack, at + o));
      return { x, y, insideX, insideY, region: pack[at + 9] === 1 ? 8 : 9 };
    });
    const table = 64 + REGIONS * 8,
      sets = table + CHARSET_COUNT * 6;
    for (let r = 0; r < REGIONS; r++) {
      const tiles = new Int32Array(2048).fill(-1);
      for (let k = 0; k < 3; k++) {
        const set = pack[sets + r * 3 + k];
        if (k && !set) continue;
        const [from, count, to] = [0, 2, 4].map((o) => u16(pack, table + set * 6 + o));
        for (let i = 0; i < count; i++) tiles[FIRST_TILE + to + i] = from + i;
      }
      this.tilesOf.push(tiles);
    }
    this.caves = this.findCaves();
  }

  /** Each square under a roof is of the kind the nearest door leads to, over squares that are not empty. */
  private findCaves(): Set<number> {
    const kind = new Map<number, number>();
    const blocks = (number: number) => {
      const at = AT_SQUARES + (this.pack[64 + 8 * 8 + 6] * SQUARES + number) * SQUARE_BLOCKS;
      return this.pack.subarray(at, at + SQUARE_BLOCKS);
    };
    // Nothing but the black of the world's last corner.
    const black = new Set(blocks(this.square(ACROSS - 1, ROWS - 1)));
    const next: number[] = [];
    const reach = (at: number, region: number) => {
      const row = Math.floor(at / ACROSS);
      if (kind.has(at) || row < OUTSIDE_ROWS || row >= ROWS || blocks(this.square(at % ACROSS, row)).every((b) => black.has(b))) return;
      kind.set(at, region);
      next.push(at);
    };
    for (const d of this.doors) if (d.y < INSIDE_Y) reach((d.insideY >> 8) * ACROSS + (d.insideX >> 8), d.region);
    for (let i = 0; i < next.length; i++) for (const step of [-1, 1, -ACROSS, ACROSS]) reach(next[i] + step, kind.get(next[i])!);
    return new Set([...kind].filter(([, region]) => region === 9).map(([at]) => at));
  }

  /** Which place a square is by the game's own table, 0 for none. */
  placeOf(col: number, row: number): number {
    const inside = row >= OUTSIDE_ROWS;
    const number = this.square(col, row);
    let at = AT_PLACES + (inside ? INSIDE_PLACES : OUTSIDE_PLACES);
    for (let i = 0; i < 64; i++, at += 3)
      if (number >= this.pack[at] && number <= this.pack[at + 1]) {
        const place = this.pack[at + 2];
        if (inside) return place;
        const region = this.region(col, row);
        // The rock of the mountains and the rock of the south are the same squares.
        if (place === 4) return region & 1 ? 0 : region > 3 ? 5 : 4;
        return place === 15 && col >= 0x30 ? 0 : place;
      }
    return 0;
  }

  /** One of the pictures of the game's menu by its number there. */
  icon(number: number): Icon {
    const had = this.icons.get(number);
    if (had) return had;
    const { pack } = this;
    const table = AT_ICONS + 32;
    const [w, h] = number <= 5 ? [16, 24] : number <= 29 ? [16, 16] : [32, 24];
    const px = new Uint32Array(w * h);
    for (let t = 0; t < (w * h) / 64; t++) {
      const tile = AT_ICON_TILES + u16(pack, table + u16(pack, table + number * 2) + t * 2) * 32;
      const x0 = Math.floor(t / (h / 8)) * 8,
        y0 = (t % (h / 8)) * 8;
      for (let i = 0; i < 64; i++) {
        const pair = pack[tile + (i >> 1)];
        const ink = i & 1 ? pair & 15 : pair >> 4;
        if (ink) px[(y0 + (i >> 3)) * w + x0 + (i & 7)] = pixel(u16(pack, AT_ICONS + ink * 2));
      }
    }
    const icon = { w, h, px };
    this.icons.set(number, icon);
    return icon;
  }

  /**
   * The number of the square in a column and row of the world. The game shows sand where the hidden
   * city is until it can be entered: `city` false does the same.
   */
  square(col: number, row: number, city = true): number {
    if (!city && isCity(col, row)) return SAND;
    return this.pack[AT_MAPS + row * ACROSS + col];
  }

  /** The region a square belongs to: 0 to 7 outside, 8 in houses and 9 in caves. */
  region(col: number, row: number): number {
    return row >= OUTSIDE_ROWS ? (this.caves?.has(row * ACROSS + col) ? 9 : 8) : (row >> 5) * 2 + (col >> 6);
  }

  /** True when `picture` has it already. */
  has(region: number, number: number, size: number): boolean {
    return this.pictures.has(`${size}/${region}/${number}`);
  }

  /** The picture of square `number` as `region` draws it, `size` pixels along (256, 128, 64, 32 or 16). */
  picture(region: number, number: number, size: number): Uint32Array {
    const key = `${size}/${region}/${number}`;
    const had = this.pictures.get(key);
    if (had) {
      // The oldest goes first when there are too many: this one is not old any more.
      this.pictures.delete(key);
      this.pictures.set(key, had);
      return had;
    }
    const out = size === SQUARE ? this.draw(region, number) : half(this.picture(region, number, size * 2), size);
    this.pictures.set(key, out);
    this.held += out.length;
    for (const [old, px] of this.pictures) {
      if (this.held <= MOST_PIXELS || old === key) break;
      this.pictures.delete(old);
      this.held -= px.length;
    }
    return out;
  }

  private draw(region: number, number: number): Uint32Array {
    const { pack } = this;
    // The caves are two dark greys on black: twice as bright here, to be told from what is not seen yet.
    const colours = region === 9 ? this.lit : this.colours;
    const out = new Uint32Array(SQUARE * SQUARE);
    const file = 64 + region * 8;
    const tiles = this.tilesOf[region];
    const square = AT_SQUARES + (pack[file + 6] * SQUARES + number) * SQUARE_BLOCKS;
    for (let b = 0; b < SQUARE_BLOCKS; b++) {
      const block = pack[square + b];
      const at = AT_BLOCKS + pack[file + (block >> 6)] * BANK_BYTES + (block & 63) * 12;
      for (let t = 0; t < 8; t++) {
        const three = at + (t >> 1) * 3;
        const word = t & 1 ? ((pack[three + 1] & 15) << 8) | pack[three + 2] : (pack[three] << 4) | (pack[three + 1] >> 4);
        const line = word & 0x800 ? 16 : 0;
        const tile = tiles[word & 0x7ff];
        const x0 = (b & 15) * 16 + (t >> 2) * 8,
          y0 = (b >> 4) * 32 + (t & 3) * 8;
        for (let y = 0; y < 8; y++)
          for (let x = 0; x < 8; x++) {
            const pair = tile < 0 ? 0 : pack[AT_TILES + tile * 32 + y * 4 + (x >> 1)];
            const ink = x & 1 ? pair & 15 : pair >> 4;
            out[(y0 + y) * SQUARE + x0 + x] = ink ? colours[line + ink] : BLACK;
          }
      }
    }
    return out;
  }
}
const SAND = 0xfe;
export const isCity = (col: number, row: number) => (col === 26 || col === 27) && (row === 75 || row === 76);
/** The most pixels of pictures kept at once (16 MB). */
const MOST_PIXELS = 4 * 1024 * 1024;

/** A picture at half the size: each pixel the mean of four. */
function half(px: Uint32Array, size: number): Uint32Array {
  const out = new Uint32Array(size * size);
  const EVEN = 0xff00ff,
    ROUND = 0x020002;
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const at = y * size * 4 + x * 2;
      const [a, b, c, d] = [px[at], px[at + 1], px[at + size * 2], px[at + size * 2 + 1]];
      const redBlue = (a & EVEN) + (b & EVEN) + (c & EVEN) + (d & EVEN) + ROUND;
      const green = ((a >> 8) & 255) + ((b >> 8) & 255) + ((c >> 8) & 255) + ((d >> 8) & 255) + 2;
      out[y * size + x] = BLACK | ((redBlue >> 2) & EVEN) | ((green >> 2) << 8);
    }
  return out;
}
