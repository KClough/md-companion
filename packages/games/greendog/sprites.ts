// What stands beside the console's picture. The game starts a thing only when it is 16 pixels from the picture, ends
// it 32 pixels outside, and lists no sprite more than 32 pixels past the right edge. Two things are done here, and the
// game is not touched by either: the sprites it leaves out of its list are read from the same things in work RAM; and
// what the stage's own list still holds for the places beside the picture is started on a second processor, by the
// game's own routines from a copy of work RAM, to see how it stands there. It stands still until the game starts it.
import { Genesis } from "../../machine/src/genesis.ts";
import {
  CLOCK,
  COME_IN,
  FILLING,
  HEAD,
  LIST_REGION,
  LIST_SPRITES,
  REGIONS,
  s16,
  TAKE_TURNS,
  THING,
  THINGS,
  TURNED,
  word,
} from "./facts.ts";

const COUNT = 32;
const MAX = 256;
const STEPS = 60000;
/** The game asks for the whole picture and 16 pixels each side of it: 352. Asked again this far to each side. */
const SHIFT = 336;
/** Beyond this the game leaves a sprite out: from 128 pixels left of the picture to 32 right of it. */
const LISTED = 0x1e0;
/** Pictures of nothing, shown while a thing has none of its own. */
const NO_PICTURE = [0x9380, 0x93b8];

/** The code this was read from, so that nothing is asked of another cartridge. */
const CODE: readonly (readonly [number, number])[] = [
  [COME_IN, 0x2c6da072],
  [TAKE_TURNS, 0x47edb552],
  [LIST_SPRITES, 0x3b7c0000],
  [0x5fea, 0x206d97ea],
  [0x60d2, 0x3c1e3e1e],
  [0xadfc, 0x302b0066],
  [0xaf7c, 0x41edb552],
  [0x45a, 0x40e7007c],
  [0x480, 0x40e7007c],
];

const long = (b: Uint8Array, at: number): number => ((b[at] << 24) | (b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]) >>> 0;

export const sameCode = (rom: Uint8Array): boolean => rom.length >= 0x80000 && CODE.every(([at, code]) => long(rom, at) === code);

/** A copy of the cartridge for the second processor. */
function askingCopy(rom: Uint8Array): Uint8Array {
  const copy = rom.slice();
  const put = (at: number, ...words: number[]): void =>
    copy.set(
      words.flatMap((w) => [w >> 8, w & 255]),
      at,
    );
  // What comes when the player or the camera is somewhere is not of the place beside the picture: past its six words.
  for (const at of [0x5fea, 0x60d2]) put(at, 0xdcfc, 12, 0x6000, (0x5b34 - (at + 6)) & 0xffff);
  // Nothing ends for being outside the picture, and nothing is hit.
  put(0xadfc, 0x4e75);
  put(0xaf7c, 0x4e75);
  // A thing that makes a sound as it comes would wait for the sound processor, which does not run here.
  put(0x45a, 0x4e75);
  put(0x480, 0x4e75);
  return copy;
}

interface Waiting {
  /** Its left and top in the world, and its sprites from there: x, y, size, attributes. */
  x: number;
  pieces: number[];
}

export class FarThings {
  /** Four numbers a piece, as MapSource.extraEntry, for the picture about to be drawn. */
  readonly entries = new Int16Array(MAX * 4);
  count = 0;
  /** Pixels wanted beside the console's picture. */
  left = 0;
  right = 0;
  private readonly next = new Int16Array(MAX * 4);
  private nextCount = 0;
  private listed = -2;
  private frame = -2;
  /** What waits beside the picture, by its number in the stage. */
  private waiting = new Map<number, Waiting>();
  private asked = "";
  private twin: Genesis | null = null;
  private readonly machine: Genesis;

  constructor(machine: Genesis) {
    this.machine = machine;
    machine.onExec(LIST_SPRITES, () => {
      if (this.left + this.right > 0) this.list();
    });
  }

  /** Before each frame: the list made in the last one is sent to the chip as this one begins. */
  step(): void {
    const { frame } = this.machine;
    if (frame !== this.frame + 1) {
      // A load or a rewind: everything is made again from the memory as it is.
      this.asked = "";
      this.waiting.clear();
      this.list();
      this.listed = frame;
    }
    if (this.listed === frame) {
      this.entries.set(this.next);
      this.count = this.nextCount;
    }
    this.frame = frame;
  }

  private list(): void {
    const { ram, rom, frame } = this.machine;
    this.listed = frame + 1;
    this.nextCount = 0;
    const cameraX = s16(word(ram, REGIONS)) - s16(word(ram, REGIONS + 0x1a));
    const cameraY = s16(word(ram, REGIONS + 2)) - s16(word(ram, REGIONS + 0x1c));
    const alive = new Set<number>();
    for (let i = 0, at = THINGS; i < COUNT; i++, at += THING) if (word(ram, at + 0x5c) !== 0) alive.add(word(ram, at + 0x5e));
    this.ask(cameraX, cameraY, alive);
    const pieces: number[] = [];
    let at = long(ram, HEAD + 0x10) & 0xffff;
    for (let n = 0; at !== 0 && n < 64; n++, at = long(ram, at + 0x10) & 0xffff) {
      if ((word(ram, at + 0x22) & 0xc0) === 0) readPieces(ram, rom, at, pieces);
    }
    for (let i = 0; i < pieces.length; i += 4) {
      if (((pieces[i] + 128) & 0xffff) >= LISTED) this.add(pieces[i], pieces[i + 1], pieces[i + 2], pieces[i + 3]);
    }
    for (const [number, w] of this.waiting) {
      if (alive.has(number)) continue;
      for (let i = 0; i < w.pieces.length; i += 4)
        this.add(w.pieces[i] + w.x - cameraX, w.pieces[i + 1] - cameraY, w.pieces[i + 2], w.pieces[i + 3]);
    }
  }

