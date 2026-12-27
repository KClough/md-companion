// What still sleeps in a chapter. The game goes through a list of the chapter's things and wakes each when the camera
// has it 368 pixels to its right or 112 to its left. At a chapter's ends, and on a very wide screen, the picture shows
// more than that, so each is woken here first, on a second processor and a copy of work RAM, by the game's own routines
// and until it asks to be drawn, to see how it stands. It stands still until the game wakes it. Its tiles come from the
// cartridge, into a bank of our own. The console's memory is not touched.
import type { Genesis } from "../../machine/src/genesis.ts";
import { s16, u16, u32 } from "../shared/bytes.ts";
import { scratchCpu } from "../shared/scratchcpu.ts";
import { CAMERA_X, CAMERA_Y } from "./map.ts";
import { DRAW, ENTRY, LIST, NEXT, PICTURE, PICTURES, pieces, THING_SIZE, THINGS, THINGS_END, TYPE, X, Y } from "./sprites.ts";

/** The list: a place across and down and a number, 6 bytes each, by the place across. */
const SLEEPERS = 0xeb28;
const SLEEPERS_END = 0xfb28;
/** A bit for each number under $7000: got or beaten. */
const GONE = 0x24a;
/** Where the game wakes: from this far left of the camera to this far right. */
const BEHIND = 112;
const AHEAD = 368;
/** Puts the thing of list entry A0 into a free place. */
const WAKE = 0x140690;
/** A thing's routine, and its marks (bit 3: it has been drawn). */
const TURN = 0x0e;
const MARKS = 0x22;
/** Which of the changing places for tiles are taken, every second byte. */
const TAKEN = 0x1b6f;
/** Copies to video memory asked for: the source's low word, its high byte, and the place; 16 of each, and whose turn it is. */
const COPIES = 0x1b4e;
const COPY_BANK = 0x20;
const COPY_TO = 0x40;
const COPY_TURN = 0x1bae;
const TURNS = 12;
const STEPS = 4000;
/** Waking takes a while: this many in one frame. */
const AT_ONCE = 3;
const BANK_TILES = 0x800;
/** Set in a size: the tile is in our own bank. */
const OWN = 0x100;

/** Goes through what is still in the list between two places across: its place in work RAM, across, down and number. */
export function asleep(ram: Uint8Array, from: number, to: number, give: (at: number, x: number, y: number, type: number) => void): void {
  // The first entry is an empty one, and one far to the right ends the list.
  for (let at = SLEEPERS + 6; at < SLEEPERS_END; at += 6) {
    const x = u16(ram, at);
    if (x >= to) return;
    const type = u16(ram, at + 4);
    if (x < from || type >= 0x8000 || (type < 0x7000 && ram[GONE + (type >> 3)] & (1 << (type & 7)))) continue;
    give(at, x, s16(ram, at + 2), type);
  }
}

/** A thing as it stands when it wakes: four numbers a piece, with places counted from the thing's. */
type Stance = number[];

export class Resting {
  readonly bank = new Uint8Array(BANK_TILES * 32);
  private readonly machine: Genesis;
  private second: ReturnType<typeof scratchCpu> | null = null;
  private readonly seen = new Map<number, Stance | null>();
  /** By source in the cartridge: its first tile here. */
  private readonly tiles = new Map<number, number>();
  private free = 0;

  constructor(machine: Genesis) {
    this.machine = machine;
  }

  forget(): void {
    this.seen.clear();
    this.tiles.clear();
    this.free = 0;
  }

  /** Gives the pieces of what sleeps between `from` and `to`, counted from the camera, with places in the chapter. */
  draw(from: number, to: number, give: (x: number, y: number, size: number, entry: number) => void): void {
    const { ram } = this.machine;
    const camera = u16(ram, CAMERA_X);
    if (from >= -BEHIND && to <= AHEAD - 16) return;
    let woken = 0;
    asleep(ram, Math.max(0, camera + from), camera + to, (at, x, y, type) => {
      const awake = this.awake(type);
      // Awake but not drawn yet, its tiles still on their way: shown where it is by now.
      if (awake ? ram[awake + MARKS] & 8 : x >= camera - BEHIND && x < camera + AHEAD) return;
      const [nowX, nowY] = awake ? [s16(ram, awake + X), s16(ram, awake + Y)] : [x, y];
      const known = type * 0x10000 + x;
      let stance = this.seen.get(known);
      if (stance === undefined) {
        if (woken++ >= AT_ONCE) return;
        stance = this.wake(at, x, y, type);
        this.seen.set(known, stance);
      }
      if (stance) for (let i = 0; i < stance.length; i += 4) give(nowX + stance[i], nowY + stance[i + 1], stance[i + 2], stance[i + 3]);
    });
  }

