// What stands beside the console's picture. The game keeps an object going a good way outside, but every routine that
// draws one leaves out the pieces past an edge, each with limits of its own. So the whole drawing pass ($846A) is asked
// again on a second processor, from the same work RAM, with the camera one picture further right and then left. What
// comes back is drawn round the console's picture. The game itself is not touched.
import { Genesis } from "../../machine/src/genesis.ts";
import { word } from "./map.ts";

const DRAW = 0x846a;
/** The end of the drawing pass: the list is closed and put in the queue for the next blank. */
const CLOSE = 0x7682;
/** Set when the queue may be sent ($899A). */
const QUEUED = 0xe80a;
const LIST = 0xa83c;
const LIST_COUNT = 0xaabc;
/** The low word of the pointer to the layer the player is on, and the camera words in that layer the drawing uses. */
const PLAYER_LAYER = 0xbe5e;
const CAMERA_X = 0x2a;
const SHIFT = 352;
/** The objects to draw: a list of nodes, each twelve bytes into its object, whose drawing routine is at +$12. */
const DRAWN = 0xc4fe;
/** A body of balls is drawn by the first; one that has left the picture is given the second, which only keeps it moving. */
const BODY = 0x82c0;
const BODY_UNSEEN = 0x82b8;
/** The objects the game keeps going: a list of nodes, each two bytes into its object, whose routine is at +8. */
const OBJECTS = 0xc4f2;
/** The routine of a list of things to start: count less one at +$E, the entries at +$10, a byte for each at +$1C, set once it is started. */
const STARTER = 0x6bd3a;
/** Pictures wait here to be sent to video memory: 16 bytes each, as the chip's own register words. */
const QUEUE = 0xe49e;
const QUEUE_END = 0xe7fe;
const QUEUE_COUNT = 0xe806;
const TILES = 2048;
const MAX = 160;
const STEPS = 60000;

/** What the lists start that stands still until the player comes. */
export const RESTING = new Set<number>([0x45898, 0x569b2, 0x55634, 0x723f2, 0x43612, 0x6e8c0, 0x6ed4c]);

const s16 = (v: number): number => (v << 16) >> 16;

export class FarPieces {
  /** Four numbers a piece, as MapSource.extraEntry, for the picture about to be drawn. */
  readonly entries = new Int16Array(MAX * 4);
  count = 0;
  /** Pixels beside the console's picture. */
  left = 0;
  right = 0;
  /** Tiles of pieces whose object the game has not started, so that they are not in video memory. */
  readonly tiles = new Uint8Array(TILES * 32);
  private readonly caught = new Int16Array(MAX * 4);
  /** The attribute words as the game would write them, before a piece got tiles of our own. */
  private readonly drawn = new Uint16Array(MAX);
  private used = 0;
  private readonly sent = new Uint8Array(0x10000);
  private readonly fresh = new Uint8Array(TILES);
  private caughtCount = 0;
  private finished = false;
  private frame = -2;
  private twin: Genesis | null = null;
  private readonly machine: Genesis;

  constructor(machine: Genesis) {
    this.machine = machine;
    const { rom } = machine;
    // Only where the cartridge holds the code this was read from.
    if (word(rom, DRAW) !== 0x41f9 || word(rom, DRAW + 4) !== 0xc4fe || word(rom, CLOSE) !== 0x2078 || word(rom, CLOSE + 2) !== 0xa838)
      return;
    machine.onExec(DRAW, () => this.ask());
    machine.onExec(CLOSE, () => this.sift());
  }

  /** Before each frame: a finished list goes to the chip in the blank the frame begins with. */
  step(): void {
    const { frame, ram } = this.machine;
    // After a jump (a load, a rewind) the lists belong to another moment: they are made again from the memory as it is.
    if (frame !== this.frame + 1) {
      this.ask();
      this.sift();
    }
    if (this.finished && (ram[QUEUED] !== 0 || frame !== this.frame + 1)) {
      this.entries.set(this.caught.subarray(0, this.caughtCount * 4));
      this.count = this.caughtCount;
      this.finished = false;
    }
    this.frame = frame;
  }

  private ask(): void {
    this.caughtCount = this.used = 0;
    this.finished = false;
    if (this.right > 0) this.pass(SHIFT);
    if (this.left > 0) this.pass(-SHIFT);
  }

  /** The drawing pass with the camera moved: its pieces, counted from the console's picture. */
  private pass(shift: number): void {
    const live = this.machine;
    this.twin ??= new Genesis(live.rom);
    const { ram } = this.twin;
    ram.set(live.ram);
    const camera = word(ram, PLAYER_LAYER) + CAMERA_X;
    const x = word(ram, camera) + shift;
    ram[camera] = x >> 8;
    ram[camera + 1] = x;
    // An empty queue, so that whatever is sent from here on is this pass's own.
    ram[QUEUE_COUNT] = ram[QUEUE_COUNT + 1] = 0;
    ram[QUEUE_END] = ram[QUEUE_END + 1] = 0xff;
    ram[QUEUE_END + 2] = QUEUE >> 8;
    ram[QUEUE_END + 3] = QUEUE & 255;
    this.start(shift);
    for (let node = word(ram, DRAWN + 4), n = 0; n < 200 && node > 0x100 && word(ram, node + 2) !== 0; n++, node = word(ram, node + 2)) {
      if (word(ram, node + 6) !== 6 || word(ram, node + 8) !== BODY_UNSEEN) continue;
      ram[node + 8] = BODY >> 8;
      ram[node + 9] = BODY & 255;
    }
    if (!this.call(DRAW)) return;
    this.receive();
    const n = Math.min(80, ram[LIST_COUNT]);
    for (let i = 0, at = LIST; i < n && this.caughtCount < MAX; i++, at += 8) {
      const size = ram[at + 2] & 15;
      let attr = word(ram, at + 4);
      this.drawn[this.caughtCount] = attr;
      const x = s16(word(ram, at + 6)) - 128 + shift;
      const own = this.fresh[attr & 2047] !== 0 && (shift > 0 ? x >= 320 : x <= -32);
      if (own) {
        const tiles = ((size >> 2) + 1) * ((size & 3) + 1);
        if (this.used + tiles > TILES) return;
        this.tiles.set(this.sent.subarray((attr & 2047) * 32, ((attr & 2047) + tiles) * 32), this.used * 32);
        attr = (attr & 0xf800) | this.used;
        this.used += tiles;
      }
      const to = this.caughtCount++ * 4;
      this.caught[to] = x;
      this.caught[to + 1] = word(ram, at) - 128;
      this.caught[to + 2] = own ? size | 0x100 : size;
      this.caught[to + 3] = attr;
    }
  }

