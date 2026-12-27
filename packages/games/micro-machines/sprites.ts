// The other cars and what lies on the track beside the console's picture. The game asks for every car and thing wherever it is,
// and one routine ($5D56) leaves out what falls outside the console's picture. It is listened to there: what it is about to leave out is
// laid out here as it does the rest ($5D86 to $5EFC), from the same list of shapes. All their tiles are in video memory.
import type { Genesis } from "../../machine/src/genesis.ts";
import { s16, u16 } from "../shared/bytes.ts";
import { CAMERA_X, CAMERA_Y, CAR, CAR_COUNT, CAR_X, CAR_Y, CARS, VEHICLE } from "./track.ts";

/** 32 bytes a shape: cells across and down, colours, first tile, the places it is drawn at (least and most x, then y), its middle. */
const SHAPES = 0x8396;
const SHAPE_COUNT = 0x80b6;
/** The shapes' routine with a place in the world, before the camera is taken off; and with a place on the picture, for the status display. */
const ASKED = 0x5d66;
const ASKED_FIXED = 0x5d44;
/** The list goes to the chip. */
const SENT = 0x5f14;
/** How many sprites the list has so far. */
const LIST_COUNT = 0x8366;
/** A car's shape (negative: not drawn), flips, colours, and height over the ground. */
const CAR_SHAPE = 0x3a;
const CAR_FLIPS = 0x3c;
const CAR_COLOURS = 0x98;
const CAR_HEIGHT = 0x40;
const CHOPPERS = 7;
const MAX = 120;
const LIST_MAX = 80;

const word = (n: number): number => (n << 16) >> 16;

class List {
  readonly entries = new Int16Array(MAX * 4);
  count = 0;
  /** The first sprite of the status display and the first after it. */
  from = 0;
  to = 0;
  clear(): void {
    this.count = this.from = this.to = 0;
  }
  copy(other: List): void {
    this.entries.set(other.entries);
    this.count = other.count;
    this.from = other.from;
    this.to = other.to;
  }
}

export class FarSprites {
  /** Pixels round the console's picture; all 0 while it is not bigger. */
  left = 0;
  right = 0;
  top = 0;
  bottom = 0;
  /** What stands beside the picture on the screen now, and in the one the game is making. */
  readonly shown = new List();
  private readonly next = new List();
  private readonly machine: Genesis;

  constructor(machine: Genesis) {
    this.machine = machine;
    machine.onExec(ASKED, ({ cpu, ram }) => {
      if (!this.on) return;
      this.ask(
        this.next,
        (cpu.r[9] & 0xffff) - SHAPES,
        word(cpu.r[0] - s16(ram, CAMERA_X)),
        word(cpu.r[1] - s16(ram, CAMERA_Y)),
        cpu.r[3],
        cpu.r[4],
      );
    });
    // Only the status display is asked for with a place on the picture, one sprite each and all in a row.
    machine.onExec(ASKED_FIXED, ({ ram }) => {
      if (!this.on) return;
      const at = u16(ram, LIST_COUNT);
      if (this.next.to === 0) this.next.from = at;
      this.next.to = at + 1;
    });
    machine.onExec(SENT, ({ ram }) => {
      // An empty list: the game is not done with the next picture, or draws none.
      if (u16(ram, LIST_COUNT) !== 0) this.shown.copy(this.next);
      this.next.clear();
    });
  }

  private get on(): boolean {
    return (this.left | this.right | this.top | this.bottom) !== 0;
  }

  /** After a load or a rewind, or when the picture has just grown: the cars from their own records. */
  again(): void {
    const { ram } = this.machine;
    this.next.clear();
    this.shown.clear();
    if (!this.on) return;
    const count = Math.min(4, u16(ram, CAR_COUNT));
    for (let i = 0, car = CARS; i < count; i++, car += CAR) {
      const shape = s16(ram, car + CAR_SHAPE);
      if (shape < 0) continue;
      const up = u16(ram, VEHICLE) === CHOPPERS ? 0 : s16(ram, car + CAR_HEIGHT) >> 7;
      const x = s16(ram, car + CAR_X) + up - s16(ram, CAMERA_X);
      const y = s16(ram, car + CAR_Y) + up - s16(ram, CAMERA_Y);
      this.ask(this.shown, shape * 32, x, y, u16(ram, car + CAR_COLOURS), u16(ram, car + CAR_FLIPS));
    }
  }

  /** One shape at a place on the picture: nothing when the game draws it itself or it is too far away. */
  private ask(list: List, shape: number, x: number, y: number, colours: number, flips: number): void {
    const { ram } = this.machine;
    if (shape < 0 || shape >= u16(ram, SHAPE_COUNT) * 32) return;
    const at = SHAPES + shape;
    if (x >= s16(ram, at + 8) && x <= s16(ram, at + 10) && y >= s16(ram, at + 12) && y <= s16(ram, at + 14)) return;
    const across = u16(ram, at);
    const down = u16(ram, at + 2);
    if (across > 16 || down > 16) return;
    x -= s16(ram, at + 16);
    y -= s16(ram, at + 18);
    if (x >= 256 + this.right || x + across * 8 <= -this.left || y >= 224 + this.bottom || y + down * 8 <= -this.top) return;
    const bits = flips | (colours << 4);
    const attribute = ((bits & 0x10) << 11) | ((u16(ram, at + 4) & 3) << 13) | ((bits & 3) << 11);
    let tile = u16(ram, at + 6);
    // A shape of more than 4 x 4 cells is several sprites, their tiles one after the other.
    for (let column = 0; column < across; column += 4) {
      const wide = Math.min(4, across - column);
      const px = x + (bits & 1 ? across - column - wide : column) * 8;
      for (let row = 0; row < down; row += 4) {
        const high = Math.min(4, down - row);
        const py = y + (bits & 2 ? down - row - high : row) * 8;
        if (list.count < MAX) list.entries.set([px, py, ((wide - 1) << 2) | (high - 1), attribute | (tile & 0x7ff)], list.count++ * 4);
        tile += wide * high;
      }
    }
  }

  /** The status display's sprites as the chip has them, moved by `dx`, `dy`; `set` gets 2 for each and 0 for the rest. */
  display(set: Uint8Array, entries: Int16Array, dx: number, dy: number): void {
    const { vram, reg } = this.machine.vdp;
    const table = (reg[5] & 0x7f) << 9;
    set.fill(0);
    for (let i = this.shown.from; i < this.shown.to && i < LIST_MAX; i++) {
      const at = table + i * 8;
      set[i] = 2;
      entries[i * 4] = (u16(vram, at + 6) & 0x1ff) - 128 + dx;
      entries[i * 4 + 1] = (u16(vram, at) & 0x1ff) - 128 + dy;
      entries[i * 4 + 2] = vram[at + 2];
      entries[i * 4 + 3] = u16(vram, at + 4);
    }
  }
}