  /** The place in work RAM of the thing with this number, or 0. */
  private awake(type: number): number {
    const { ram } = this.machine;
    for (let at = THINGS; at < THINGS_END; at += THING_SIZE) if (u16(ram, at + TYPE) === type) return at;
    return 0;
  }

  private wake(entry: number, x: number, y: number, type: number): Stance | null {
    const { ram, rom } = this.machine;
    this.second ??= scratchCpu(rom);
    const { bytes, cpu, ok } = this.second;
    const put = (at: number, v: number): void => {
      bytes[at] = v >> 8;
      bytes[at + 1] = v;
    };
    bytes.set(ram);
    bytes.fill(0, THINGS, THINGS_END);
    for (let at = THINGS; at < THINGS_END; at += THING_SIZE) put(at + TYPE, 0xffff);
    for (let i = 0; i < 26; i += 2) bytes[TAKEN + i] = 0;
    bytes[COPY_TURN] = 0;
    for (let i = 0; i < 32; i += 2) put(COPIES + COPY_TO + i, 0);
    // The camera where it wakes the thing from.
    put(CAMERA_X, Math.max(0, x - AHEAD + 8));
    put(CAMERA_Y, Math.max(0, y - 112));
    cpu.r[8] = (0xff0000 | entry) >> 0;
    if (!this.call(WAKE, false)) return this.failed();
    let thing = 0;
    for (let at = THINGS; at < THINGS_END && !thing; at += THING_SIZE) if (u16(bytes, at + TYPE) === type) thing = at;
    if (!thing) return null;
    const copies = new Map<number, number>();
    for (let turn = 0; turn < TURNS; turn++) {
      put(NEXT, 0xff);
      put(NEXT + 2, LIST);
      cpu.r[13] = 0xff0000 | thing;
      const drawn = this.call(u32(bytes, thing + TURN) & 0xffffff, true);
      if (!ok() || cpu.halted) return this.failed();
      for (let i = 0; i < 32; i += 2) {
        const to = u16(bytes, COPIES + COPY_TO + i);
        if (to !== 0) copies.set(to >> 5, (bytes[COPIES + COPY_BANK + i] << 16) | u16(bytes, COPIES + i));
        put(COPIES + COPY_TO + i, 0);
      }
      if (drawn) return this.stance(bytes, thing, x, y, copies);
      if (u16(bytes, thing + TYPE) !== type) return null;
    }
    return null;
  }

  private stance(bytes: Uint8Array, thing: number, x: number, y: number, copies: Map<number, number>): Stance | null {
    const { rom } = this.machine;
    const entry = u16(bytes, thing + ENTRY);
    const source = copies.get(entry & 0x7ff);
    let own = 0;
    let move = 0;
    if (source !== undefined) {
      const at = this.keep(source);
      if (at < 0) return null;
      own = OWN;
      move = at - (entry & 0x7ff);
    }
    const out: Stance = [];
    const read = (at: number): number => (at < rom.length ? rom[at] : at >= 0xff0000 ? bytes[at & 0xffff] : 0xff);
    const [tx, ty] = [s16(bytes, thing + X) - x, s16(bytes, thing + Y) - y];
    pieces(read, u32(bytes, thing + PICTURES) & 0xffffff, bytes[thing + PICTURE], tx, ty, entry, (px, py, size, e) =>
      out.push(px, py, size | own, (e & 0xf800) | ((e + move) & 0x7ff)),
    );
    return out;
  }

  /** Copies a picture's tiles into the bank: a length in bytes, then the tiles. */
  private keep(source: number): number {
    const { rom } = this.machine;
    let at = this.tiles.get(source);
    if (at !== undefined) return at;
    const long = u16(rom, source);
    if (source + 2 + long > rom.length || long === 0 || this.free * 32 + long > this.bank.length) return -1;
    at = this.free;
    this.bank.set(rom.subarray(source + 2, source + 2 + long), at * 32);
    this.free += (long + 31) >> 5;
    this.tiles.set(source, at);
    return at;
  }

  private failed(): null {
    this.second = null;
    return null;
  }

  /** Runs a routine to its end, or until it asks for the thing to be drawn. True when what was asked for came about. */
  private call(pc: number, toDraw: boolean): boolean {
    const { cpu, bytes } = this.second!;
    const stack = 0xfff0;
    bytes.fill(0, stack, stack + 4);
    cpu.r[15] = 0xff0000 | stack;
    cpu.pc = pc;
    for (let steps = 0; cpu.pc !== 0 && steps < STEPS && !cpu.halted; steps++) {
      if (toDraw && cpu.pc === DRAW) return true;
      cpu.step();
    }
    return !toDraw && cpu.pc === 0;
  }
}
