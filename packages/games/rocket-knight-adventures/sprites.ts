// The true places of the things in a stage. The game keeps everything up to 96 pixels past the console's picture and
// writes all of it into its sprite list, but with nine bits for the place across: what stands more than 64 pixels past
// the right edge comes out at the far left. This goes through the things in the order of the game's own builder ($1FE6
// in the European cartridge) and reads each piece's whole place.
import { s16, word } from "./map.ts";

const THINGS = 0xc100;
const THINGS_END = 0xe000;
const THING = 0x80;
/** The list as the game builds it. Its first ten entries are two masks and the player. */
export const LIST = 0xf780;
const FIRST = 10;
export class Places {
  /** The place across of each list entry, from the picture's left edge, and the entry it belongs to. */
  readonly x = new Int16Array(80);
  readonly known = new Uint8Array(80);
  private readonly list = new Uint8Array(640);
  private readonly shapes: number;

  /** `shapes`: a table of offsets, then for each shape a count less one and four words a piece. */
  constructor(shapes: number) {
    this.shapes = shapes;
  }

  /** Between frames, when the list in work RAM is the one the chip gets next. */
  read(ram: Uint8Array, rom: Uint8Array): void {
    const at = (a: number): number => (rom[a] << 8) | rom[a + 1];
    const { shapes } = this;
    this.known.fill(0);
    this.list.set(ram.subarray(LIST, LIST + 640));
    let n = FIRST;
    for (let thing = THINGS; thing < THINGS_END && n < 80; thing += THING) {
      if (word(ram, thing) === 0 || ram[thing + 0x1c] !== 0) continue;
      const left = s16(word(ram, thing + 0x28));
      const top = s16(word(ram, thing + 0x2c));
      if (left < 0x20 || left > 0x220 || top < 0x20 || top > 0x1c0) continue;
      if ((ram[thing + 0x27] & 0x80) === 0 && ram[thing + 0x43] & 1) continue;
      let shape = shapes + s16(at(shapes + (word(ram, thing + 0x16) << 1)));
      const pieces = at(shape) + 1;
      if (pieces > 80) continue;
      const flip = ram[thing + 0x1a] !== 0;
      shape += 2;
      for (let p = 0; p < pieces && n < 80; p++, shape += 8, n++) {
        const size = at(shape + 4) & 15;
        const across = s16(at(shape));
        const x = left + (flip ? -across - (((size >> 2) + 1) << 3) : across);
        // A thing that changed after it was listed: its entry says so, and the ones after it still find their place.
        const e = LIST + n * 8;
        if ((x & 511 || 1) !== word(ram, e + 6) || size !== ram[e + 2]) continue;
        this.x[n] = x - 128;
        this.known[n] = 1;
      }
    }
  }

  /** True while the chip's list still is the one these places were read for. */
  fits(vram: Uint8Array, table: number, n: number): boolean {
    const { list } = this;
    const at = n * 8;
    return (
      this.known[n] === 1 &&
      list[at + 6] === vram[table + at + 6] &&
      list[at + 7] === vram[table + at + 7] &&
      list[at] === vram[table + at] &&
      list[at + 1] === vram[table + at + 1]
    );
  }
}
