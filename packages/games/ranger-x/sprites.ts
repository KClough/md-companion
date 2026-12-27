// What stands past the edges of the console's picture. The game keeps nearly every object of a stage moving far outside
// it (512 pixels from the picture's middle for most) and hands each piece of each one to one of two short routines, which
// throw away what lies more than 32 pixels outside. The pieces are caught there, with the game's own place, pose and
// colours, and belong to the picture the game sends the rest of the list for. Three kinds of thing stand still nearer
// than that: the game passes them over, and draws nothing, while they are more than 200 pixels from the picture's middle.
// They are drawn here where they stand, from their own records. The game's memory is only read.
import type { Genesis } from "../../machine/src/genesis.ts";
import { u16 as word, u32 as long } from "../shared/bytes.ts";
import { BEAM, findWords, THING_COUNT, THING_SIZE, THINGS, USING, WEAPON } from "./memory.ts";

const MAX = 320;
/** The beam breaks out after so many turns of its count; its tiles are the last ones of video memory. */
const FIRES = 0x40;
const BEAM_TILES = 0x7d0;
/** Pieces in the game's list so far. */
const COUNT = 0xc8aa;
/** That list, as the chip will have it. */
const LIST = 0xc8ac;
/** The chip counts from 128 pixels outside the picture. */
const BIAS = 128;
/** The least and most the routines take, up and down. */
const TOP = 0x60;
const BOTTOM = 0x160;
/** Pieces of a wreck may fly off much farther than any picture reaches. */
const FARTHEST = 1200;
/** Frames whose list is kept, so that Rewind has them. */
const KEPT = 1200;

/** The picture's middle, and its corner as the chip counts, as this turn of the things takes them. */
const MIDDLE_X = 0xc822;
const MIDDLE_Y = 0xc824;
const CORNER_X = 0xc120;
const CORNER_Y = 0xc122;
/** The turns played, and the first tile of each kind's drawings (none: all ones). */
const TURNS = 0xc14e;
const DRAWINGS = 0xd4be;
/** The kinds that stand still so near: a lamp that swings, a walker, a crawler on wheels. */
const LAMP = 4;
const WALKER = 5;
const CRAWLER = 28;
/** The lamp's drawings are those of its twin, the kind before it. */
const LAMP_DRAWINGS = DRAWINGS + (LAMP - 1) * 2;

const s16 = (v: number): number => (v << 16) >> 16;

/** The routine for one piece, the end of the one for several, the start of a list, and the sending. */
const CODE = {
  piece: [0x48e7, 0x1020, 0x0c40, 0x0060, 0x6d4c],
  several: [0x5849, 0x60e2],
  start: [0x45f9, 0x00ff, 0xc8ac, 0x34fc, 0x0001, 0x34fc, 0x0000],
  sent: [0x207c, 0x00ff, 0xc8ac, 0x7000, 0x3038, 0xc8aa, 0x5240],
  turn: [0x4bf9, 0x00ff, 0x7e04, 0x383c, 0x00ff, 0x3015, 0x6700],
} as const;
/** In the turn of the things: where it takes the address of the table of their routines. */
const TABLE = 0x46;
/** Where each of the three routines takes its drawings, and the words there: a copy with other code there keeps them out. */
const DRAWN: readonly (readonly [kind: number, at: number, words: readonly number[]])[] = [
  [LAMP, 0x44, [0x3639, 0x00ff, 0xd4c4, 0x0643, 0x901b]],
  [WALKER, 0x368, [0xd679, 0x00ff, 0xd4c8, 0x9e78, 0xc120]],
  [CRAWLER, 0x198, [0x3079, 0x00ff, 0xd4f6, 0xd0fc, 0x0020]],
];
export interface Places {
  piece: number;
  several: number;
  start: number;
  sent: number;
  /** The turn of the things, or -1, and those of the three kinds that this copy draws as expected. */
  turn: number;
  still: readonly number[];
}
const found = new WeakMap<Uint8Array, Places | null>();
export function places(rom: Uint8Array): Places | null {
  let known = found.get(rom);
  if (known === undefined) {
    const at = (code: readonly number[]): number => findWords(rom, code, 0x7000, 0xc000);
    const [piece, several, start, sent] = [CODE.piece, CODE.several, CODE.start, CODE.sent].map(at);
    const turn = findWords(rom, CODE.turn, 0xc000, 0x14000);
    // The first routine leaves at one place with every piece it does not take.
    known =
      piece > 0 && several > 0 && start > 0 && sent > 0
        ? { piece: piece + 0x56, several, start, sent, turn, still: still(rom, turn) }
        : null;
    found.set(rom, known);
  }
  return known;
}

