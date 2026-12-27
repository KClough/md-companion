// The things beside the console's picture. The game keeps a thing alive for a while past the edge but gives it no
// sprite there: its two drawing passes are watched, and what they leave out is listed here. What a round's lists place
// further ahead (enemies that come alone, prizes in the open, floating ground) stands at rest where it will come in, and what the game has
// let go of on the left goes on out of the picture as it was.
import type { Genesis } from "../../machine/src/genesis.ts";
import { CAMERA_X, CAMERA_Y, FLIGHT, ROUND, hop, long, s16, word } from "./map.ts";

/** A thing is $90 bytes; A6 points at it in all the routines watched here. */
const SIZE = 0x90;
const FIRST = 0x9648;
/** The two passes at the point where a thing past the edge is left out. */
const LEFT_OUT = 0x103ac;
const LEFT_OUT_PLAIN = 0x106ee;
/** A thing far past the edge is dropped. */
const DROPPED = 0x1059e;
/** All things are drawn; the list goes to the chip. */
const DRAWN = 0x10410;
const SENT = 0x102e4;
/** Colours and tiles of a frame's pieces, by kind, round and frame. */
const LOOKS = 0x1e5aa;
/** Bit 0: two players are in the game. */
const PLAYERS = 0xc889;
const MAX = 160;

/** A round's list of things ahead: ten bytes each, sorted by the camera's place at which it comes in. */
interface Plan {
  readonly lists: number;
  /** The byte that says which group of looks is used. */
  readonly group: number;
  /** Things of this list only two players meet are marked. */
  readonly marked: boolean;
  /** The kind and the two pointers (steps, frames) of a list's first word, or null for a thing that may not come. */
  readonly record: (rom: Uint8Array, type: number) => readonly [number, number] | null;
}
const PLANS: readonly Plan[] = [
  // Fruit and other prizes that stand in the open. Most stay hidden until the player is near them: those are not told.
  {
    lists: 0x22ba0,
    group: 3,
    marked: true,
    record: (rom, t) => ((t & 0x30) !== 0x10 ? null : [(t & 15) + 14, long(rom, long(rom, 0x22590 + ((t & 0xf0) >> 2)) + (t & 15) * 4)]),
  },
  // Enemies.
  { lists: 0x227b8, group: 0, marked: true, record: (rom, t) => [(t >> 4) & 0xff, long(rom, 0x2202e + ((t & 0xff0) >> 2)) + 8] },
  // Floating ground.
  { lists: 0x22aca, group: 2, marked: false, record: (rom, t) => [(t >> 12) & 7, long(rom, 0x224f4 + ((t >> 12) & 7) * 4)] },
];
/** Where, by round, the game stops bringing enemies in. */
const NO_MORE = 0xf488;

class List {
  count = 0;
  readonly entries = new Int16Array(MAX * 4);
}

/** What the game let go of on the left: its pieces, and its own movement over the ground. */
interface Leaving {
  x: number;
  y: number;
  readonly own: number;
  readonly pieces: readonly number[];
}

const s8 = (v: number): number => (v << 24) >> 24;

export class Things {
  private making = new List();
  private made = new List();
  /** What belongs to the picture being shown. */
  shown = new List();
  /** How far left and right of the console's picture is shown; nothing is made beyond. */
  left = 0;
  right = 0;
  private leaving: Leaving[] = [];
  private readonly wasAt = new Int16Array(88);
  private readonly camera = [0, 0];
  private readonly machine: Genesis;

  constructor(machine: Genesis) {
    this.machine = machine;
    const { ram, cpu } = machine;
    const thing = (): number => cpu.r[14] & 0xffff;
    const alive = (a: number): boolean =>
      (ram[a] & 0x80) !== 0 && (ram[a + 11] & 0x10) !== 0 && !((ram[a + 0x14] & 0x80) !== 0 && ram[a + 0x64] !== 0);
    machine.onExec(LEFT_OUT, () => {
      const a = thing();
      if (this.right && alive(a))
        this.draw(
          this.pieces(a, this.looks(ram[a + 0x5a], ram[a + 3], word(ram, a + 0x5a) & 15, word(ram, a + 0x58))),
          this.x(a),
          this.y(a),
        );
    });
    machine.onExec(LEFT_OUT_PLAIN, () => {
      const a = thing();
      if (this.right && alive(a)) this.draw(this.pieces(a, 0), this.x(a), this.y(a));
    });
    machine.onExec(DROPPED, () => {
      const a = thing();
      const n = (a - FIRST) / SIZE;
      const x = this.x(a);
      if (!this.right || x >= 0 || (ram[a] & 0x80) === 0 || !this.wasAt[n]) return;
      const own = x - this.wasAt[n] + word(ram, CAMERA_X[0]) - this.camera[0];
      const looks = n < 25 ? 0 : this.looks(ram[a + 0x5a], ram[a + 3], word(ram, a + 0x5a) & 15, word(ram, a + 0x58));
      if (this.leaving.length < 16) this.leaving.push({ x: this.wasAt[n], y: this.y(a), own, pieces: this.pieces(a, looks) });
    });
    machine.onExec(DRAWN, () => this.finish());
    machine.onExec(SENT, () => {
      this.shown.count = this.made.count;
      this.shown.entries.set(this.made.entries);
    });
  }