  private add(x: number, y: number, size: number, attr: number): void {
    if (this.nextCount >= MAX || y <= -32 || y >= 224 || x <= -this.left - 32 || x >= 320 + this.right || (x >= 0 && x <= 288)) return;
    this.next.set([x, y, size, attr], this.nextCount++ * 4);
  }

  /** Looks again when the camera has gone 8 pixels or something came or went. */
  private ask(cameraX: number, cameraY: number, alive: Set<number>): void {
    const key = (cameraX >> 3) + "," + (cameraY >> 3) + "," + (this.left > 0) + (this.right > 0) + [...alive].join();
    if (key === this.asked) return;
    this.asked = key;
    const before = this.waiting;
    this.waiting = new Map();
    if (this.right > 0) this.look(SHIFT, cameraX, cameraY, alive, before);
    if (this.left > 0) this.look(-SHIFT, cameraX, cameraY, alive, before);
  }

  private look(shift: number, cameraX: number, cameraY: number, alive: Set<number>, before: Map<number, Waiting>): void {
    const { rom, ram: live } = this.machine;
    this.twin ??= new Genesis(askingCopy(rom));
    const { ram } = this.twin;
    ram.set(live);
    const region = word(ram, LIST_REGION) + 0x10;
    if (region < REGIONS) return;
    const put = (at: number, v: number): void => {
      ram[at] = v >> 8;
      ram[at + 1] = v;
    };
    const place = word(ram, region);
    put(FILLING, 1);
    // Nothing that comes by the clock.
    put(CLOCK, 1);
    put(region, place + shift);
    if (!this.call(COME_IN)) return;
    put(region, place);
    // Only what has just come takes a turn.
    const come: number[] = [];
    for (let i = 0, at = THINGS; i < COUNT; i++, at += THING) {
      const number = word(ram, at + 0x5e);
      if (word(ram, at + 0x5c) !== 0 && word(live, at + 0x5c) === 0 && !alive.has(number)) come.push(at);
    }
    if (come.length === 0) return;
    let last = HEAD;
    for (const at of [...come, 0]) {
      ram.set(at === 0 ? [0, 0, 0, 0] : [0, 255, at >> 8, at & 255], last + 0x72);
      last = at;
    }
    if (!this.call(TAKE_TURNS)) return;
    for (const at of come) {
      const number = word(ram, at + 0x5e);
      const known = before.get(number);
      if (known) {
        this.waiting.set(number, known);
        continue;
      }
      if ((word(ram, at + 0x22) & 0xc0) !== 0 || word(ram, at + 0x5c) === 0) continue;
      const pieces: number[] = [];
      readPieces(ram, rom, at, pieces);
      for (let i = 1; i < pieces.length; i += 4) pieces[i] += cameraY;
      if (pieces.length > 0) this.waiting.set(number, { x: cameraX, pieces });
    }
  }

  private call(pc: number): boolean {
    const { ram, cpu } = this.twin!;
    // A return address of 0 on the stack, below the game's own.
    const sp = ((this.machine.cpu.r[15] & 0xffff) - 0x104) & 0xfffe;
    ram.fill(0, sp, sp + 4);
    cpu.r[12] = 0xc00000 | 0;
    cpu.r[13] = 0xff7ffe | 0;
    cpu.r[15] = 0xffff0000 | sp;
    cpu.setSR(0x2700);
    cpu.pc = pc;
    for (let steps = 0; cpu.pc !== 0 && steps < STEPS && !cpu.halted; steps++) cpu.step();
    return cpu.pc === 0;
  }
}

/** A thing's sprites as the game's routine lists them ($997A), before it leaves any out: x, y, size and attributes of each. */
export function readPieces(ram: Uint8Array, rom: Uint8Array, at: number, out: number[]): void {
  const x0 = s16(word(ram, at + 0x2c)) - 128;
  const y0 = s16(word(ram, at + 0x2e)) - 128;
  const base = word(ram, at + 0xc);
  if (word(ram, at + 0x22) & 4) {
    out.push(x0, y0, ram[at + 0x84] & 15, (base + word(ram, at + 0x86)) & 0xffff);
    return;
  }
  const picture = long(ram, at + 4) & 0xffffff;
  if (picture >= NO_PICTURE[0] && picture < NO_PICTURE[1]) return;
  const bytes = picture >= 0xff0000 ? ram : rom;
  let p = picture >= 0xff0000 ? picture & 0xffff : picture;
  const look = word(ram, at + 0x20);
  const turned = word(ram, TURNED);
  for (let n = 0; n < 80 && p + 5 < bytes.length; n++) {
    let tile = bytes[p++];
    if (tile >= 0xf8) return;
    if (tile >= 0xf0) tile = (tile << 8) | bytes[p++];
    const dx = (bytes[p++] << 24) >> 24;
    const dy = (bytes[p++] << 24) >> 24;
    const shape = bytes[p++];
    const x = look & 0x800 ? x0 - dx - ((shape & 12) * 2 + 8) : x0 + dx;
    const y = look & 0x1000 ? y0 - dy - ((shape & 3) * 8 + 8) : y0 + dy;
    out.push(x, y, shape & 15, (((base + tile) & 0x7ff) | look) ^ turned ^ ((shape << 7) & 0x7800));
  }
}
