// Plane A's buildings, trees and other scenery, the gate, the bus, visitors and staff, from the
// cartridge's frame tables and the chip's resident visitor tiles.
import { s8, s16, u16, u32 } from "../shared/bytes.ts";
import { cell, object } from "./park.ts";

export interface Point {
  x: number;
  y: number;
}

// $3652 selects the picture for a park object. Negative entries have no stamp.
function picture(r: Uint8Array, rom: Uint8Array, a: number): number {
  const kind = u16(r, a + 118);
  switch (r[a + 4]) {
    case 4:
      return kind < 35 ? s8(rom, 0x4639 + kind) : -1;
    case 6: {
      const state = r[a + 12];
      if (state === 4 || state === 6 || state === 28) return -1;
      return r[a + 18] === 2 ? 11 : r[a + 18] === 3 ? 48 : 47;
    }
    case 10:
      return kind < 17 ? s8(rom, 0x4628 + kind) : -1;
    case 20:
      return r[a + 12] === 6 ? 31 : r[a + 12] === 8 ? 43 + r[a + 122] : -1;
    case 24:
      return kind < 41 ? s8(rom, 0x465c + kind) : -1;
    default:
      return -1;
  }
}

// $37BC, $2BB8: plane A is straight. Each successive row of squares
// starts one tile farther right. Take the art from the DMA source ($3FA2):
// tiles allocated by the game can be reused outside the console window.
export class Buildings {
  readonly tiles = new Uint8Array(65536);
  private readonly base = new Int32Array(77);
  private readonly entries = new Map<number, number>();
  private next = 0;
  read(x: number, y: number): number {
    return this.entries.get(y * 1024 + x) ?? 0;
  }
  draw(r: Uint8Array, rom: Uint8Array, cam: Point) {
    this.entries.clear();
    this.base.fill(-1);
    this.next = 0;
    // The painter's own order: the squares row by row, and in each the chain of what stands there. A
    // number below zero is scenery without a record of its own ($375C); from -31 on in the second colours.
    for (let y = Math.max(0, cam.y - 6); y < Math.min(46, cam.y + 13); y++)
      for (let x = 0; x < 48; x++) {
        let i = s16(r, cell(x, y));
        for (let n = 0; i && i <= 203 && n < 204; n++) {
          if (i < 0) {
            if (i >= -41) this.stamp(r, rom, s8(rom, 0x4684 - i), x - cam.x + 8, y - cam.y + 6, i < -30);
            break;
          }
          this.stamp(r, rom, picture(r, rom, object(i)), x - cam.x + 8, y - cam.y + 6, false);
          i = s16(r, object(i) + 2);
        }
      }
  }
  private stamp(r: Uint8Array, rom: Uint8Array, id: number, col: number, row: number, second: boolean) {
    if (id < 0 || id >= 77) return;
    const t = 0x72094 + 16 * id;
    const width = rom[t + 2],
      height = rom[t + 3],
      bytes = u16(rom, t + 4);
    const x = col * 3 + row - 16 + s8(rom, 0x4b5e + 2 * id) + 4 - ((width - 1) >> 1);
    const y = 2 * row + s8(rom, 0x4b5f + 2 * id) + 2 - height;

    if (this.base[id] < 0) {
      const src = 0x110000 + u32(rom, t + 6) + bytes * (r[0xd716 + 8 * id] % (rom[t + 14] || 1));
      if (this.next + bytes > this.tiles.length || src + bytes > rom.length) return;
      this.tiles.set(rom.subarray(src, src + bytes), this.next);
      this.base[id] = this.next >> 5;
      this.next += bytes;
    }
    let p = 0x726d4 + u32(rom, t + 10);
    for (let j = 0; j < height; j++)
      for (let k = 0; k < width; k++, p += 2) {
        const entry = u16(rom, p),
          tile = entry & 2047;
        if (!tile) continue;
        const priority = height - j >= height >> 1 ? 0x8000 : 0;
        this.entries.set(
          (y + j) * 1024 + x + k,
          0x10000 | priority | (second ? (entry & 0x1800) | 0x2000 : entry & 0x7800) | (tile + this.base[id]),
        );
      }
  }
}

