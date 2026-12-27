// What stands past the edges of the console's picture. The game makes a thing when its column of the level's map comes
// up at the picture's edge, by a list with a kind for every block; and it leaves out every piece of a thing that starts
// past the right edge. Both are added here: the pieces left out, by the game's own figures, and the things still
// waiting, standing where they will be made. For those the game's own maker, its first pose and its fall to the ground
// run on a processor of our own with a copy of the memory. The game's memory is only read.
import type { Genesis } from "../../machine/src/genesis.ts";
import { u16 as word, u32 as long } from "../shared/bytes.ts";
import { scratchCpu } from "../shared/scratchcpu.ts";
import { BLOCKS, CAMERA_X, CAMERA_Y, LAYOUT, LEVEL, ROW_BYTES, ROWS, TURN } from "./memory.ts";

/** A byte a block of the table: the kind of thing waiting there. */
const WAITING = 0xd147;
/** Every record: RoboCop's two first, then the level's things. */
const RECORDS = 0x009e;
const FIRST_THING = 0x0132;
const SIZE = 0x4a;
const COUNT = 35;
const ROBOCOP_X = 0x0062;
/** The picture shakes by this. */
const SHAKE = 0xf08a;
/** The makers' addresses, four bytes a kind; the turn that picks a thing's picture; the fall to the ground. */
const MAKERS = 0x186a88;
const POSES = 0x184f8c;
const FALLS = 0x185e96;
/** The least and most the game's writer takes, across and down, counted as the chip does. */
const ACROSS = 0x1bf;
const DOWN = 0x15f;
const BIAS = 128;
const MAX = 400;
/** Turns a waiting thing gets to reach the ground, three pixels each. */
const FALL = 24;
const STEPS = 60000;
/** The renderer's mark for a piece whose tiles are in our bank. */
const OWN_TILES = 0x100;

/** A waiting thing as it will first stand: its picture, place, look and side. Null: nothing to see. */
interface Still {
  frame: number;
  x: number;
  y: number;
  look: number;
  left: boolean;
}

/** Runs one of the game's routines on our own processor; false when it wants more than memory, or does not end. */
function run(own: ReturnType<typeof scratchCpu>, at: number): boolean {
  const { cpu, bytes, ok } = own;
  cpu.r[15] = 0xffff7ff8;
  bytes.fill(0, 0x7ff8, 0x7ffc);
  cpu.pc = at;
  for (let i = 0; i < STEPS && ok(); i++) {
    if (cpu.pc === 0) return true;
    cpu.step();
  }
  return false;
}

export function stillOf(rom: Uint8Array, ram: Uint8Array, kind: number, column: number, row: number): Still | null {
  const maker = long(rom, MAKERS + kind * 4);
  if (maker < 0x186000 || maker > 0x18a000) return null;
  const own = scratchCpu(rom);
  const { cpu, bytes } = own;
  bytes.set(ram);
  const put = (at: number, value: number): void => {
    bytes[at] = value >> 8;
    bytes[at + 1] = value & 255;
  };
  for (let i = 0; i < COUNT; i++) bytes[RECORDS + i * SIZE] = 0;
  // The tiles' places in video memory are all free, no sound is asked for, nothing is paused.
  bytes.fill(0, 0xf14a, 0xf198);
  bytes[0xf1bf] = bytes[0xf1e7] = 0;
  put(0x0012, column * 16);
  put(0x0014, row * 16);
  put(0xf1e0, 0xfff0);
  put(0xf1e2, 0xf0);
  cpu.r[8] = 0xff0000 + LAYOUT;
  cpu.r[10] = 0xff0000 + WAITING;
  cpu.r[2] = word(ram, LAYOUT + row * word(ram, ROW_BYTES) + column * 2) >> 1;
  cpu.r[3] = kind;
  if (!run(own, maker)) return null;
  let at = FIRST_THING;
  while (at < RECORDS + COUNT * SIZE && !bytes[at]) at += SIZE;
  if (at >= RECORDS + COUNT * SIZE) return null;
  bytes[TURN] = 1;
  if (!run(own, POSES) || !bytes[at]) return null;
  if (bytes[at + 6] & 1)
    for (let i = 0; i < FALL; i++) {
      const y = word(bytes, at + 4);
      if (!run(own, FALLS)) return null;
      if (word(bytes, at + 4) <= y) break;
    }
  const frame = long(bytes, at + 0x14);
  // Bit 3: a thing of the picture, not of the level. Bit 5: not shown.
  if (frame < 0x200 || frame >= rom.length || bytes[at + 6] & 8 || bytes[at + 7] & 0x20) return null;
  return { frame, x: word(bytes, at + 2), y: word(bytes, at + 4), look: word(bytes, at + 0x1e), left: bytes[at + 9] !== 0 };
}

export class Sprites {
  count = 0;
  readonly entries = new Int16Array(MAX * 4);
  /** Tiles of the waiting things, copied from the cartridge. */
  readonly tiles = new Uint8Array(0x10000);
  private readonly places = new Map<number, number>();
  private used = 0;
  private stills = new Map<string, Still | null>();
  private level = "";
  private readonly machine: Genesis;