  private call(pc: number): boolean {
    const { ram, cpu } = this.twin!;
    // A return address of 0 on the stack, below the game's own.
    const sp = (((this.machine.cpu.r[15] & 0xffff) - 0x104) & 0xfffe) | 0;
    ram.fill(0, sp, sp + 4);
    cpu.r[15] = 0xffff0000 | sp;
    cpu.setSR(0x2700);
    cpu.pc = pc;
    for (let steps = 0; cpu.pc !== 0 && steps < STEPS && !cpu.halted; steps++) cpu.step();
    return cpu.pc === 0;
  }

  /** Starts what the day's lists have still to start on this side, as the game's own loop does ($6BE68). */
  private start(shift: number): void {
    const { ram, cpu } = this.twin!;
    const { rom } = this.machine;
    const camera = word(ram, PLAYER_LAYER) + CAMERA_X;
    const from = word(ram, camera) - shift + (shift > 0 ? 320 : -this.left);
    const to = from + (shift > 0 ? this.right : this.left);
    const top = word(ram, camera + 4);
    const live = this.machine.ram;
    for (
      let node = word(live, OBJECTS + 4), n = 0;
      n < 200 && node > 0x100 && word(live, node + 2) !== 0;
      n++, node = word(live, node + 2)
    ) {
      const object = node - 2;
      if (word(live, object + 8) !== STARTER >> 16 || word(live, object + 10) !== (STARTER & 0xffff)) continue;
      const list = (live[object + 0x11] << 16) | word(live, object + 0x12);
      const count = word(live, object + 0xe) + 1;
      if (count > 256 || list + count * 16 > rom.length) continue;
      for (let i = 0, at = list; i < count; i++, at += 16) {
        if (live[object + 0x1c + i] !== 0 || word(rom, at) >= to || word(rom, at + 4) <= from) continue;
        if (word(rom, at + 2) > top + 256 || word(rom, at + 6) < top - 32) continue;
        const kind = (word(rom, at + 8) << 16) | word(rom, at + 10);
        if (!RESTING.has(kind)) continue;
        cpu.r[0] = at | 0;
        cpu.r[1] = ((i * 16) << 16) | object;
        cpu.r[8] = (word(rom, at + 12) << 16) | word(rom, at + 14) | 0;
        cpu.r[12] = 0xffff0000 | object;
        if (!this.call(kind)) return;
      }
    }
  }

  /** Reads the pictures the pass has queued for video memory. */
  private receive(): void {
    const { ram } = this.twin!;
    const { rom } = this.machine;
    this.fresh.fill(0);
    for (let n = word(ram, QUEUE_COUNT), at = QUEUE; n > 0 && at < QUEUE_END - 15; n--, at += 16) {
      const length = (ram[at + 3] | (ram[at + 5] << 8)) * 2;
      const source = ((ram[at + 11] << 16) | (ram[at + 9] << 8) | ram[at + 7]) * 2;
      const target = (word(ram, at + 12) & 0x3fff) | ((ram[at + 15] & 3) << 14);
      if (target + length > 0x10000) continue;
      const bytes = source >= 0xff0000 ? ram : rom;
      const first = source >= 0xff0000 ? source & 0xffff : source;
      if (first + length > bytes.length) continue;
      this.sent.set(bytes.subarray(first, first + length), target);
      this.fresh.fill(1, target >> 5, (target + length + 31) >> 5);
    }
  }

  /** The game's own list is finished: keeps what is not in it, nor fixed to the picture (the status bar, the seam's cover). */
  private sift(): void {
    const { ram } = this.machine;
    const { caught } = this;
    const own = new Set<number>();
    const n = Math.min(80, ram[LIST_COUNT]);
    const key = (x: number, y: number, size: number, attr: number): number =>
      (((x + 1024) & 4095) * 4096 + ((y + 1024) & 4095)) * 1048576 + (size & 15) * 65536 + (attr & 0xffff);
    for (let i = 0, at = LIST; i < n; i++, at += 8)
      own.add(key(s16(word(ram, at + 6)) - 128, word(ram, at) - 128, ram[at + 2], word(ram, at + 4)));
    let kept = 0;
    for (let from = 0; from < this.caughtCount * 4; from += 4) {
      const x = caught[from];
      const y = caught[from + 1];
      const size = caught[from + 2];
      const attr = this.drawn[from >> 2];
      const inside = x > -32 && x < 320;
      if (inside || x < -this.left - 32 || x >= 320 + this.right || own.has(key(x, y, size, attr))) continue;
      const shift = x < 0 ? -SHIFT : SHIFT;
      if (own.has(key(x - shift, y, size, attr))) continue;
      caught.copyWithin(kept * 4, from, from + 4);
      kept++;
    }
    this.caughtCount = kept;
    this.finished = true;
  }
}
