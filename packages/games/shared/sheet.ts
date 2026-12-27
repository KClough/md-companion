// A panel's picture as plain pixels, with boxes, frames and letters of our own (smallletters.ts).
// No page is needed to draw on it, so what a test or a tool sees is what the player sees, pixel for
// pixel. Pure.
import { GLYPH_W, closeGlyph, closeWidth, glyph, lineWidth } from "./smallletters.ts";

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
/** 0xRRGGBB as a pixel of a page's picture (red first in memory). */
export const packed = (rgb: number) => (0xff000000 | ((rgb & 0xff) << 16) | (rgb & 0xff00) | (rgb >> 16)) >>> 0;

export class Sheet {
  readonly w: number;
  readonly h: number;
  readonly px: Uint32Array<ArrayBuffer>;
  constructor(w: number, h: number) {
    this.w = w;
    this.h = h;
    this.px = new Uint32Array(w * h);
  }
  fill(x: number, y: number, w: number, h: number, rgb: number): void {
    const c = packed(rgb);
    const x0 = Math.max(0, Math.round(x)),
      x1 = Math.min(this.w, Math.round(x + w));
    if (x1 <= x0) return;
    for (let row = Math.max(0, Math.round(y)); row < Math.min(this.h, Math.round(y + h)); row++)
      this.px.fill(c, row * this.w + x0, row * this.w + x1);
  }
  frame(b: Box, thick: number, rgb: number): void {
    this.fill(b.x, b.y, b.w, thick, rgb);
    this.fill(b.x, b.y + b.h - thick, b.w, thick, rgb);
    this.fill(b.x, b.y, thick, b.h, rgb);
    this.fill(b.x + b.w - thick, b.y, thick, b.h, rgb);
  }
  text(words: string, x: number, y: number, k: number, rgb: number): void {
    for (const char of words) {
      glyph(char)?.forEach((bits, row) => {
        for (let col = 0; col < GLYPH_W; col++) if (bits & (16 >> col)) this.fill(x + col * k, y + row * k, k, k, rgb);
      });
      x += (GLYPH_W + 1) * k;
    }
  }
  centred(words: string, b: Box, y: number, k: number, rgb: number): void {
    this.text(words, b.x + ((b.w - lineWidth(words) * k) >> 1), y, k, rgb);
  }
  /** The same in letters set close. */
  close(words: string, x: number, y: number, k: number, rgb: number): void {
    for (const char of words) {
      const { rows, left, width } = closeGlyph(char);
      rows.forEach((bits, row) => {
        for (let col = 0; col < width; col++) if (bits & (16 >> (col + left))) this.fill(x + col * k, y + row * k, k, k, rgb);
      });
      x += (width + 1) * k;
    }
  }
  closeCentred(words: string, b: Box, y: number, k: number, rgb: number): void {
    this.close(words, b.x + ((b.w - closeWidth(words) * k) >> 1), y, k, rgb);
  }
}
