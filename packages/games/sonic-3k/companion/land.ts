// The act's land on the second screen, drawn from the game's own chunks (act.ts `land`). An act is up to 27,000
// pixels long, too much for one picture on a handheld, so each different chunk is drawn once and the land laid from
// those; the whole act at a third of its size is kept beside for the view of all of it. Browser only, but for `readLand`.

import { composeCell, cramPaletteRgb } from "../../shared/artmap.ts";
import type { ArtOverlayContext } from "../../shared/artmappanel.ts";
import { u16 } from "../../shared/bytes.ts";
import { el } from "../../shared/dom.ts";
import { blank } from "../../shared/chunkedlevel.ts";
import { BLOCK_BYTES, CHUNK_BYTES, FACE_AT, FACE_BYTES, LAND_HEAD, TILE_BYTES } from "../act.ts";

const CHUNK = 128;
/** A chunk's side in the small picture: 48, or 32 for the longest act. */
const SMALL = 48;
const SMALL_LONG = 32;
/** Chunks side by side on the sheet of all of them. */
const ACROSS = 16;
/** Tiles of a monitor's picture of what is in it, by its subtype, from tile $4C4 (the monitor's mappings, $1DBA2). */
const ICON_TILES = [0, 0x7d4, 0x4e0, 0x24e4, 0x4e8, 0x4f4, 0x4f0, 0x4f8, 0x4ec, 0x4fc];

export interface LandBytes {
  columns: number;
  rows: number;
  from: number;
  to: number;
  /** First row with land in it, and one past the last. */
  top: number;
  foot: number;
  grid: Uint8Array;
  chunks: Uint8Array;
  blocks: Uint8Array;
  tiles: Uint8Array;
  colours: Uint16Array;
}
export function readLand(bytes: Uint8Array): LandBytes | null {
  if (bytes.length < LAND_HEAD) return null;
  const columns = u16(bytes, 0);
  const rows = bytes[2];
  let at = LAND_HEAD + columns * rows;
  if (!columns || !rows || bytes.length !== at + CHUNK_BYTES + BLOCK_BYTES + TILE_BYTES + 128 + FACE_BYTES) return null;
  const from = u16(bytes, 3);
  const to = u16(bytes, 5);
  const grid = bytes.subarray(LAND_HEAD, at);
  const chunks = bytes.subarray(at, (at += CHUNK_BYTES));
  const blocks = bytes.subarray(at, (at += BLOCK_BYTES));
  const tiles = new Uint8Array(0x10000);
  tiles.set(bytes.subarray(at, (at += TILE_BYTES)));
  tiles.set(bytes.subarray(at + 128, at + 128 + FACE_BYTES), FACE_AT);
  const some = (r: number): boolean => grid.subarray(r * columns + from, r * columns + to).some((c) => c !== 0);
  let top = 0;
  let foot = rows;
  while (top < foot - 1 && !some(top)) top++;
  while (foot > top + 1 && !some(foot - 1)) foot--;
  return {
    columns,
    rows,
    from,
    to,
    top,
    foot,
    grid,
    chunks,
    blocks,
    tiles,
    colours: Uint16Array.from({ length: 64 }, (_, i) => u16(bytes, at + i * 2)),
  };
}

/** The name-table entry of a cell of a chunk (0 to 15 across and down). */
function chunkCell(l: LandBytes, id: number, x: number, y: number): number {
  const block = u16(l.chunks, id * 0x80 + (y >> 1) * 16 + (x >> 1) * 2);
  const flip = (block >> 10) & 3;
  const cell = u16(l.blocks, (block & 0x3ff) * 8 + (((y & 1) ^ (flip >> 1)) * 2 + ((x & 1) ^ (flip & 1))) * 2);
  return blank(cell ^ (flip << 11));
}

export class Land {
  readonly bytes: LandBytes;
  /** The part shown, in pixels of the act. */
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  /** All of the part shown, small, and how many pixels of the act one of its pixels is. */
  readonly small: HTMLCanvasElement;
  readonly times: number;
  private readonly sheet: HTMLCanvasElement;
  private readonly slots = new Map<number, number>();
  private readonly icons = new Map<number, HTMLCanvasElement>();
  private readonly rgb: Uint8Array;

