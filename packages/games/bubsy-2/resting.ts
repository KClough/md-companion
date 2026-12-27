// What still sleeps in a level. The cartridge has a list of each level's things, by their place across, and work RAM one
// long for each: 0 while it sleeps, the thing's place while it is awake, -1 when it was got or beaten. The game wakes a
// thing 64 pixels left or right of the picture, or 32 above or below it. A bigger picture shows more than that, so each is
// made here first, on a second processor and a copy of work RAM, by the game's own routines. It stands in its first frame
// until the game wakes it. Its tiles are kept in a bank of our own. The console's memory is not touched.
import type { Genesis } from "../../machine/src/genesis.ts";
import { s16, u16, u32 } from "../shared/bytes.ts";
import { scratchCpu } from "../shared/scratchcpu.ts";
import { CAMERA_X, CAMERA_Y } from "./map.ts";
import {
  ENTRIES,
  FIRST,
  FRAME,
  LAST_THING,
  LIST,
  LIVE,
  NEXT_FRAME,
  NO_FRAME,
  SCREEN_X,
  SCREEN_Y,
  THING_SIZE,
  THINGS,
  THINGS_END,
  TYPE,
  X,
  Y,
} from "./sprites.ts";

/** The level's list in the cartridge: type, across, down; type 0 ends it. */
const PLACES = 0x2dbc;
const STATES = 0x0d76;
const GONE = 0xffffffff;
/** Asleep, but touched before: a flag that has been passed. And the same, awake. */
const PASSED = 0xfffffffe;
const PASSED_AWAKE = 0xfffffffd;
const [FIRST_AWAKE, LAST_AWAKE] = [0xff0000 | THINGS, 0xff0000 | THINGS_END];
const MOST = 500;
/** Makes a thing of a type at a place; sends a frame's tiles; lists a thing's pieces with their tiles; lists their places. */
const MAKE = 0xe55a;
const DRAW_NEW = 0xdce6;
const SHOW_NEW = 0xde70;
const SHOW = 0xdfc8;
/** Round things of one 16-pixel piece: they share tiles that are always in video memory. */
const [ORB, ORBS_END] = [0x22, 0x81];
/** Which entries of the list and which tiles are taken. */
const TAKEN: readonly (readonly [number, number])[] = [
  [0x3148, 80],
  [0x3306, 128],
];
/** Tiles of things on their way to the chip, and the tile they are for. */
const TILES = 0x4000;
const FIRST_TILE = 0x600;
const LAST_TILE = 0x780;
const STACK = 0xfff0;
const STEPS = 40000;
/** Making one takes a while: this many in one frame. */
const AT_ONCE = 2;
const BANK_TILES = 0x800;
/** Set in a size: the tile is in our own bank. */
const OWN = 0x100;

/**
 * Goes through all that is still in this level: type, place in the list, whether it was passed, where in work RAM it is
 * while it is awake (or 0), and its number in the list.
 */
export function everything(
  ram: Uint8Array,
  rom: Uint8Array,
  give: (type: number, x: number, y: number, passed: boolean, thing: number, n: number) => void,
): void {
  const list = u32(ram, PLACES);
  if (list === 0 || list + MOST * 6 > rom.length) return;
  for (let n = 0; n < MOST; n++) {
    const type = u16(rom, list + n * 6);
    if (type === 0) return;
    const state = u32(ram, STATES + n * 4);
    if (state === GONE) continue;
    const awake = state >= FIRST_AWAKE && state < LAST_AWAKE;
    const passed = state === PASSED || state === PASSED_AWAKE;
    give(type, u16(rom, list + n * 6 + 2), u16(rom, list + n * 6 + 4), passed, awake ? state & 0xffff : 0, n);
  }
}

/** A thing as it is made: four numbers a piece, with places counted from the thing's. */
type Stance = number[];

export class Resting {
  readonly bank = new Uint8Array(BANK_TILES * 32);
  private readonly machine: Genesis;
  private second: ReturnType<typeof scratchCpu> | null = null;
  private readonly seen = new Map<number, Stance | null>();
  /** By frame in the cartridge: its first tile here. */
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

