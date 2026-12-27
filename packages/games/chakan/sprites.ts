// What stands beside the console's picture. The game asks for every object in every frame, wherever it is ($B046C, with
// its picture sent to video memory first), and only then leaves out what lies outside 320 by 224 pixels. So each request
// is worked out again here with wider limits, and nothing is guessed. The game itself is not touched.
import type { Genesis } from "../../machine/src/genesis.ts";
import { s8, u16, u32 } from "../shared/bytes.ts";

/** In the drawing routine, once the object's tiles are in place: a3 the sprite's record, d6 and d5 its place, d7 its attributes. */
const ASKED = 0xb04d6;
/** A new list is begun, and the finished one is sent to the chip. */
const BEGIN = 0xaf634;
const SENT = 0x1a48;
/** By size: tiles, width and height ($B0D00). */
const SIZES = 0xb0d00;
const MAX = 160;

export class FarSprites {
  /** Four numbers a piece, as MapSource.extraEntry, for the picture about to be drawn. */
  readonly entries = new Int16Array(MAX * 4);
  count = 0;
  /** Pixels beside the console's picture. */
  left = 0;
  right = 0;
  private readonly next = new Int16Array(MAX * 4);
  private pending = 0;
  private frame = -2;
  private readonly machine: Genesis;

  constructor(machine: Genesis) {
    this.machine = machine;
    const { rom } = machine;
    // Only where the cartridge holds the code this was read from.
    if (u32(rom, ASKED) !== 0x7000102b || u32(rom, BEGIN) !== 0x7051b06d || u32(rom, SENT) !== 0x48e70110) return;
    machine.onExec(BEGIN, () => {
      this.pending = 0;
    });
    machine.onExec(ASKED, () => this.asked());
    machine.onExec(SENT, () => {
      this.entries.set(this.next.subarray(0, this.pending * 4));
      this.count = this.pending;
    });
  }

  /** Before each frame: after a jump (a load, a rewind) the list belongs to another moment. */
  step(): void {
    const { frame } = this.machine;
    if (frame !== this.frame + 1) this.count = this.pending = 0;
    this.frame = frame;
  }

  private asked(): void {
    if (this.left + this.right === 0) return;
    const { rom, ram, cpu } = this.machine;
    const record = cpu.r[11] & 0xffff;
    const word = (r: number): number => (cpu.r[r] << 16) >> 16;
    const x = word(6);
    const y = word(5);
    const attr = cpu.r[7] & 0xffff;
    const picture = ram[record + 10];
    const art = u32(ram, record + 2) & 0xffffff;
    // Kind $20 draws itself in another way ($B0B3A).
    if (picture >= 128 || art + 36 + picture * 20 + 20 > rom.length || (rom[art] !== 0x14 && rom[art] !== 0x15)) return;
    const head = art + 36 + picture * 20;
    const flipX = (ram[record] & 16) !== 0;
    const flipY = (ram[record] & 8) !== 0;
    const down = flipY ? y + s8(rom, head + 5) + s8(rom, head + 7) : y;
    const x0 = flipX ? x - s8(rom, head + 2) : x + s8(rom, head);
    const x1 = flipX ? x - s8(rom, head) : x + s8(rom, head + 2);
    const y0 = flipY ? down - s8(rom, head + 3) : y + s8(rom, head + 1);
    const y1 = flipY ? down - s8(rom, head + 1) : y + s8(rom, head + 3);
    if (y0 > 224 || y1 < 0 || x0 >= 320 + this.right || x1 <= -this.left) return;
    /** The game draws the object: only the pieces it leaves out are wanted. */
    const drawn = x0 <= 320 && x1 >= 0;
    let tile = attr;
    let run = 0;
    for (let i = 0, n = rom[head + 16], at = art + u16(rom, head + 18); i < n && at + 4 <= rom.length; i++, at += 4) {
      const to = u16(rom, at + 2);
      if (to === 0) continue;
      let piece = art + to;
      const rule = u16(rom, piece);
      if (rule & 0x9cc0) {
        run = rule & 63 || 1;
        if (!this.met(record, piece, rule)) {
          // Left out: its tiles are stepped over.
          for (;;) {
            const other = art + u16(rom, at + 2);
            tile += rom[SIZES + (u16(rom, u16(rom, other) & 0x9cc0 ? art + u16(rom, other + 2) : other) & 15)];
            if (--run === 0) break;
            at += 4;
            if (++i >= n) return;
          }
          continue;
        }
        tile ^= rule & 0x1800;
        piece = art + u16(rom, piece + 2);
      }
      const size = u16(rom, piece) & 15;
      const dx = s8(rom, at);
      const dy = ((rom[at + 1] - 0x40) & 0xff) - 0xc0;
      const px = flipX ? x - dx - rom[SIZES + 16 + size] : x + dx;
      const py = flipY ? down - dy - rom[SIZES + 32 + size] : down + dy;
      const shown = drawn && px >= -32 && px <= 320;
      if (!shown && px > -this.left - 32 && px < 320 + this.right && py > -32 && py < 224 && this.pending < MAX)
        this.next.set([px, py, size, tile], this.pending++ * 4);
      tile += rom[SIZES + size];
      if (run && --run === 0) tile = (tile & 0x7ff) | (attr & 0xf800);
    }
  }

  /** Whether a piece that hangs on a condition is wanted: bits or bytes of the record from +$10 ($B09A6). */
  private met(record: number, piece: number, rule: number): boolean {
    const { rom, ram } = this.machine;
    const value = rom[piece + 5];
    if ((rule & 0xc0) === 0) return true;
    if ((rule & 0xc0) !== 0x40) return ram[(record + 16 + (rom[piece + 4] & 3)) & 0xffff] === value;
    const set = ((u32(ram, record + 16) >>> (value & 31)) & 1) === 1;
    return (rom[piece + 4] & 1) === 1 ? set : !set;
  }
}
