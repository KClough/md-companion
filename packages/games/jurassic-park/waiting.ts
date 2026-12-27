// What is placed in a level and not made yet. The game goes through a list in work RAM and makes a thing when its place
// comes within 50 pixels of the picture. A wider picture shows more than that, so the thing is made here first, on a
// second processor and a copy of work RAM, by the game's own routine and for one turn, to see how it stands. It stands
// still until the game makes it. The console's memory is not touched.
import type { Genesis } from "../../machine/src/genesis.ts";
import { scratchCpu } from "../shared/scratchcpu.ts";
import { SPRITES, THING_COUNT, THING_SIZE, THINGS, u16, u32 } from "./memory.ts";

/** In a record: turns until it is looked at again (bit 15: made; $7FFF: over), its number, the routine that makes it. */
const STATE = 0;
const INDEX = 2;
const MAKE = 4;
/** Its place in pixels, or with the first flag the corner and the far corner of a room that calls it. */
const X = 0x0c;
const Y = 0x0e;
const FAR_X = 0x10;
const FAR_Y = 0x12;
/** How many are still to come. */
export const LEFT = 0x18;
const FLAGS = 0x19;
const OVER = 0x7000;

/** One turn of a thing's own script. */
const TURN = 0x2b94;
/** The sprite list of a thing that has none yet. */
const NOTHING = 0x46b24;
/** Which tiles of video memory are taken. */
const TILES_TAKEN = 0x21a8;
const TILES_TAKEN_END = 0x2438;
const STEPS = 20000;

/** The game has made it, or will. */
export const present = (ram: Uint8Array, at: number): boolean => (u16(ram, at + STATE) & 0x8000) !== 0 || ram[at + LEFT] > 0;

export class Waiting {
  private readonly machine: Genesis;
  private second: ReturnType<typeof scratchCpu> | null = null;
  /** By number and place: the things as they stand after a turn. */
  private readonly seen = new Map<string, Uint8Array[]>();

  constructor(machine: Genesis) {
    this.machine = machine;
  }

  forget(): void {
    this.seen.clear();
  }

  /** The things of the record at `at` where it lies in this part of the level, in pixels, and is not made. */
  near(at: number, west: number, north: number, east: number, south: number): readonly Uint8Array[] {
    const { ram } = this.machine;
    const state = u16(ram, at + STATE);
    if (state >= OVER || !ram[at + LEFT]) return [];
    const [x, y] = [u16(ram, at + X), u16(ram, at + Y)];
    const room = (ram[at + FLAGS] & 1) !== 0;
    if (x > east || y > south || (room ? u16(ram, at + FAR_X) : x) < west || (room ? u16(ram, at + FAR_Y) : y) < north) return [];
    const key = `${u32(ram, at + MAKE)} ${u16(ram, at + INDEX)} ${x} ${y}`;
    let things = this.seen.get(key);
    if (!things) {
      things = this.make(at);
      this.seen.set(key, things);
    }
    return things;
  }

  private make(at: number): Uint8Array[] {
    const { ram, rom } = this.machine;
    this.second ??= scratchCpu(rom);
    const { bytes, cpu } = this.second;
    bytes.set(ram);
    const index = u16(ram, at + INDEX);
    // Room for it, whatever is alive: all but the player and the status display make way.
    for (let i = 2; i < THING_COUNT; i++) bytes.fill(0, THINGS + i * THING_SIZE, THINGS + (i + 1) * THING_SIZE);
    bytes.fill(0, TILES_TAKEN, TILES_TAKEN_END);
    cpu.r[0] = 0;
    cpu.r[7] = index;
    cpu.r[13] = 0xff0000 | at;
    if (!this.call(u32(ram, at + MAKE) & 0xffffff)) return [];
    const things: Uint8Array[] = [];
    for (let i = 2, thing = THINGS + 2 * THING_SIZE; i < THING_COUNT; i++, thing += THING_SIZE) {
      if (!u16(bytes, thing)) continue;
      cpu.r[8] = 0xff0000 | thing;
      if (!this.call(TURN)) continue;
      const list = u32(bytes, thing + SPRITES) & 0xffffff;
      if (list === NOTHING || list < 0x200 || list >= rom.length) continue;
      things.push(bytes.slice(thing, thing + THING_SIZE));
    }
    return things;
  }

  private call(pc: number): boolean {
    const { cpu, bytes } = this.second!;
    const stack = 0xf800;
    bytes.fill(0, stack, stack + 4);
    cpu.r[15] = 0xff0000 | stack;
    cpu.pc = pc;
    for (let steps = 0; cpu.pc !== 0 && steps < STEPS && !cpu.halted; steps++) cpu.step();
    return cpu.pc === 0;
  }
}
