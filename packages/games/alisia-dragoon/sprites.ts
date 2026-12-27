// What stands beside the console's picture. The game keeps its actors wherever they are, draws those whose middle is less
// than 80 pixels past the picture, and writes each piece's place with nine bits, so that one far to the right comes out
// on the left. Here every piece gets its whole place, and the actors left out are laid out as the game's own builder
// ($2894) would. The game itself is not touched.
import type { Genesis } from "../../machine/src/genesis.ts";
import { s8, u16, u32 } from "../shared/bytes.ts";

/** The game's list in work RAM, the chip's own format. */
export const LIST = 0x17c0;
const PIECES = 80;
/** Where one country's cartridge has the code watched here and two rows of colours. Work RAM and the shapes are the same in all. */
export interface Places {
  /** The list is begun; sent to the chip, between frames. */
  begin: number;
  sent: number;
  /** In the two builders, with a piece's place across in d1, before it is cut to nine bits, and its entry in a1. */
  piece: readonly [number, number];
  /** The actor in a6 is about to be placed; the second kind keeps its place on the screen from then on. */
  actor: readonly [number, number];
  /** The first stage's bridge and the pillars behind it. */
  colours: number;
  pillars: number;
}
const PLACES: readonly Places[] = [
  // US
  { begin: 0x45c8, sent: 0x5d22, piece: [0x286a, 0x28d0], actor: [0x1c82, 0x1cd8], colours: 0x069070, pillars: 0x069050 },
  // Europe
  { begin: 0x45ce, sent: 0x5d28, piece: [0x286a, 0x28d0], actor: [0x1c82, 0x1cd8], colours: 0x06900c, pillars: 0x068fec },
  // Japan
  { begin: 0x45ae, sent: 0x5d08, piece: [0x284a, 0x28b0], actor: [0x1c62, 0x1cb8], colours: 0x0688b2, pillars: 0x068892 },
];
const CAMERA_X = 0x01a8;
const CAMERA_Y = 0x01aa;
/** Shapes: a table of offsets, then for each a count and six bytes a piece: x, y, size, link, tile entry. */
const SHAPES = 0x08f6e0;
const SHAPE_DATA = 0x093538;
/** The game draws an actor from more than -80 to less than 400. */
const DRAWN_FROM = -80;
const DRAWN_TO = 400;
const MAX = 120;

const s16 = (v: number): number => (v << 16) >> 16;

export class Sprites {
  /** The place across of each piece in the list the chip has, from the picture's left edge. */
  readonly x = new Int16Array(PIECES);
  readonly known = new Uint8Array(PIECES);
  /** Pieces the game leaves out: four numbers each, as MapSource.extraEntry. */
  readonly extra = new Int16Array(MAX * 4);
  extraCount = 0;
  left = 0;
  right = 0;
  private readonly nextX = new Int16Array(PIECES);
  private readonly nextKnown = new Uint8Array(PIECES);
  private readonly nextExtra = new Int16Array(MAX * 4);
  private nextCount = 0;
  private frame = -2;
  private readonly machine: Genesis;

  constructor(machine: Genesis, places: Places) {
    this.machine = machine;
    machine.onExec(places.begin, () => {
      this.nextKnown.fill(0);
      this.nextCount = 0;
    });
    for (const at of places.piece)
      machine.onExec(at, () => {
        const n = ((machine.cpu.r[9] & 0xffff) - LIST) >> 3;
        if (n < 0 || n >= PIECES) return;
        this.nextX[n] = s16(machine.cpu.r[1]) - 128;
        this.nextKnown[n] = 1;
      });
    for (const at of places.actor) machine.onExec(at, () => this.actor());
    machine.onExec(places.sent, () => {
      this.x.set(this.nextX);
      this.known.set(this.nextKnown);
      this.extra.set(this.nextExtra);
      this.extraCount = this.nextCount;
    });
  }

  /** Before each frame: after a jump (a load, a rewind) the lists belong to another moment. */
  step(): void {
    const { frame } = this.machine;
    if (frame !== this.frame + 1) {
      this.known.fill(0);
      this.nextKnown.fill(0);
      this.extraCount = this.nextCount = 0;
    }
    this.frame = frame;
  }

  private actor(): void {
    const { rom, ram, cpu } = this.machine;
    if (this.left + this.right === 0) return;
    const actor = cpu.r[14] & 0xffff;
    const x = s16(u16(ram, actor + 0x20) - u16(ram, CAMERA_X));
    const y = s16(u16(ram, actor + 0x22) - u16(ram, CAMERA_Y)) + 32;
    if ((x > DRAWN_FROM && x < DRAWN_TO) || x < -this.left - 128 || x > 320 + this.right + 128 || y < -80 || y > 304) return;
    const base = u16(ram, actor + 0x52);
    const kept = u16(ram, actor + 0x34);
    let at = SHAPE_DATA + s16(u16(rom, SHAPES + (u16(ram, actor + 0x16) << 1)));
    for (let n = u16(rom, at) & 31, i = ((at += 2), 0); i < n && this.nextCount < MAX; i++, at += 6) {
      const px = x + s8(rom, at);
      const py = y + s8(rom, at + 1);
      if (px <= -this.left - 32 || px >= 320 + this.right || py <= -32 || py >= 224) continue;
      this.nextExtra.set([px, py, rom[at + 2] & 15, ((u16(rom, at + 4) & kept) + base) & 0xffff], this.nextCount++ * 4);
    }
  }
}

/** The cartridge's places, told by the code there; undefined for one nobody has read. */
export function placesOf(rom: Uint8Array): Places | undefined {
  return PLACES.find(
    (p) =>
      u32(rom, p.begin) === 0x323c0060 &&
      p.piece.every((at) => u32(rom, at) === 0x024101ff) &&
      p.actor.every((at) => u32(rom, at) === 0x322e0020) &&
      u32(rom, p.sent) === 0x203c00ff,
  );
}