  constructor(machine: Genesis) {
    this.machine = machine;
  }

  /** The sides' things for the picture about to be shown, which reaches `left` and `right` pixels past the console's. */
  gather(left: number, right: number): void {
    this.count = 0;
    this.liveOnes();
    this.waitingOnes(left, right);
  }

  /** The pieces of the game's own things that its writer leaves out past the right edge. */
  private liveOnes(): void {
    const { ram, rom } = this.machine;
    const cameraX = word(ram, CAMERA_X);
    const cameraY = word(ram, CAMERA_Y) + word(ram, SHAKE);
    for (let i = 0, at = RECORDS; i < COUNT; i++, at += SIZE) {
      const frame = long(ram, at + 0x14);
      if (!ram[at] || !frame || frame >= rom.length || ram[at + 7] & 0x20 || ram[at + 6] & 8) continue;
      const fixed = ram[at + 0x42] & 0x80;
      const tile = fixed ? word(rom, frame + 4) | word(ram, at + 0x1e) : ((long(ram, at + 0x2e) & 0xffff) >> 5) + word(ram, at + 0x1e);
      // Its tiles are not in video memory yet.
      if (!fixed && !long(ram, at + 0x2e)) continue;
      this.pieces(frame, word(ram, at + 2) - cameraX, word(ram, at + 4) - cameraY, ram[at + 9] !== 0, tile, false);
    }
  }

  private waitingOnes(left: number, right: number): void {
    const { ram, rom } = this.machine;
    const level = `${ram[LEVEL]} ${long(ram, BLOCKS)}`;
    if (level !== this.level) {
      this.level = level;
      this.stills.clear();
      this.places.clear();
      this.used = 0;
    }
    const cameraX = word(ram, CAMERA_X);
    const cameraY = word(ram, CAMERA_Y);
    const across = word(ram, ROW_BYTES) >> 1;
    const seen = ram[ROBOCOP_X] * 256 + ram[ROBOCOP_X + 1];
    const from = Math.max(0, (cameraX - left) >> 4);
    const to = Math.min(across, (cameraX + 400 + right) >> 4);
    const first = Math.max(0, (cameraY >> 4) - 1);
    const last = Math.min(word(ram, ROWS), first + 18);
    for (let row = first; row < last; row++)
      for (let column = from; column < to; column++) {
        const block = word(ram, LAYOUT + row * across * 2 + column * 2) >> 1;
        const kind = WAITING + block < 0x10000 ? ram[WAITING + block] : 0;
        if (!kind) continue;
        // Some turn to the side RoboCop is on.
        const key = `${row} ${column} ${kind} ${seen < column * 16}`;
        let still = this.stills.get(key);
        if (still === undefined) this.stills.set(key, (still = stillOf(rom, ram, kind, column, row)));
        if (!still) continue;
        const tile = this.bank(still.frame);
        if (tile >= 0) this.pieces(still.frame, still.x - cameraX, still.y - cameraY, still.left, (still.look & 0xe000) | tile, true);
      }
  }

  /** The pieces of one picture, as the game's writer places them. */
  private pieces(frame: number, x: number, y: number, left: boolean, tile: number, ours: boolean): void {
    const { rom } = this.machine;
    const count = word(rom, frame) + 1;
    if (count > 64) return;
    for (let k = 0, p = frame + 8; k < count; k++, p += 12) {
      const shape = word(rom, p);
      const px = left ? (-rom[p + 2] - rom[shape + 8]) & 0xff : rom[p + 2];
      const atX = px + x;
      const atY = rom[p + 3] + y - 0x100;
      const look = (tile & 0x7fff) | (left ? 0x0800 : 0);
      tile += word(rom, p + 10);
      const taken = !ours && atX >= 0 && atX < ACROSS && atY >= 0 && atY < DOWN;
      if (taken || atY < 96 || atY >= DOWN || Math.abs(atX) > 1000 || this.count >= MAX) continue;
      this.entries.set([atX - BIAS, atY - BIAS, (word(rom, shape + 6) >> 8) | (ours ? OWN_TILES : 0), look], this.count++ * 4);
    }
  }

  /** Where a picture's tiles stand in our bank, copied there the first time; -1 without room. */
  private bank(frame: number): number {
    let at = this.places.get(frame);
    if (at !== undefined) return at;
    const { rom } = this.machine;
    const count = word(rom, frame) + 1;
    at = this.used;
    for (let k = 0, p = frame + 8, to = at * 32; k < count && k < 64; k++, p += 12) {
      // The sending as the chip takes it: bytes 5, 7 and 9 are the source's.
      const from = ((rom[p + 9] & 0x7f) << 17) | (rom[p + 7] << 9) | (rom[p + 5] << 1);
      const bytes = word(rom, p + 10) * 32;
      if (from + bytes > rom.length || to + bytes > this.tiles.length) return -1;
      this.tiles.set(rom.subarray(from, from + bytes), to);
      to += bytes;
      this.used += bytes >> 5;
    }
    this.places.set(frame, at);
    return at;
  }
}
