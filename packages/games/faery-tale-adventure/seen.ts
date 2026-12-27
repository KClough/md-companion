// What one playthrough has seen of the world: the cells the picture has shown, and the places
// reached. A cell is 64 x 64 pixels. Pure.
import { VIEW_H, VIEW_W } from "./facts.ts";
import { ACROSS, ROWS, SQUARE } from "./world.ts";

export const CELL = 64;
export const CELLS_ACROSS = (ACROSS * SQUARE) / CELL;
export const CELL_ROWS = (ROWS * SQUARE) / CELL;
/** How much of a cell must have been on the picture, in pixels each way. */
const ENOUGH = 16;

export interface Found {
  id: number;
  x: number;
  y: number;
}

/** Bytes with their runs of zeros written short: 0 and how many follow it. */
export function packBits(bytes: Uint8Array): Uint8Array {
  const out: number[] = [];
  for (let i = 0; i < bytes.length; i++) {
    out.push(bytes[i]);
    if (bytes[i]) continue;
    let n = 0;
    while (n < 255 && i + 1 < bytes.length && !bytes[i + 1]) {
      n++;
      i++;
    }
    out.push(n);
  }
  return Uint8Array.from(out);
}
export function unpackBits(packed: Uint8Array, length: number): Uint8Array | null {
  const out = new Uint8Array(length);
  let to = 0;
  for (let i = 0; i < packed.length; i++) {
    if (to >= length) return null;
    if (packed[i]) out[to++] = packed[i];
    else {
      if (i + 1 >= packed.length) return null;
      to += 1 + packed[++i];
    }
  }
  return to === length ? out : null;
}

const VERSION = 1;
export class Seen {
  readonly bits = new Uint8Array((CELLS_ACROSS * CELL_ROWS) / 8);
  readonly found = new Map<number, Found>();
  /** Where he last stood outside, for the map of the land while he is under a roof. */
  outside: { x: number; y: number } | null = null;
  /** Rises with every new cell or place. */
  edits = 0;

  /** The picture's top left corner, in pixels of the world. */
  shown(x: number, y: number): void {
    const to = (from: number, size: number) => [Math.floor((from + CELL - ENOUGH) / CELL), Math.floor((from + size - ENOUGH) / CELL)];
    const [x0, x1] = to(x, VIEW_W),
      [y0, y1] = to(y, VIEW_H);
    for (let cy = Math.max(0, y0); cy <= Math.min(CELL_ROWS - 1, y1); cy++)
      for (let cx = Math.max(0, x0); cx <= Math.min(CELLS_ACROSS - 1, x1); cx++) {
        const at = cy * CELLS_ACROSS + cx;
        if (this.bits[at >> 3] & (1 << (at & 7))) continue;
        this.bits[at >> 3] |= 1 << (at & 7);
        this.edits++;
      }
  }
  reach(id: number, x: number, y: number): void {
    if (this.found.has(id)) return;
    this.found.set(id, { id, x, y });
    this.edits++;
  }

  /** The bytes to keep: the places first, then the cells. */
  save(): Uint8Array {
    const cells = packBits(this.bits);
    const head = new Uint16Array(4 + this.found.size * 3);
    head.set([VERSION, this.outside?.x ?? 0, this.outside?.y ?? 0, this.found.size]);
    for (const [i, f] of [...this.found.values()].entries()) head.set([f.id, f.x, f.y], 4 + i * 3);
    const out = new Uint8Array(head.length * 2 + cells.length);
    const view = new DataView(out.buffer);
    for (const [i, n] of head.entries()) view.setUint16(i * 2, n);
    out.set(cells, head.length * 2);
    return out;
  }
  /** Adds what was kept; anything that is not such a record is left out. Says whether it was one. */
  add(kept: Uint8Array): boolean {
    if (kept.length < 8) return false;
    const view = new DataView(kept.buffer, kept.byteOffset, kept.length);
    const count = view.getUint16(6);
    const from = 8 + count * 6;
    if (view.getUint16(0) !== VERSION || kept.length < from) return false;
    const cells = unpackBits(kept.subarray(from), this.bits.length);
    if (!cells) return false;
    for (const [i, b] of cells.entries()) this.bits[i] |= b;
    for (let i = 0; i < count; i++) {
      const [id, x, y] = [0, 2, 4].map((o) => view.getUint16(8 + i * 6 + o));
      this.found.set(id, { id, x, y });
    }
    const [x, y] = [view.getUint16(2), view.getUint16(4)];
    this.outside ??= x || y ? { x, y } : null;
    this.edits++;
    return true;
  }
}
/** Whether a cell's bit is set. */
export const cellSeen = (bits: Uint8Array, cx: number, cy: number): boolean => {
  const at = cy * CELLS_ACROSS + cx;
  return (bits[at >> 3] & (1 << (at & 7))) !== 0;
};