// What a visitor may be doing while the plain walking picture is theirs: the entries of $5608E that end
// at $5633E. On a ride, at a toilet or inside a shop they are not drawn, or drawn another way.
const PLAIN = new Set([2, 4, 6, 8, 10, 12, 20, 24, 26, 30, 32, 34, 40, 42, 44, 46, 52, 56, 58, 60, 62, 64, 66, 74, 76]);
const NONE = new Set<number>();
// The same for staff: the entries of $56FA2 that draw them ($570BE).
const AT_WORK = new Set([2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30, 34, 36, 38, 44, 46, 48, 50, 52, 54, 56, 58, 60, 62, 63]);

// $5757A: a visitor in a queue stands four lines higher where the square holds a queue's step (kind 26).
function onStep(r: Uint8Array, a: number): boolean {
  let i = u16(r, cell(r[a + 6], r[a + 8]));
  for (let n = 0; i > 0 && i <= 203 && n < 204; n++, i = u16(r, object(i) + 2)) if (r[object(i) + 4] === 26) return true;
  return false;
}

// $5633E, $5796A, $3A18 and $5554 (upload at $543A subtracts 8 from x): coordinates in half pixels, a linked
// list of parts and the size and first tile for each part.
export function parkSprites(r: Uint8Array, rom: Uint8Array, cam: Point, out: Int16Array): number {
  let count = 0;
  if (u32(r, 0x2432) !== 0xeb610 || u32(r, 0x7ca) !== 0xf1748) return 0;
  for (let i = 1; i <= 203; i++) {
    const a = object(i);
    const bus = r[a + 4] === 14 && [20, 22, 24].includes(r[a + 12]) && r[0x1dc7] < 20 && u32(r, 0x2bb0) === 0xeaf20;
    let frame = u16(r, a + 10);
    // $57402..$57442: the closed gate has two more pieces. Its
    // animation goes through a translation table before $5796A.
    if (r[a + 4] === 20 && r[a + 12] === 6 && !r[0x1d96] && u32(r, 0x2bb0) === 0xeaf20) {
      frame = u16(rom, 0xeaf20 + (frame === 0x13f ? 0x27e : 0x440));
    } else if (bus) {
      // $56D9E: the vehicle grows with research, and stands eight half-pixels lower.
      frame = u16(rom, 0xeaf20 + 2 * u16(rom, 0x6fa46 + 2 * r[0x1dc7]));
    } else if (!(r[a + 4] === 2 ? PLAIN : r[a + 4] === 8 ? AT_WORK : NONE).has(r[a + 12]) || !frame) continue;
    const row = r[a + 8] - cam.y + 6,
      col = r[a + 6] - cam.x + 8;
    const x = 48 * col + 16 * row - 256 + ((r[a + 7] * 48) >> 8) + (r[a + 9] >> 4);
    const y = 32 * row + (r[a + 9] >> 3) + (bus ? 8 : 0) - (r[a + 4] === 2 && r[a + 12] === 12 && onStep(r, a) ? 8 : 0);
    let part = u16(rom, 0xeb610 + 8 * frame);
    for (let n = 0; part && n < 16 && count * 4 < out.length; n++) {
      const p = 0xf1748 + 10 * part;
      part = u16(rom, p + 8);
      const id = Math.floor(u16(rom, p) / 6);
      // $3A20: a part this far down is left out.
      if (!id || id >= 222 || y + s16(rom, p + 4) > 0x170) continue;
      const t = 0x71cf8 + id * 4,
        flags = u16(rom, p + 6);
      const k = count++ * 4;
      out[k] = ((x + s16(rom, p + 2)) >> 1) + 24;
      out[k + 1] = (y + s16(rom, p + 4)) >> 1;
      out[k + 2] = rom[t + 2];
      out[k + 3] = ((u16(rom, t) + 0x229) & 0x1fff) | ((flags & 0x300) << 5) | ((flags & 3) << 11);
    }
  }
  return count;
}
