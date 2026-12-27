// What the stage has still to start. The game goes through a list of the stage's hostages and enemies in work RAM and
// starts each when it is 64 pixels beside the picture. A wider picture shows more than that, so each is started here
// first, on a second processor and a copy of work RAM, by the game's own routines and for one turn, to see how it
// stands. It stands still until the game starts it. The console's memory is not touched.
import type { Genesis } from "../../machine/src/genesis.ts";
import { scratchCpu } from "../shared/scratchcpu.ts";
import { long, s16, stageLines, stageNumber, word } from "./map.ts";

/** The list: 8 bytes each: marks, number, kind, a detail, the place across and down. A word of ones ends it. */
export const LIST = 0x3080;
const ENTRIES = 64;
/** Marks: rescued or beaten, and started. */
export const OVER = 1;
export const STARTED = 2;
/** Not 0: the game starts nothing more (a guardian's coming). */
const HELD = 0x101e;
const CAMERA_X = 0x1f84;
const CAMERA_Y = 0x1f86;
/** Starts the thing of list entry A3 in slot A1, at D5; gives the thing A0 its turn. */
const START = 0x12238;
const TURN = 0xe9be;
const STARTER = 0xff104e;
/**
 * Enemies that come when the player reaches a line. Their list in work RAM is as the first, with a mark for one that
 * came before and waits where it was left. In the cartridge, by round and stage, 6 bytes each: the way the player goes
 * (0 right, 1 left), the depth he walks at and the line; then the kind, the place, and for whom.
 */
const COMERS = 0x3280;
const LEFT_BEHIND = 4;
const PLAYER_X = 0x1360;
const PLAYER_DEPTH = 0x135c;
/** Kinds from here on are guardians and what goes with them. */
const GUARDIANS = 0x50;
/** Frames pass before the game has gone through its list: the enemy is still ours this far past the line. */
const LATE = 16;
/** Starts the thing of entry A2 in slot A1, D4 as the cartridge has it. */
const COME = 0x12058;
/** Not 0 while the game plays by itself before the title; and the level chosen in its menu, 0 to 2. */
const DEMO = 0xd0c;
const LEVEL = 0xca2;
const SLOT = 0x1500;
const SLOT_SIZE = 0x78;
const STEPS = 6000;
export class Resting {
  private readonly machine: Genesis;
  private second: ReturnType<typeof scratchCpu> | null = null;
  /** By number in the list, kind and place: the thing after its first turn, or null where it cannot be shown. */
  private readonly seen = new Map<number, Uint8Array | null>();

  constructor(machine: Genesis) {
    this.machine = machine;
  }

  forget(): void {
    this.seen.clear();
  }

  /** Draws what rests between `from` and `to`, counted from the console's left edge. */
  draw(from: number, to: number, draw: (thing: Uint8Array, x: number, y: number) => void): void {
    const { ram } = this.machine;
    if (word(ram, HELD) !== 0) return;
    for (let i = 0, at = LIST; i < ENTRIES && word(ram, at) !== 0xffff; i++, at += 8) {
      const x = s16(word(ram, at + 4) - word(ram, CAMERA_X));
      const y = s16(word(ram, at + 6) - word(ram, CAMERA_Y));
      if (ram[at] & (OVER | STARTED) || !ram[at + 2] || x < from || x > to || y < -64 || y > 288) continue;
      this.show(i, at, 0, x, y, draw);
    }
    this.comers(from, to, draw);
  }

  /**
   * An enemy that is to come from past the edge the player walks to is shown standing there. One that comes from
   * behind him, or in the console's picture, cannot be: he would have walked past it.
   */
  private comers(from: number, to: number, draw: (thing: Uint8Array, x: number, y: number) => void): void {
    const { ram, rom } = this.machine;
    const stage = stageNumber(ram);
    if (stage < 0) return;
    let line = stageLines(rom, stage);
    const player = word(ram, PLAYER_X);
    for (let i = 0, at = COMERS; i < ENTRIES && word(ram, at) !== 0xffff && line + 6 <= rom.length; i++, at += 8, line += 6) {
      const x = s16(word(ram, at + 4) - word(ram, CAMERA_X));
      const y = s16(word(ram, at + 6) - word(ram, CAMERA_Y));
      if (ram[at] & (OVER | STARTED) || !ram[at + 2] || ram[at + 2] >= GUARDIANS || x < from || x > to || y < -64 || y > 288) continue;
      if (!(ram[at] & LEFT_BEHIND)) {
        const way = rom[line] >> 6;
        const reach = (word(rom, line) & 0x7ff) * 8;
        const past = word(ram, at + 4) - Math.max(reach - 128, 160);
        if (way > 1 || (way === 0 ? past < 320 || player >= reach + LATE : past > 0 || player <= reach - LATE)) continue;
        if (((rom[line] >> 3) & 7) !== (ram[PLAYER_DEPTH + 1] & 7) || !this.forLevel(rom[line + 5] & 3)) continue;
      }
      this.show(ENTRIES + i, at, line, x, y, draw);
    }
  }

  private forLevel(whom: number): boolean {
    const { ram } = this.machine;
    const level = ram[DEMO] ? 0 : ram[LEVEL];
    return whom === 0 || (level === 0 ? whom < 2 : level === 1 ? whom < 3 : whom !== 1);
  }

  private show(
    number: number,
    entry: number,
    line: number,
    x: number,
    y: number,
    draw: (thing: Uint8Array, x: number, y: number) => void,
  ): void {
    const { ram } = this.machine;
    const known = number * 0x1000000 + ram[entry + 2] * 0x10000 + word(ram, entry + 4);
    let thing = this.seen.get(known);
    if (thing === undefined) {
      thing = this.start(entry, line);
      this.seen.set(known, thing);
    }
    if (thing) draw(thing, x + 128, y + 128);
  }

  /** `line` is 0 for the first list. */
  private start(entry: number, line: number): Uint8Array | null {
    const { ram, rom } = this.machine;
    this.second ??= scratchCpu(rom);
    const { bytes } = this.second;
    bytes.set(ram);
    bytes.fill(0, SLOT, SLOT + SLOT_SIZE);
    const x = word(ram, entry + 4);
    const y = word(ram, entry + 6);
    // The camera where the thing stands just inside the picture's right edge.
    const camera = x - 300;
    bytes[CAMERA_X] = camera >> 8;
    bytes[CAMERA_X + 1] = camera;
    const { r } = this.second.cpu;
    r[5] = (x << 16) | y;
    r[7] = 0;
    r[8] = STARTER;
    r[9] = 0xff0000 | SLOT;
    r[10] = r[11] = 0xff0000 | entry;
    if (line) r[4] = long(rom, line + 2);
    if (!this.call(line ? COME : START)) return null;
    r[8] = 0xff0000 | SLOT;
    if (!this.call(TURN)) return null;
    const thing = bytes.slice(SLOT, SLOT + SLOT_SIZE);
    const pictures = long(thing, 0xc) & 0xffffff;
    // Begun, not hidden, and where the list has it.
    if (!(thing[1] & 1) || thing[1] & 0x10 || pictures < 0x200 || pictures >= rom.length || Math.abs(s16(word(thing, 8) - x)) > 8)
      return null;
    return thing;
  }

  private call(pc: number): boolean {
    const { cpu, bytes } = this.second!;
    const stack = 0xfe00;
    bytes.fill(0, stack, stack + 4);
    cpu.r[15] = 0xff0000 | stack;
    cpu.pc = pc;
    for (let steps = 0; cpu.pc !== 0 && steps < STEPS && !cpu.halted; steps++) cpu.step();
    return cpu.pc === 0;
  }
}
