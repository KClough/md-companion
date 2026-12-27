// The things beside the console's picture. The game keeps everything alive for a good way past its picture, but lists
// the sprites only of what is within 96 pixels of it. Its builder ($14CA in the checked cartridge) is watched here: what
// it leaves out for being too far is listed too, and a piece whose place does not fit the chip's nine bits gets its whole
// place. What the scene has still to start, an enemy or a crate more than 64 pixels past the picture, is started here
// first, on a second processor and a copy of work RAM, by the game's own routines, to see how it stands. It stands still
// until the game starts it. The console's memory is not touched.
import type { Genesis } from "../../machine/src/genesis.ts";
import { s8, s16, u16, u32 } from "../shared/bytes.ts";
import { scratchCpu } from "../shared/scratchcpu.ts";
import { CAMERA_X, CAMERA_Y, SHAKE, fixtures } from "./level.ts";

/** A list is begun (two places), a thing has been asked about its flags, and the picture's interrupt. */
const BEGIN = [0x149a, 0x2b2a];
const ASKED = 0x14e6;
const INTERRUPT = 0x522;
/** By number of a picture: where its pieces are, from the table's start. */
const PICTURES = 0x43222;
/** Bytes before the pieces of a picture: the box it is hit in. */
const HEAD = 4;
/** In a thing: its flags, look, picture, place. */
const LOOK = 8;
const PICTURE = 0xa;
const X = 0x20;
const Y = 0x24;
const FAR = 0x80;
const HIDDEN = 0x800;
const MAX = 160;

/** The scene's enemies: place, flags (the first bit: started) and kind, 8 bytes each. */
const ENEMIES = 0x3810;
const ENEMY_COUNT = 32;
const STARTED = 0x8000;
/** An enemy who comes again and again from out of sight. */
const AGAIN = 0x1000;
/** One bit for each of the scene's fixtures: started, or done with. */
export const FIXTURES_OUT = 0x3808;
/** Empties the lists of things; one turn of the enemies, and one of the fixtures, each starting what is near. */
const EMPTY = 0x13d8;
const ENEMY_TURN = 0x125d2;
const FIXTURE_TURN = 0x26f42;
/** The game's lists of things, in the order they are drawn: a pointer each, 6 bytes apart. */
const LISTS = [0x5ebc, 0x5ec2, 0x5ec8, 0x5ece, 0x5ed4, 0x5eda, 0x5ee0, 0x5ee6, 0x5eec];
const PLAYER = 0x5ec2;
const NEXT = 0x50;
const SIZE = 0x54;
const STEPS = 60000;

interface Rest {
  /** Things as the game keeps them, after two turns. */
  things: Uint8Array[];
}

class List {
  /** By sprite number: the place across, in the picture, of the thing it belongs to. */
  readonly across = new Int16Array(80);
  count = 0;
  readonly entries = new Int16Array(MAX * 4);
  cameraX = 0;
  cameraY = 0;
}

export class Pieces {
  private making = new List();
  /** The list that belongs to the picture being shown. */
  shown = new List();
  /** Pixels wanted beside the console's picture. */
  left = 0;
  right = 0;
  /** The scene the resting things are of. */
  scene = -1;
  private readonly rest = new Map<number, Rest>();
  private second: ReturnType<typeof scratchCpu> | null = null;
  private readonly machine: Genesis;

  constructor(machine: Genesis) {
    this.machine = machine;
    const { ram, cpu } = machine;
    for (const pc of BEGIN)
      machine.onExec(pc, () => {
        const { making } = this;
        making.count = 0;
        making.across.fill(0);
        making.cameraX = s16(ram, CAMERA_X);
        making.cameraY = s16(ram, CAMERA_Y) + s16(ram, SHAKE);
      });
    machine.onExec(ASKED, () => {
      const thing = cpu.r[8] & 0xffff;
      const { making } = this;
      // D2 has the two flags that keep a thing off the list, D6 the number of the next piece.
      if ((cpu.r[2] & (FAR | HIDDEN)) === 0) making.across.fill(s16(ram, thing + X) - making.cameraX, cpu.r[6] & 0xff);
      else if (!(cpu.r[2] & HIDDEN) && this.left + this.right > 0) this.add(making, ram, thing);
    });
    machine.onExec(INTERRUPT, () => {
      const { making, shown } = this;
      shown.count = making.count;
      shown.cameraX = making.cameraX;
      shown.cameraY = making.cameraY;
      shown.entries.set(making.entries);
      shown.across.set(making.across);
      if (this.left + this.right > 0 && this.scene >= 0) this.resting(shown);
    });
  }

  /** After a jump to a saved moment, a rewind above all: nothing listed before holds. */
  forget(): void {
    this.making.count = this.shown.count = 0;
    this.making.across.fill(0);
    this.shown.across.fill(0);
    this.rest.clear();
  }