  /** Gives the pieces of what sleeps in a part of the level. */
  draw(left: number, top: number, right: number, bottom: number, give: (x: number, y: number, size: number, entry: number) => void): void {
    const { ram, rom } = this.machine;
    let made = 0;
    everything(ram, rom, (type, x, y, passed, thing, n) => {
      if (thing) {
        // Awake, but the game shows it only from its next turn on.
        if (u32(ram, thing + FRAME) !== NO_FRAME || u16(ram, thing + TYPE) !== type) return;
        [x, y] = [s16(ram, thing + X), s16(ram, thing + Y)];
      } else if (passed && u32(ram, STATES + n * 4) === PASSED_AWAKE) return;
      if (x < left || x > right || y < top || y > bottom) return;
      const key = n * 2 + (passed ? 1 : 0);
      let stance = this.seen.get(key);
      if (stance === undefined) {
        if (made++ >= AT_ONCE) return;
        stance = this.make(type, x, y, passed);
        this.seen.set(key, stance);
      }
      if (stance) for (let i = 0; i < stance.length; i += 4) give(x + stance[i], y + stance[i + 1], stance[i + 2], stance[i + 3]);
    });
  }

  private make(type: number, x: number, y: number, passed: boolean): Stance | null {
    const { ram, rom } = this.machine;
    this.second ??= scratchCpu(rom);
    const { bytes, ok } = this.second;
    const put = (at: number, v: number): void => {
      bytes[at] = v >> 8;
      bytes[at + 1] = v;
    };
    bytes.set(ram);
    bytes.fill(0, THINGS + THING_SIZE, THINGS_END);
    for (const [at, long] of TAKEN) bytes.fill(0, at, at + long);
    bytes.fill(0, LIST, LIST + ENTRIES * 8);
    // In the middle of the picture, so that no piece is put away for being outside it.
    put(CAMERA_X, x - 160);
    put(CAMERA_Y, y - 112);
    put(LAST_THING, 0xff);
    put(LAST_THING + 2, THINGS);
    if (!this.call(MAKE, [type, x, y])) return this.failed();
    let thing = 0;
    for (let at = THINGS + THING_SIZE; at < THINGS_END && !thing; at += THING_SIZE) if (bytes[at] & LIVE) thing = at;
    if (!thing) return null;
    const orb = type >= ORB && type <= ORBS_END;
    let frame = u32(bytes, thing + NEXT_FRAME);
    // A flag that has been passed shows the frame after its first.
    if (passed) frame += 0x1a;
    if (orb) {
      // Making one can move it aside after its place on the screen is set.
      put(thing + SCREEN_X, u16(bytes, thing + X) - u16(bytes, CAMERA_X));
      put(thing + SCREEN_Y, u16(bytes, thing + Y) - u16(bytes, CAMERA_Y));
    } else {
      put(thing + FRAME, frame >> 16);
      put(thing + FRAME + 2, frame);
      if (passed && !this.call(DRAW_NEW, [0xff, thing, frame >> 16, frame])) return this.failed();
      if (!this.call(SHOW_NEW, [0xff, thing])) return this.failed();
    }
    if (!this.call(SHOW, [0xff, thing]) || !ok()) return this.failed();
    const out: Stance = [];
    let own = -1;
    const first = u16(bytes, thing + FIRST);
    const count = u16(rom, frame + 0x0a);
    for (let n = first; n < first + count && n < ENTRIES; n++) {
      const at = LIST + n * 8;
      if (u16(bytes, at) === 0) continue;
      const size = bytes[at + 2];
      const entry = u16(bytes, at + 4);
      const tile = entry & 0x7ff;
      const place = [s16(bytes, at + 6) - 128 - 160, s16(bytes, at) - 128 - 112];
      if (tile < FIRST_TILE || tile >= LAST_TILE) out.push(place[0], place[1], size, entry);
      else {
        const long = ((size & 3) + 1) * (((size >> 2) & 3) + 1);
        // One frame's pieces stand one after the other in the bank.
        if (own < 0) {
          own = this.tiles.get(frame) ?? -1;
          if (own < 0) {
            if (this.free + count * long > BANK_TILES) {
              this.forget();
              return null;
            }
            own = this.free;
            this.free += count * long;
            this.tiles.set(frame, own);
          }
        }
        const to = own + (n - first) * long;
        const from = TILES + (tile - FIRST_TILE) * 32;
        this.bank.set(bytes.subarray(from, from + long * 32), to * 32);
        out.push(place[0], place[1], size | OWN, (entry & 0xf800) | to);
      }
    }
    return out;
  }

  private failed(): null {
    this.second = null;
    return null;
  }

  /** Runs a routine of the game to its end, with these words as what it is given. */
  private call(pc: number, given: readonly number[]): boolean {
    const { cpu, bytes } = this.second!;
    bytes.fill(0, STACK - 4, STACK);
    given.forEach((v, i) => {
      bytes[STACK + i * 2] = v >> 8;
      bytes[STACK + i * 2 + 1] = v;
    });
    cpu.r[15] = 0xff0000 | (STACK - 4);
    cpu.pc = pc;
    for (let steps = 0; cpu.pc !== 0 && steps < STEPS && !cpu.halted; steps++) cpu.step();
    return cpu.pc === 0;
  }
}
