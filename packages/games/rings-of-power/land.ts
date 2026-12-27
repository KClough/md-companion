// The whole of Ushka Bau, 352 by 224 squares, read from the cartridge being played: each square as
// the little picture of the game's own MAP screen, in that screen's colours. Pure.
//
// The land is 77 blocks of 32 by 32 squares, eleven across (table $43850: offset, length, kind; data
// from $44228, packed by the game's routine at $DD5C). A square's low nine bits name its ground, and
// the word for it at $1AE98 holds two pictures, the low byte while bit 12 of the square is clear and
// the high byte while it is set (the routine at $163EE): bit 0 turns it left to right, bit 1 upside down,
// the rest is one of 64 tiles (picture 10 of the table at $96120). Colours: palette 10 at $CC9D8.

import { u16 } from "../shared/bytes.ts";

export const LAND_W = 352;
export const LAND_H = 224;
const TILES = 64;
/** The land as kept for the panel: a byte a square, then 64 tiles of 32 bytes, then 16 colours of 3 bytes. */
export const LAND_BYTES = LAND_W * LAND_H + TILES * 32 + 48;
export const LAND_KEY = "land-1";

const u32 = (b: Uint8Array, a: number) => u16(b, a) * 0x10000 + u16(b, a + 2);

/** The game's own packing: flags a byte, low bit first; 1 a plain byte, 0 a copy from the last 4 KB. */
export function unpack(rom: Uint8Array, at: number, most: number): Uint8Array | null {
  const size = rom[at] | (rom[at + 1] << 8) | (rom[at + 2] << 16);
  if (size !== most) return null;
  const out = new Uint8Array(size);
  const past = new Uint8Array(4096).fill(0x20);
  let p = at + 4,
    n = 0,
    w = 0xfee,
    flags = 0,
    left = 0;
  const put = (v: number) => {
    out[n++] = past[w] = v;
    w = (w + 1) & 4095;
  };
  while (n < size) {
    if (!left--) {
      flags = rom[p++];
      left = 7;
    }
    if (flags & 1) put(rom[p++]);
    else {
      let from = rom[p] | ((rom[p + 1] & 0xf0) << 4);
      for (let k = (rom[p + 1] & 15) + 3; k > 0 && n < size; k--) {
        put(past[from]);
        from = (from + 1) & 4095;
      }
      p += 2;
    }
    flags >>= 1;
  }
  return out;
}

/** Everything a panel needs to draw the land, or null for a cartridge laid out otherwise. */
export function readLand(rom: Uint8Array): Uint8Array | null {
  if (rom.length < 0x100000) return null;
  const out = new Uint8Array(LAND_BYTES);
  for (let block = 0; block < 77; block++) {
    const cells = unpack(rom, 0x44228 + u32(rom, 0x43850 + 10 * block), 2048);
    if (!cells) return null;
    const x = 32 * (block % 11),
      y = 32 * Math.floor(block / 11);
    for (let i = 0; i < 1024; i++) {
      const cell = u16(cells, 2 * i);
      out[(y + (i >> 5)) * LAND_W + x + (i & 31)] = rom[0x1ae98 + 2 * (cell & 511) + (cell & 0x1000 ? 0 : 1)];
    }
  }
  const tiles = unpack(rom, 0x9638c + u32(rom, 0x96120 + 100), TILES * 32);
  if (!tiles) return null;
  out.set(tiles, LAND_W * LAND_H);
  for (let i = 0; i < 16; i++) {
    const c = u16(rom, 0xcc9d8 + 320 + 2 * i);
    for (let k = 0; k < 3; k++) out[LAND_BYTES - 48 + 3 * i + k] = ((c >> (4 * k)) & 14) * 17;
  }
  return out;
}

/** One square's 64 colours (numbers into the 16). */
export function square(land: Uint8Array, x: number, y: number): Uint8Array {
  const pic = land[y * LAND_W + x],
    at = LAND_W * LAND_H + (pic >> 2) * 32,
    out = new Uint8Array(64);
  for (let i = 0; i < 64; i++) {
    const px = pic & 1 ? 7 - (i & 7) : i & 7,
      py = pic & 2 ? 7 - (i >> 3) : i >> 3,
      b = land[at + py * 4 + (px >> 1)];
    out[i] = px & 1 ? b & 15 : b >> 4;
  }
  return out;
}

/** Squares round the party taken as seen: the game's own window shows about this far. */
export const SIGHT = 6;
/** A bit a square: seen from any of the squares stood on (x0, y0, x1, y1, ...). */
export function seenFrom(cells: number[]): Uint8Array {
  const seen = new Uint8Array(LAND_W * LAND_H);
  for (let i = 0; i + 1 < cells.length; i += 2) {
    const x0 = Math.max(0, cells[i] - SIGHT),
      x1 = Math.min(LAND_W, cells[i] + SIGHT + 1);
    for (let y = Math.max(0, cells[i + 1] - SIGHT); y < Math.min(LAND_H, cells[i + 1] + SIGHT + 1); y++)
      if (x0 < x1) seen.fill(1, y * LAND_W + x0, y * LAND_W + x1);
  }
  return seen;
}

export interface Place {
  name: string;
  x: number;
  y: number;
  town?: true;
}
const town = (name: string, x: number, y: number): Place => ({ name, x, y, town: true });
const spot = (name: string, x: number, y: number): Place => ({ name, x, y });
/** Towns by the doors and signs the cartridge places there; the rest by their own door. */
export const PLACES: Place[] = [
  town("Mind", 119, 112),
  town("Division", 168, 113),
  town("Speed", 12, 87),
  town("Blood", 149, 173),
  town("Kaos", 109, 84),
  town("Perfection", 39, 140),
  town("Cathedral", 54, 76),
  town("Doggania", 133, 152),
  town("Commerce", 150, 18),
  town("Sunrise", 34, 217),
  town("Richi", 213, 47),
  town("Oxbridge", 251, 55),
  town("Sparta", 114, 212),
  town("Shard", 176, 203),
  town("Mesa", 243, 140),
  town("Necropolis", 308, 124),
  town("Magicnia", 311, 28),
  town("Thieves Haven", 242, 180),
  town("Protectors", 79, 23),
  town("Fenopolis", 81, 167),
  spot("Temple of the Sun", 268, 154),
  spot("Temple of the Moon", 258, 152),
  spot("Magic B Us", 243, 25),
  spot("Observatory", 204, 46),
  spot("Lobotomy Club", 107, 123),
  spot("Mines of Misery", 36, 80),
  spot("Fire Cave", 54, 108),
  spot("Drunken Dragon", 137, 189),
  spot("Shady Rest", 60, 177),
  spot("Belmont", 204, 117),
  spot("Theatre", 274, 97),
  spot("Tower of Tutu", 331, 91),
  spot("Temple of Variation", 330, 62),
  spot("Asylum", 312, 82),
  spot("Casino", 244, 210),
  spot("Power Lord", 280, 182),
  spot("Bandits", 307, 181),
  spot("Chamber of Perfection", 329, 184),
  spot("Fount of Heaven", 12, 184),
];
/** As the game writes a place: 117 is 11'7". */
export const written = (n: number) => Math.floor(n / 10) + "'" + (n % 10) + '"';
