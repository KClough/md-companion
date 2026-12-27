// The sprites, at the places the game means. Its builder ($4FCA) leaves out every object more than 48 pixels past the
// right edge (128 past the left), and keeps only nine bits of a sprite's place, so a piece far to the right comes out
// at the left. The builder is repeated here over the same queues of objects, with the full place of every piece.
import type { Genesis } from "../../machine/src/genesis.ts";
import { FRONT, word } from "./map.ts";

/** Eight queues, 128 bytes each: a count, then the objects to draw. The builder empties them. */
const QUEUES = 0xa000;
/** Where the builder keeps the eight counts it has emptied. */
const COUNTS = 0xe618;
const BUILDER = "49f8a00045f8e61834ec0000";
const MAX = 256;
/** Kinds of object, by number: the points, the lives and the stars of health. */
const STATUS = [0xbc, 0xc0, 0xc4];
/** Rising lava and the foam on water: strips of pieces as wide as the console's picture that go with the camera. */
const STRIPS = [0x188, 0x1d0, 0x54c];

const WIDTH = 320;
/** The sprite list as it goes to the chip. */
const LIST = 0xec00;
/** Snow falls round and round in a space of this height, as wide as the console's picture. */
const SNOW_HEIGHT = 232;

const s8 = (v: number): number => (v << 24) >> 24;
const s16 = (v: number): number => (v << 16) >> 16;

/** Where in the cartridge a run of code stands (hex), or -1. Even addresses only. */
export function findCode(rom: Uint8Array, hex: string, from = 0, to = 0x20000): number {
  const n = hex.length / 2;
  const code = Uint8Array.from({ length: n }, (_, i) => parseInt(hex.slice(i * 2, i * 2 + 2), 16));
  for (let at = from; at + n <= to && at + n <= rom.length; at += 2) {
    let i = 0;
    while (i < n && rom[at + i] === code[i]) i++;
    if (i === n) return at;
  }
  return -1;
}

/** True where the cartridge holds the builder this was read from: every known release does, at places of its own. */
export const hasBuilder = (rom: Uint8Array): boolean => findCode(rom, BUILDER) >= 0;

export class Sprites {
  /** The game's own list, by sprite number: where each piece really is. */
  readonly own = new Int16Array(80 * 4);
  ownCount = 0;
  /** By sprite number: 1 for a piece of the status display. */
  readonly status = new Uint8Array(80);
  /** What the game leaves out. */
  readonly far = new Int16Array(MAX * 4);
  farCount = 0;
  private readonly nextOwn = new Int16Array(80 * 4);
  private readonly nextStatus = new Uint8Array(80);
  private nextOwnCount = 0;
  private readonly nextFar = new Int16Array(MAX * 4);
  private nextFarCount = 0;
  private built = -2;
  private readonly machine: Genesis;

  constructor(machine: Genesis) {
    this.machine = machine;
    machine.onExec(findCode(machine.rom, BUILDER), () => this.build(QUEUES, 0x80));
  }

  /** Before each frame: the list the game finished in the last one is sent to the chip as this one begins. */
  step(): void {
    if (this.built !== this.machine.frame) return;
    this.own.set(this.nextOwn);
    this.status.set(this.nextStatus);
    this.far.set(this.nextFar);
    this.ownCount = this.nextOwnCount;
    this.farCount = this.nextFarCount;
  }

  /** Snow (round 5-1) is added to the finished list by a routine of its own: the same flakes again all round the console's picture. */
  snow(left: number, top: number, right: number, bottom: number): void {
    const { ram } = this.machine;
    this.farCount = this.nextFarCount;
    let i = this.ownCount;
    if (i === 0 || i >= 80 || ram[LIST + (i - 1) * 8 + 3] !== i) return;
    for (let more = true; more && i < 80; i++) {
      const at = LIST + i * 8;
      const x = (word(ram, at + 6) & 511) - 128;
      const y = (word(ram, at) & 511) - 128;
      more = ram[at + 3] === i + 1;
      for (let dx = -WIDTH; dx <= WIDTH; dx += WIDTH) {
        for (let dy = -SNOW_HEIGHT; dy <= SNOW_HEIGHT; dy += SNOW_HEIGHT) {
          if ((dx === 0 && dy === 0) || this.farCount >= MAX) continue;
          if (x + dx <= -left - 8 || x + dx >= WIDTH + right || y + dy <= -top - 8 || y + dy >= 224 + bottom) continue;
          this.far.set([x + dx, y + dy, ram[at + 2] & 15, word(ram, at + 4)], this.farCount++ * 4);
        }
      }
    }
  }