  private x(a: number): number {
    return s16(word(this.machine.ram, a + 0x50)) >> 4;
  }
  private y(a: number): number {
    return s16(word(this.machine.ram, a + 0x4e)) >> 4;
  }

  /** Where the colours and tiles of a frame of a kind stand. */
  private looks(group: number, kind: number, variant: number, frame: number): number {
    const { ram, rom } = this.machine;
    const place = (word(ram, ROUND) - 1) * 6 + (word(ram, FLIGHT) & 15) * 2 + variant;
    return hop(rom, hop(rom, hop(rom, hop(rom, LOOKS, group), kind), place), frame);
  }

  /** A thing's pieces as the game's own passes work them out: x, y, size and the chip's entry, four numbers each. `looks` 0: a frame that names its tiles itself. */
  private pieces(a: number, looks: number): number[] {
    const { ram } = this.machine;
    return this.frame(long(ram, a + 0x54), looks, ram[a + 0x4c] & 3, ram[a + 0x68]);
  }

  private frame(at: number, looks: number, flips: number, colours: number): number[] {
    const { rom } = this.machine;
    const out: number[] = [];
    if (at + 2 > rom.length || looks + 2 > rom.length) return out;
    const turn = flips << 11;
    const plain = looks === 0;
    let from = at + 2;
    for (let n = word(rom, at); n > 0 && n < 80 && from + 6 <= rom.length; n--) {
      const size = rom[from + 1];
      let y = s8(rom[from + 2]);
      let x = s8(rom[from + 3]);
      let entry = word(rom, plain ? from + 4 : looks) ^ turn;
      if (plain) entry |= (colours & 3) << 13;
      else if (colours) entry = (entry & 0x9fff) | ((colours & 3) << 13);
      from += plain ? 6 : 4;
      looks += 2;
      if (flips & 2) y = -y - ((size & 3) + 1) * 8;
      if (flips & 1) x = -x - ((size >> 2) + 1) * 8;
      out.push(x, y, size, entry);
    }
    return out;
  }

  private draw(pieces: readonly number[], x: number, y: number): void {
    const { making } = this;
    for (let i = 0; i < pieces.length && making.count < MAX; i += 4) {
      const at = x + pieces[i];
      if (at >= 320 + this.right || at < -this.left - 32) continue;
      making.entries.set([at, y + pieces[i + 1], pieces[i + 2], pieces[i + 3]], making.count++ * 4);
    }
  }

  /** What stands ahead by the round's lists. A thing comes in once the camera has reached its place, and moves with the ground till then. */
  private ahead(): void {
    const { ram, rom } = this.machine;
    const round = word(ram, ROUND);
    if (ram[FLIGHT] & 0x80 || round < 1 || round > 9) return;
    const camera = word(ram, CAMERA_X[0]);
    const single = (ram[PLAYERS] & 1) === 0;
    for (const plan of PLANS) {
      let at = long(rom, plan.lists + (round - 1) * 8);
      for (let n = 0; n < 200 && word(rom, at) !== 0xffff; n++, at += 10) {
        const type = word(rom, at);
        const wait = s16(word(rom, at + 8)) - camera;
        if (wait > this.right) break;
        const x = s16(word(rom, at + 6));
        // A word here means a troop that comes in one by one.
        if (wait <= 0 || x < 320 || word(rom, at + 2) !== 0 || (plan.marked && single && type & 0x1000)) continue;
        if (plan.group === 0 && word(rom, at + 8) >= word(rom, NO_MORE + (round - 1) * 4)) continue;
        const known = plan.record(rom, type);
        if (!known) continue;
        const [kind, record] = known;
        const step = rom[long(rom, record)];
        const flips = (step >> 6) ^ (plan.marked && type & 0x2000 ? 1 : 0);
        const frame = step & 63;
        this.draw(
          this.frame(hop(rom, long(rom, record + 4), frame), this.looks(plan.group, kind, 0, frame), flips, 0),
          x + wait,
          s16(word(rom, at + 4)),
        );
      }
    }
  }

  private finish(): void {
    const { ram } = this.machine;
    const moved = word(ram, CAMERA_X[0]) - this.camera[0];
    const down = s16(word(ram, CAMERA_Y[0])) - this.camera[1];
    this.camera[0] += moved;
    this.camera[1] += down;
    if (this.right) {
      this.leaving = this.leaving.filter((l) => {
        l.x += l.own - moved;
        l.y -= down;
        this.draw(l.pieces, l.x, l.y);
        return Math.abs(moved) < 32 && l.x > -this.left - 64 && l.x < 0;
      });
      this.ahead();
    } else this.leaving.length = 0;
    for (let n = 0; n < 88; n++) {
      const a = FIRST + n * SIZE;
      this.wasAt[n] = ram[a] & 0x80 ? this.x(a) : 0;
    }
    [this.making, this.made] = [this.made, this.making];
    this.making.count = 0;
  }

  /** After a jump to a saved moment the lists are another moment's. */
  forget(): void {
    for (const l of [this.making, this.made, this.shown]) l.count = 0;
    this.leaving.length = 0;
    this.wasAt.fill(0);
  }
}