  /** The builder's own sums for a thing. */
  private add(list: List, ram: Uint8Array, thing: number): void {
    const { rom } = this.machine;
    const x = s16(ram, thing + X) - list.cameraX;
    const y = s16(ram, thing + Y) - list.cameraY;
    if (y < -64 || y > 288 || x < -this.left - 96 || x > 416 + this.right) return;
    const picture = u16(ram, thing + PICTURE);
    if (picture === 0 || picture > 0x3c0) return;
    const look = u16(ram, thing + LOOK);
    let at = PICTURES + HEAD + u16(rom, PICTURES + picture * 2);
    for (let last = false; !last && list.count < MAX; at += 6) {
      const size = rom[at + 4] >> 1;
      let dx = s8(rom, at);
      let dy = s8(rom, at + 1);
      if (look & 0x800) dx = -(dx + 8 * (((size >> 2) & 3) + 1));
      if (look & 0x1000) dy = -(dy + 8 * ((size & 3) + 1));
      const entry = ((u16(rom, at + 2) + (look & 0x7ff)) ^ (look & 0xf800)) & 0xffff;
      list.entries.set([x + dx, y + dy, size, entry], list.count++ * 4);
      last = rom[at + 5] !== 0;
    }
  }

  private resting(list: List): void {
    const { ram, rom } = this.machine;
    const from = list.cameraX - this.left - 64;
    const to = list.cameraX + 320 + this.right + 64;
    const show = (key: number, x: number, y: number, start: () => Rest): void => {
      if (x < from || x > to || Math.abs(y - list.cameraY - 112) > 200) return;
      let rest = this.rest.get(key);
      if (!rest) this.rest.set(key, (rest = start()));
      for (const thing of rest.things) this.add(list, thing, 0);
    };
    for (let i = 0, at = ENEMIES; i < ENEMY_COUNT; i++, at += 8) {
      if (u16(ram, at + 4) & (STARTED | AGAIN)) continue;
      const [x, y] = [s16(ram, at), s16(ram, at + 2)];
      show(i, x, y, () => this.start(ENEMY_TURN, i, x, y));
    }
    const out = u32(ram, FIXTURES_OUT);
    for (const f of fixtures(rom, this.scene)) {
      if ((out >>> f.number) & 1) continue;
      show(ENEMY_COUNT + f.number, f.x, f.y, () => this.start(FIXTURE_TURN, f.number, f.x, f.y));
    }
  }

  /** Lets the game's routine start one thing alone, with the camera beside it, and gives it a second turn. */
  private start(turn: number, number: number, x: number, y: number): Rest {
    this.second ??= scratchCpu(this.machine.rom);
    const { bytes } = this.second;
    bytes.set(this.machine.ram);
    const put = (at: number, v: number): void => {
      bytes[at] = v >> 8;
      bytes[at + 1] = v;
    };
    if (!this.call(EMPTY)) return { things: [] };
    // The scene is under way, and it is a moment when things start.
    for (const at of [0x20, 0x22, 0x28]) put(at, 0);
    bytes[0x39f7] &= ~1;
    put(CAMERA_X, x - 300);
    put(CAMERA_Y, y - 150);
    // Everything else has started already.
    for (let i = 0; i < ENEMY_COUNT; i++) if (turn !== ENEMY_TURN || i !== number) put(ENEMIES + i * 8 + 4, STARTED);
    const mask = turn === FIXTURE_TURN ? ~(1 << number) : -1;
    put(FIXTURES_OUT, mask >> 16);
    put(FIXTURES_OUT + 2, mask);
    const player = u16(bytes, PLAYER + 2);
    put(player + X, x - 150);
    put(player + Y, y);
    if (!this.call(turn) || !this.call(turn)) return { things: [] };
    const things: Uint8Array[] = [];
    for (const list of LISTS) {
      if (list === PLAYER) continue;
      for (let p = list, n = 0; u16(bytes, p) === 0xff && n < 12; n++) {
        const at = u16(bytes, p + 2);
        if (at < 0x412e || at + SIZE > 0x5eb6) break;
        const thing = bytes.slice(at, at + SIZE);
        // Alive, to be seen, and where the scene has it.
        const seen = (u16(thing, 0) & (STARTED | HIDDEN)) === STARTED;
        if (seen && Math.abs(s16(thing, X) - x) <= 24 && Math.abs(s16(thing, Y) - y) <= 48) things.push(thing);
        p = at + NEXT;
      }
    }
    return { things };
  }

  private call(pc: number): boolean {
    const { cpu, bytes } = this.second!;
    const stack = 0xfe00;
    bytes.fill(0, stack, stack + 4);
    cpu.r[15] = 0xff0000 | stack;
    cpu.r[11] = u32(bytes, PLAYER);
    cpu.pc = pc;
    for (let steps = 0; cpu.pc !== 0 && steps < STEPS && !cpu.halted; steps++) cpu.step();
    return cpu.pc === 0;
  }
}
