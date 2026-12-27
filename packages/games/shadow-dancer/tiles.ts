// An enemy's tiles are copied to a place of its own in video memory for each picture of it, and only while it is near
// the console's picture ($87C8 in the checked cartridge). Past that they are missing, or another picture's: here they
// come from the cartridge, into a bank of our own.
import { long, word } from "./map.ts";

const TILES = 0x800;
/** By kind of enemy: its pictures, each a list of copies: length, source and place. */
const PICTURES = 0x8774;
const KINDS = 13;
/** The places in video memory: this many tiles for each slot. */
const OWN_TILES = 0x2e4;
const EACH = 0x30;
/** In a thing: its kind of pictures, its slot, the picture whose tiles stand in video memory, its picture, its first tile. */
const KIND = 0x40;
const SLOT = 0x41;
const COPIED = 0x42;
const PICTURE = 0x10;
const FIRST = 0x14;

export class TileBank {
  readonly bytes = new Uint8Array(TILES * 32);
  /** By kind and picture: the first tile here. */
  private readonly places = new Map<number, number>();
  private next = 0;
  private readonly rom: Uint8Array;

  constructor(rom: Uint8Array) {
    this.rom = rom;
  }

  /** What to add to a thing's tile numbers to find them here, 0 where video memory has them, or null where nobody does. */
  move(ram: Uint8Array, thing: number, started: boolean): number | null {
    const first = word(ram, thing + FIRST);
    if ((first & 0x7ff) !== OWN_TILES + ram[thing + SLOT] * EACH) return 0;
    const picture = ram[thing + PICTURE];
    if (started && ram[thing + COPIED] === picture) return 0;
    const key = ram[thing + KIND] * 256 + picture;
    let at = this.places.get(key);
    if (at === undefined) {
      if (this.next + EACH > TILES) this.next = 0;
      at = this.next;
      if (!this.copy(ram[thing + KIND], picture, at * 32)) return null;
      this.next += EACH;
      for (const [k, p] of this.places) if (p === at) this.places.delete(k);
      this.places.set(key, at);
    }
    return at - (first & 0x7ff);
  }

  private copy(kind: number, picture: number, to: number): boolean {
    const { rom } = this;
    if (kind >= KINDS) return false;
    const pictures = long(rom, PICTURES + kind * 4);
    if (pictures + picture * 2 >= rom.length) return false;
    let at = pictures + word(rom, pictures + picture * 2);
    let n = word(rom, at);
    if (n === 0 || n > 16) return false;
    for (at += 2; n > 0; n--, at += 12) {
      // The chip's own words: the length's and the source's bytes, each after its register's number.
      const length = ((rom[at + 3] << 8) | rom[at + 1]) * 2;
      const from = (((rom[at + 9] & 0x7f) << 16) | (rom[at + 7] << 8) | rom[at + 5]) * 2;
      const place = word(rom, at + 10);
      if (place + length > EACH * 32 || from + length > rom.length) return false;
      this.bytes.set(rom.subarray(from, from + length), to + place);
    }
    return true;
  }
}
