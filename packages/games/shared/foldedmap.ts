// A long level laid on a page in rows, as the lines of a book go on, and a tall one in columns, so that all of it is
// shown as large as the page allows. One picture comes out, so that the shared map panel pinches, drags and follows on it.
import { el } from "./dom.ts";

export interface Fold {
  /** One piece in pixels of the level, how many there are, and the strip between two. */
  width: number;
  height: number;
  pieces: number;
  /** Side by side (a tall level) instead of one under the other. */
  columns: boolean;
  gap: number;
}

export const foldedSize = (f: Fold): [number, number] => {
  const all = (one: number): number => one * f.pieces + f.gap * (f.pieces - 1);
  return f.columns ? [all(f.width), f.height] : [f.width, all(f.height)];
};

/** The fold that shows a level of this size largest in this room; more pieces only where they gain a good deal. */
export function fold(width: number, height: number, roomW: number, roomH: number): Fold {
  const columns = height > width;
  let best: Fold = { width, height, pieces: 1, columns, gap: 24 };
  const scale = (f: Fold): number => {
    const [w, h] = foldedSize(f);
    return Math.min(roomW / w, roomH / h);
  };
  for (let n = 2; n <= 8; n++) {
    // Whole blocks, so that no cell is cut.
    const part = Math.ceil((columns ? height : width) / n / 16) * 16;
    const f: Fold = { width: columns ? width : part, height: columns ? part : height, pieces: n, columns, gap: 24 };
    if (scale(f) > scale(best) * 1.1) best = f;
  }
  return best;
}

/** Where a place of the level lies on the folded picture. */
export function foldPoint(f: Fold, x: number, y: number): { x: number; y: number } {
  const last = f.pieces - 1;
  if (f.columns) {
    const n = Math.max(0, Math.min(last, Math.floor(y / f.height)));
    return { x: x + n * (f.width + f.gap), y: y - n * f.height };
  }
  const n = Math.max(0, Math.min(last, Math.floor(x / f.width)));
  return { x: x - n * f.width, y: y + n * (f.height + f.gap) };
}

/** The level's picture folded, drawn once. `seam` is the colour between two pieces. */
export function folded(picture: HTMLCanvasElement, f: Fold, seam: string): HTMLCanvasElement {
  if (f.pieces === 1) return picture;
  const canvas = el("canvas");
  [canvas.width, canvas.height] = foldedSize(f);
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = seam;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  for (let n = 0; n < f.pieces; n++) {
    const [fromX, fromY] = f.columns ? [0, n * f.height] : [n * f.width, 0];
    const to = foldPoint(f, fromX, fromY);
    ctx.fillStyle = "#000";
    ctx.fillRect(to.x, to.y, f.width, f.height);
    ctx.drawImage(picture, fromX, fromY, f.width, f.height, to.x, to.y, f.width, f.height);
  }
  return canvas;
}
