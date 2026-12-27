// What stands beside the console's picture: objects the game keeps but does not put in its sprite list, and those the
// stage's own list has still to start. Both are drawn from the cartridge's pictures, so no tile has to be in video memory.
import type { Genesis } from "../../machine/src/genesis.ts";
import { FIELD, word } from "./map.ts";

// 50 records of 46 bytes: x, y, picture (+8), kind (+$A, bit 7 hidden), mirrored (+$B), in use (+$C), out of the
// picture (+$D: bit 0 left, 1 right, 2 above, 3 below), its place in the sprite list (+$20), its tiles (+$24), shared with others (+$2B).
const RECORDS = 0x152a;
const RECORD = 46;
// Pointers to the pictures of each kind, four bytes each.
const KINDS = 0x30e;
/** The next entry of the stage's list the player has not reached. Twelve bytes: the player's x that starts it, x, y, how many records, kind, two flags, two numbers. */
const NEXT = 0x14d6;
const MAX = 80;
const TILES = 2048;

/**
 * How the kinds that wait at rest look when the game starts them: dx, picture. Left out: chests and pickups that burst out
 * of nothing in sight, guardians, and the flying and creeping enemies the game makes at a place drawn by lot at the edge.
 */
const WAITING: { readonly [kind: number]: readonly (readonly [number, number])[] } = {
  3: [
    [0, 0],
    [32, 0],
  ],
  4: [[0, 0]],
  8: [[0, 8]],
  9: [[0, 0]],
  13: [[0, 4]],
  14: [
    [0, 1],
    [0, 0],
  ],
  24: [[0, 0]],
  26: [[0, 0]],
  27: [[0, 0]],
  29: [
    [0, 0],
    [0, 1],
  ],
  32: [[0, 0]],
  35: [[0, 0]],
  51: [[0, 0]],
};

const s8 = (v: number): number => (v << 24) >> 24;
const s16 = (v: number): number => (v << 16) >> 16;

export class FarObjects {
  readonly entries = new Int16Array(MAX * 4);
  /** The tiles of the pieces, laid out as video memory. */
  readonly tiles = new Uint8Array(TILES * 32);
  count = 0;
  /** Pixels beside the console's picture. */
  left = 0;
  right = 0;
  private used = 0;
  private frame = -2;
  private readonly machine: Genesis;
  private readonly order: number[] = [];

  constructor(machine: Genesis) {
    this.machine = machine;
    // The game has just placed its objects and is about to send the sprite list: this list changes with it.
    if (word(machine.rom, 0xaed7a) === 0x41f9) machine.onExec(0xaed7a, () => this.build());
  }

  /** Before each frame: after a jump (a load, a rewind) the list belongs to another moment. */
  step(): void {
    if (this.machine.frame !== this.frame + 1) this.build();
    this.frame = this.machine.frame;
  }

  clear(): void {
    this.count = 0;
    this.used = 0;
  }

  build(): void {
    const { ram } = this.machine;
    this.clear();
    if (this.left + this.right === 0 || ram[0x1100] !== 0xff) return;
    const camera = word(ram, 0x11d2);
    const shake = s16(word(ram, 0x11d8));
    const order = this.order;
    order.length = 0;
    for (let i = 0, at = RECORDS; i < 50; i++, at += RECORD) {
      // In use, not above or below the picture, shown, and given room for its tiles.
      if (ram[at + 12] && (ram[at + 13] & 12) === 0 && !(ram[at + 10] & 0x80) && this.long(at + 0x24)) order.push(at);
    }
    // In front as in the game's own list.
    order.sort((a, b) => word(ram, a + 0x22) - word(ram, b + 0x22));
    for (const at of order) {
      const flip = ram[at + 11] >= 128;
      // The game draws what is in the picture itself, but puts away the pieces of a big thing from 384 pixels on ($AEC98).
      const inside = (ram[at + 13] & 3) === 0;
      if (inside && (flip || this.right <= 64)) continue;
      const attr = word(ram, (word(ram, at + 0x22) + 4) & 0xffff) & 0xe000;
      // A shared set stays in video memory all through the stage; it need not be the kind's own pictures.
      const shared = ram[at + 0x2b] ? word(ram, at + 0x26) : -1;
      const x = s16(word(ram, at)) - camera;
      this.add(ram[at + 10], ram[at + 8], flip, x, s16(word(ram, at + 4)) - shake, attr, shared, inside ? 384 : -4096);
    }
    if (word(ram, NEXT) !== 0xffff) return;
    for (let at = word(ram, NEXT + 2), n = 0; n < 64 && at < 0xfff4 && word(ram, at) !== 0xffff; n++, at += 12) {
      const parts = WAITING[ram[at + 7]];
      if (!parts || (ram[at + 8] !== 0 && ram[at + 9] === 0)) continue;
      const flip = ram[at + 7] === 14 && ram[at + 10] >= 128;
      for (const [dx, picture] of parts)
        this.add(ram[at + 7], picture, flip, word(ram, at + 2) + dx - camera, s16(word(ram, at + 4)) - shake, 0);
    }
  }

  private long(at: number): number {
    const { ram } = this.machine;
    return word(ram, at) * 65536 + word(ram, at + 2);
  }

  /**
   * The game's own sums at $AEC56: `x` and `y` are the object's place in the console's picture. `shared`: where its
   * tiles are in video memory, or -1 to take them from the cartridge. `least`: pieces further left are left out.
   */
  add(kind: number, picture: number, flip: boolean, x: number, y: number, attr: number, shared = -1, least = -4096): void {
    const {
      rom,
      vdp: { vram },
    } = this.machine;
    if (x < -this.left - 256 || x > 320 + this.right + 256) return;
    const kinds = word(rom, KINDS + (kind & 63) * 4) * 65536 + word(rom, KINDS + (kind & 63) * 4 + 2);
    const head = kinds + 4 + picture * 16;
    if (kinds === 0 || head + 16 > rom.length) return;
    const pieces = word(rom, head + 4) * 65536 + word(rom, head + 6);
    if (pieces + 8 > rom.length) return;
    const n = word(rom, pieces + 6);
    x += flip ? s8(((rom[head] - 2) << 3) + rom[head + 14]) : s8(rom[head + 2]);
    y += s8(rom[head + (flip ? 15 : 3)]);
    for (let i = 0, at = pieces + 8, done = 0; i < n && at + 22 <= rom.length; i++, done += word(rom, at + 10), at += 22) {
      const size = rom[at + 2] & 15;
      const px = x + (flip ? -s16(word(rom, at + 8)) : s16(word(rom, at + 6)));
      const py = y + s16(word(rom, at));
      const tiles = ((size >> 2) + 1) * ((size & 3) + 1);
      if (px < least || px >= 320 + this.right || px + 32 <= -this.left || py >= FIELD || py <= -32) continue;
      const from = shared < 0 ? (((rom[at + 21] & 0x7f) << 16) | (rom[at + 19] << 8) | rom[at + 17]) * 2 : (shared + done * 32) & 0xffff;
      if (this.count === MAX || this.used + tiles > TILES) return;
      this.tiles.set((shared < 0 ? rom : vram).subarray(from, from + tiles * 32), this.used * 32);
      this.entries.set([px, py, size, attr | (flip ? 0x800 : 0) | this.used], this.count * 4);
      this.count++;
      this.used += tiles;
    }
  }
}