  constructor(bytes: LandBytes) {
    this.bytes = bytes;
    this.left = bytes.from * CHUNK;
    this.top = bytes.top * CHUNK;
    this.width = (bytes.to - bytes.from) * CHUNK;
    this.height = (bytes.foot - bytes.top) * CHUNK;
    this.rgb = cramPaletteRgb(bytes.colours);
    for (let r = bytes.top; r < bytes.foot; r++)
      for (let c = bytes.from; c < bytes.to; c++) {
        const id = bytes.grid[r * bytes.columns + c];
        if (id && !this.slots.has(id)) this.slots.set(id, this.slots.size);
      }
    this.sheet = this.drawChunks();
    const side = bytes.to - bytes.from > 160 ? SMALL_LONG : SMALL;
    this.times = CHUNK / side;
    this.small = el("canvas");
    this.small.width = (bytes.to - bytes.from) * side;
    this.small.height = (bytes.foot - bytes.top) * side;
    const ctx = this.small.getContext("2d")!;
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, this.small.width, this.small.height);
    ctx.imageSmoothingEnabled = true;
    this.lay(ctx, 0, 0, side, this.small.width, this.small.height);
  }

  private pixels(ctx: CanvasRenderingContext2D, side: number, cell: (x: number, y: number) => number, clear: boolean): ImageData {
    const image = ctx.createImageData(side, side);
    const one = new Uint8Array(64);
    for (let cy = 0; cy < side >> 3; cy++)
      for (let cx = 0; cx < side >> 3; cx++) {
        const entry = cell(cx, cy);
        if ((entry & 0x7ff) * 32 + 32 > this.bytes.tiles.length) continue;
        composeCell(this.bytes.tiles, entry, 0, 0, false, one, 0);
        for (let i = 0; i < 64; i++) {
          // Colour 0 of a line is see-through: nothing is there, and the page's black shows.
          if (!(one[i] & 15)) continue;
          const to = ((cy * 8 + (i >> 3)) * side + cx * 8 + (i & 7)) * 4;
          image.data.set(this.rgb.subarray(one[i] * 3, one[i] * 3 + 3), to);
          image.data[to + 3] = 255;
        }
      }
    if (!clear) for (let i = 3; i < image.data.length; i += 4) image.data[i] = 255;
    return image;
  }

  private drawChunks(): HTMLCanvasElement {
    const canvas = el("canvas");
    canvas.width = ACROSS * CHUNK;
    canvas.height = Math.max(1, Math.ceil(this.slots.size / ACROSS)) * CHUNK;
    const ctx = canvas.getContext("2d")!;
    for (const [id, slot] of this.slots)
      ctx.putImageData(
        this.pixels(ctx, CHUNK, (x, y) => chunkCell(this.bytes, id, x, y), false),
        (slot % ACROSS) * CHUNK,
        Math.floor(slot / ACROSS) * CHUNK,
      );
    return canvas;
  }

  /** The land's chunks with the part's corner at `x`, `y`, each `side` across, as far as they are on a picture of this size. */
  private lay(ctx: CanvasRenderingContext2D, x: number, y: number, side: number, width: number, height: number): void {
    const { grid, columns, from, to, top, foot } = this.bytes;
    for (let r = Math.max(0, Math.floor(-y / side)); r < foot - top && y + r * side < height; r++)
      for (let c = Math.max(0, Math.floor(-x / side)); c < to - from && x + c * side < width; c++) {
        const slot = this.slots.get(grid[(r + top) * columns + c + from]);
        if (slot === undefined) continue;
        const [x0, y0] = [Math.round(x + c * side), Math.round(y + r * side)];
        const [w, h] = [Math.round(x + (c + 1) * side) - x0, Math.round(y + (r + 1) * side) - y0];
        ctx.drawImage(this.sheet, (slot % ACROSS) * CHUNK, Math.floor(slot / ACROSS) * CHUNK, CHUNK, CHUNK, x0, y0, w, h);
      }
  }

  /** Under the marks of a map whose units are `times` pixels of the act: the small picture while that is enough, or the land itself. */
  under(o: ArtOverlayContext, times: number, folded: boolean): void {
    const a = o.toCanvas(0, 0);
    const side = o.toCanvas(CHUNK / times, 0).x - a.x;
    if (side <= SMALL * 1.1) {
      if (!folded) o.ctx.drawImage(this.small, a.x, a.y, (side * this.width) / CHUNK, (side * this.height) / CHUNK);
      return;
    }
    o.ctx.fillStyle = "#000";
    o.ctx.fillRect(a.x, a.y, (side * this.width) / CHUNK, (side * this.height) / CHUNK);
    this.lay(o.ctx, a.x, a.y, side, o.viewW * o.dpr, o.viewH * o.dpr);
  }

  /** What is in a monitor, 16 x 16 pixels as its screen shows it, or null for one that shows nothing. */
  icon(holds: number): HTMLCanvasElement | null {
    const tile = ICON_TILES[holds];
    if (!tile) return null;
    let canvas = this.icons.get(holds);
    if (!canvas) {
      canvas = el("canvas");
      canvas.width = canvas.height = 16;
      const ctx = canvas.getContext("2d")!;
      ctx.putImageData(
        this.pixels(ctx, 16, (x, y) => tile + x * 2 + y, true),
        0,
        0,
      );
      this.icons.set(holds, canvas);
    }
    return canvas;
  }
}