function still(rom: Uint8Array, turn: number): number[] {
  if (turn < 0 || word(rom, turn + TABLE) !== 0x41fa) return [];
  const table = turn + TABLE + 2 + s16(word(rom, turn + TABLE + 2));
  return DRAWN.filter(([kind, at, words]) => {
    const routine = long(rom, table + kind * 4);
    return routine < rom.length - 0x1000 && words.every((w, i) => word(rom, routine + at + i * 2) === w);
  }).map(([kind]) => kind);
}

/** A number for the first `count` pieces of a list: their places and looks, not their order. */
function mark(bytes: Uint8Array, at: number, count: number): number {
  let sum = count;
  for (let i = 1; i <= count; i++)
    for (const word of [0, 4, 6]) sum = (Math.imul(sum, 31) + ((bytes[at + i * 8 + word] << 8) | bytes[at + i * 8 + word + 1])) | 0;
  return sum;
}

interface Piece {
  /** The game's own order: the least in front. */
  depth: number;
  entry: readonly [number, number, number, number];
}

export class Pieces {
  private making: Piece[] = [];
  /** The lists sent, by frame, the newest last, each with a mark of the game's own list it belongs to. */
  private readonly sent: { frame: number; mark: number; pieces: Piece[] }[] = [];
  count = 0;
  readonly entries = new Int16Array(MAX * 4);
  private readonly machine: Genesis;

  constructor(machine: Genesis, at: Places) {
    this.machine = machine;
    const { cpu, ram, rom } = machine;
    const add = (size: number, look: number): void => this.add(s16(cpu.r[0]), s16(cpu.r[1]), cpu.r[2] & 0xffff, size, look);
    machine.onExec(at.start, () => {
      this.making = [];
    });
    machine.onExec(at.piece, () => add((cpu.r[9] >> 8) & 0xff, cpu.r[8] & 0xffff));
    machine.onExec(at.several, () => {
      const list = cpu.r[9] & 0xffffff;
      const read = (a: number): number => (a >= 0xff0000 ? word(ram, a & 0xffff) : word(rom, a));
      // A piece's tile, then its size.
      add((read(list + 2) >> 8) & 0xff, (read(list) + cpu.r[8]) & 0xffff);
    });
    if (at.still.length) machine.onExec(at.turn, () => this.standing(at.still));
    machine.onExec(at.sent, () => {
      const { sent } = this;
      while (sent.length && sent[sent.length - 1].frame >= machine.frame) sent.pop();
      sent.push({ frame: machine.frame, mark: mark(ram, LIST, word(ram, COUNT)), pieces: this.making.sort((a, b) => a.depth - b.depth) });
      if (sent.length > KEPT) sent.splice(0, KEPT >> 1);
      this.making = [];
    });
  }

  /** A piece at a place as the chip counts. */
  private add(x: number, y: number, depth: number, size: number, look: number): void {
    if (y < TOP || y > BOTTOM || Math.abs(x) > FARTHEST || this.making.length >= MAX) return;
    this.making.push({ depth, entry: [x - BIAS, y - BIAS, size, s16(look)] });
  }

  /**
   * The things the turn about to begin will pass over, by its own test, each in the pose its routine would give it. Every
   * one is so far from the middle that no piece of it touches the console's picture.
   */
  private standing(kinds: readonly number[]): void {
    const { ram } = this.machine;
    const middleX = word(ram, MIDDLE_X);
    const middleY = word(ram, MIDDLE_Y);
    for (let n = 0; n < THING_COUNT; n++) {
      const at = THINGS + n * THING_SIZE;
      const kind = word(ram, at);
      // One without health is on its way out.
      if (!kinds.includes(kind) || s16(word(ram, at + 0x3e)) <= 0) continue;
      const x = word(ram, at + 2);
      const y = word(ram, at + 6);
      if (Math.abs(s16(x - middleX)) <= word(ram, at + 0x38) && Math.abs(s16(y - middleY)) <= word(ram, at + 0x3a)) continue;
      const across = s16(x - word(ram, CORNER_X));
      const down = s16(y - word(ram, CORNER_Y));
      if (kind === LAMP) this.lamp(at, across, down);
      else if (kind === WALKER) this.walker(at, across, down);
      else this.crawler(at, across, down);
    }
  }