  /** After a jump (a load, a rewind) the lists belong to another moment: work them out from what the builder left behind. */
  reread(): void {
    this.build(COUNTS, 2);
    this.built = this.machine.frame;
  }

  /** The queues, with the count of each at `counts` and every `step` bytes on. */
  private build(counts: number, step: number): void {
    const { ram } = this.machine;
    this.nextOwnCount = this.nextFarCount = 0;
    this.nextStatus.fill(0);
    this.built = this.machine.frame + 1;
    for (let q = 0; q < 8; q++) {
      const n = Math.min(63, word(ram, counts + q * step));
      for (let i = 1; i <= n; i++) this.draw(word(ram, QUEUES + q * 0x80 + i * 2));
    }
  }

  private draw(object: number): void {
    const { ram, rom } = this.machine;
    const flags = ram[object + 2];
    if (flags & 2) return;
    let x = s16(word(ram, object + 0x28));
    let y = s16(word(ram, object + 0x2a));
    const far = (flags & 1) !== 0;
    if (far) {
      // Fixed to the picture and outside it: put away on purpose.
      if (flags & 8) return;
      x = s16(word(ram, object + 0x20) - word(ram, FRONT + 0x20)) + 128;
      y = s16(word(ram, object + 0x24) - word(ram, FRONT + 0x24)) + 128;
    }
    const table = ((ram[object + 9] << 16) | word(ram, object + 10)) & 0xffffff;
    const byte = (at: number): number => (at >= 0xff0000 ? ram[at & 0xffff] : (rom[at] ?? 0));
    const two = (at: number): number => (byte(at) << 8) | byte(at + 1);
    let at = table + s16(two(table + ram[object + 3] * 2));
    const count = byte(at);
    if (count & 0x80) return;
    at += 2;
    const upsideDown = (flags & 0x40) !== 0;
    const mirrored = (flags & 0x80) !== 0;
    const kind = word(ram, object) & 0x7ffc;
    const strip = STRIPS.includes(kind);
    const added = word(ram, object + 0xe);
    for (let i = 0; i <= count; i++) {
      let dy = s8(byte(at));
      let size = byte(at + 1);
      if (upsideDown) dy = -dy - ((size & 3) + 1) * 8;
      let attr = two(at + 2) + added;
      if (upsideDown) attr |= 0x1000;
      if (!(flags & 0x10)) attr |= 0x8000;
      if (mirrored) attr ^= 0x800;
      // One place for each way the object can face; the size byte is followed by the link in the chip's list.
      const dx = s8(byte(mirrored ? at + 5 : at + 4));
      at += 6;
      size &= 15;
      this.put(!far, x + dx - 128, y + dy - 128, size, attr, STATUS.includes(kind) ? 1 : 0);
      if (!strip) continue;
      this.put(false, x + dx - 128 - WIDTH, y + dy - 128, size, attr, 0);
      this.put(false, x + dx - 128 + WIDTH, y + dy - 128, size, attr, 0);
    }
  }

  private put(listed: boolean, x: number, y: number, size: number, attr: number, status: number): void {
    const own = listed && this.nextOwnCount < 80;
    if (own) this.nextStatus[this.nextOwnCount] = status;
    else if (this.nextFarCount >= MAX) return;
    const to = (own ? this.nextOwnCount++ : this.nextFarCount++) * 4;
    const list = own ? this.nextOwn : this.nextFar;
    list[to] = x;
    list[to + 1] = y;
    list[to + 2] = size;
    list[to + 3] = attr;
  }
}
