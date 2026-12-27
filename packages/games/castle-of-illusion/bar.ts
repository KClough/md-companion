// Castle of Illusion's status bar in the lower edge of a wide picture: one bar right across. The
// renderer takes the console's own bar there as it was drawn (wideview.ts, `bottomPanel`); after the
// picture's last line the same pixels are laid out again, so letters, colours and fades stay the game's.
//
// The bar is four rows of the window plane: a border of five lines at the top and the bottom that
// repeats every 16 pixels, and four pieces of text between them on black. Column 15 of a repeat
// holds nothing but the border's two rails.

import type { WideRenderer } from "../../wideview/render.ts";

const SCREEN_WIDTH = 320;
export const BAR_LINES = 32;
const BORDER = 5;
const REPEAT = 16;
/** POWER, TRIES, ITEMS and SCORE: the first and last column of their cells, then of what is lit in them. */
export const PIECES = [
  [16, 64, 17, 58],
  [96, 152, 96, 152],
  [168, 232, 168, 226],
  [240, 304, 241, 304],
] as const;

/** The border's own column for each column of one `width` wide: whole repeats, and the odd pixels one at a time between two of them. */
function borderColumns(width: number): number[] {
  const repeats = Math.floor(width / REPEAT);
  const odd = width - repeats * REPEAT;
  const out: number[] = [];
  for (let k = 1; k <= repeats; k++) {
    for (let c = 0; c < REPEAT; c++) out.push(c);
    while (out.length < k * REPEAT + Math.round((odd * k) / repeats)) out.push(REPEAT - 1);
  }
  return out;
}

/** Where the lit part of each piece starts in a bar `width` wide: the outer two as far from the edges as in the original, even gaps between all four. */
function pieceStarts(width: number): number[] {
  const sizes = PIECES.map(([, , from, to]) => to - from);
  const left = PIECES[0][2];
  const right = SCREEN_WIDTH - PIECES[3][3];
  const gap = (width - left - right - sizes.reduce((a, b) => a + b)) / 3;
  return [left, Math.round(left + sizes[0] + gap), Math.round(left + sizes[0] + sizes[1] + 2 * gap), width - right - sizes[3]];
}

/** For each pixel of a bar `width` wide: the console's pixel of the bar (line * 320 + column) that goes there. */
function layOut(width: number): Int32Array {
  const plan = new Int32Array(width * BAR_LINES);
  const border = borderColumns(width);
  const starts = pieceStarts(width);
  for (let y = 0; y < BAR_LINES; y++) {
    const from = y * SCREEN_WIDTH;
    const to = y * width;
    if (y < BORDER || y >= BAR_LINES - BORDER) {
      border.forEach((column, x) => {
        plan[to + x] = from + column;
      });
      continue;
    }
    plan.fill(from, to, to + width);
    PIECES.forEach(([first, last, lit], i) => {
      for (let c = first; c < last; c++) plan[to + starts[i] + c - lit] = from + c;
    });
  }
  return plan;
}

export class StatusBar {
  private plan: Int32Array = new Int32Array(0);
  private planWidth = 0;
  private readonly held = new Uint32Array(SCREEN_WIDTH * BAR_LINES);

  /** Lays the bar out again; the renderer has put it in the lower left corner. `lines`: those from its first to the picture's last (16 empty ones follow it at 50 Hz). */
  draw(renderer: WideRenderer, lines: number): void {
    const { pixels, outWidth, outHeight, seenWidth, seenHeight } = renderer;
    // A zoom too big for the screen cuts these off each side; the renderer has moved the bar in by them.
    const cutX = seenWidth < outWidth ? Math.ceil((outWidth - seenWidth) / 2) : 0;
    const cutY = seenHeight < outHeight ? Math.ceil((outHeight - seenHeight) / 2) : 0;
    const width = outWidth - 2 * cutX;
    const top = (outHeight - lines - cutY) * outWidth;
    const from = top + Math.min(cutX, outWidth - SCREEN_WIDTH);
    if (this.planWidth !== width) {
      this.planWidth = width;
      this.plan = layOut(width);
    }
    const { held, plan } = this;
    for (let y = 0; y < BAR_LINES; y++) {
      const row = from + y * outWidth;
      held.set(pixels.subarray(row, row + SCREEN_WIDTH), y * SCREEN_WIDTH);
    }
    // Out to the picture's own edges, for the part of a pixel a cut can leave in sight; and the empty lines.
    for (let y = 0; y < lines; y++) pixels.fill(pixels[from + y * outWidth], top + y * outWidth, top + (y + 1) * outWidth);
    for (let y = 0, i = 0; y < BAR_LINES; y++) {
      const row = top + y * outWidth + cutX;
      for (let x = 0; x < width; x++, i++) pixels[row + x] = held[plan[i]];
    }
  }
}