  /** The lamp swings with the turns played, or holds still for a while. Its light is the game's to cast, once it is awake. */
  private lamp(at: number, x: number, y: number): void {
    const { ram } = this.machine;
    const tiles = word(ram, LAMP_DRAWINGS);
    if (tiles === 0xffff) return;
    const swing = ((word(ram, TURNS) >> 1) + word(ram, at + 0x14)) & 0x7f;
    const angle = word(ram, at + 0x32) ? word(ram, at + 0x12) : (swing < 0x40 ? swing : 0x7f - swing) + 0x60;
    // Nine poses from side to side; the first four are the last four turned round.
    const pose = Math.min(8, ((0xa0 - angle) & 0xff) >> 3) - 4;
    this.add(x - 8, y, 0x0004, 0x0d, tiles + 0x902f);
    this.add(x, y + 2, 0x2100, 0x05, tiles + 0x901b + Math.abs(pose) * 4 + (pose < 0 ? 0x800 : 0));
  }

  /** The walker: turning round, in the air, crouching, or at the step it stopped at. An upper and a lower half. */
  private walker(at: number, x: number, y: number): void {
    const { ram } = this.machine;
    const tiles = word(ram, DRAWINGS + WALKER * 2);
    if (tiles === 0xffff) return;
    const pose = word(ram, at + 0x34) ? 5 : word(ram, at + 0x0e) ? 7 : word(ram, at + 0x32) ? 6 : (word(ram, at + 0x14) & 0x1f) >> 3;
    const look = (tiles + pose * 12) | (word(ram, at + 0x12) ? 0x800 : 0);
    this.add(x, y - 16, 0x2100, 0x0e, look);
    this.add(x, y + 8, 0x2100, 0x0e, look + 0x60);
  }

  /** The crawler: its body, and three wheels, the outer two at the height of the ground under each. */
  private crawler(at: number, x: number, y: number): void {
    const { ram } = this.machine;
    const tiles = word(ram, DRAWINGS + CRAWLER * 2);
    if (tiles === 0xffff) return;
    const wheel = (across: number, ground: number): void => {
      const lower = s16(word(ram, at + ground)) > 0 ? s16(word(ram, at + ground) - word(ram, CORNER_Y)) : y;
      this.add(x + across, lower + 18, 0x2200, 0x05, tiles + 0x20);
    };
    wheel(-16, 0x16);
    wheel(16, 0x22);
    const look = (tiles | (word(ram, at + 0x12) ? 0x800 : 0)) + (word(ram, at + 0x14) ? 0x10 : 0);
    this.add(x - 8, y, 0x2300, 0x0f, look);
    this.add(x, y + 18, 0x2200, 0x05, tiles + 0x20);
  }

  /** What the game left out of the list the chip shows now; nothing after a jump to a moment whose list was not seen. */
  show(): void {
    const { frame, vdp } = this.machine;
    let n = this.sent.length - 1;
    while (n >= 0 && this.sent[n].frame > frame) n--;
    const list = n >= 0 ? this.sent[n] : null;
    const table = (vdp.reg[5] & 0x7e) << 9;
    let last = 0;
    for (let i = 0, next = 0; i < 80; i++) {
      next = vdp.vram[table + next * 8 + 3] & 0x7f;
      if (next === 0) break;
      last = Math.max(last, next);
    }
    this.count = list && list.mark === mark(vdp.vram, table, last) ? list.pieces.length : 0;
    for (let i = 0; i < this.count; i++) this.entries.set(list!.pieces[i].entry, i * 4);
    this.beam(table, last);
  }

  /** The great beam is ten pieces side by side from edge to edge, row upon row: each row goes on to both sides. */
  private beam(table: number, last: number): void {
    const { ram, vdp } = this.machine;
    if (word(ram, WEAPON) !== BEAM || word(ram, USING) < FIRES) return;
    const { vram } = vdp;
    for (let i = 1; i <= last; i++) {
      const at = table + i * 8;
      const x = (word(vram, at + 6) & 511) - BIAS;
      const look = word(vram, at + 4);
      if (vram[at + 2] >> 2 !== 3 || (look & 0x7ff) < BEAM_TILES || (x !== 0 && x !== 288)) continue;
      const step = x === 0 ? -32 : 32;
      for (let n = 1; n <= 9 && this.count < MAX; n++)
        this.entries.set([x + step * n, (word(vram, at) & 511) - BIAS, vram[at + 2], s16(look)], this.count++ * 4);
    }
  }
}
