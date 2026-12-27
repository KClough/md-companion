// The whole table in one picture, for two screens above each other (TallTable). The bigger picture of wideview.ts draws
// it: asked for the table's own size it stands still while the console's part moves over it.
import type { TallTable } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { wideRenderer } from "../../wideview/render.ts";
import { u16 } from "../shared/bytes.ts";
import { HEIGHT, TABLE_LINES, WIDTH } from "./table.ts";

/** Room on every side, for a frame in which the camera in memory is a step ahead of the chip's. */
const SPARE = 16;
const DISPLAY = 24;
/** Its lines with letters. */
const TEXT_AT = 2;
const TEXT_LINES = 13;
const SCREEN = 320;
/** The score, packed decimal, and which ball is played. */
const SCORE = 0x8432;
const WHICH = 0x843c;
const RADIUS = 8;

export function tallTable(
  machine: Genesis,
  corner: () => { x: number; y: number } | null,
  ball: () => { x: number; y: number } | null,
  /** Lines of the score display at the foot of the picture now. */
  display: () => number,
): TallTable {
  const view = { width: WIDTH + 2 * SPARE, height: HEIGHT + 2 * SPARE + DISPLAY };
  return {
    view,
    width: WIDTH,
    height: HEIGHT,
    place() {
      const at = corner();
      const renderer = machine.renderer;
      if (!at || !renderer) return null;
      const fits = at.x >= 0 && at.y >= 0 && at.x + WIDTH <= renderer.outWidth && at.y + HEIGHT <= renderer.outHeight - display();
      return fits ? at : null;
    },
    ball() {
      const at = ball();
      return at && { ...at, radius: RADIUS };
    },
    words() {
      const { ram } = machine;
      let score = 0;
      for (let i = 0; i < 4; i++) score = score * 100 + (ram[SCORE + i] >> 4) * 10 + (ram[SCORE + i] & 15);
      return [
        { label: "Score", value: score.toLocaleString("en-US") },
        ...(u16(ram, WHICH) > 0 ? [{ label: "Ball", value: String(u16(ram, WHICH)) }] : []),
      ];
    },
    line(pixels, stride) {
      if (display() === 0) return null;
      const top = (machine.renderer?.outHeight ?? 0) - DISPLAY + TEXT_AT;
      const high = TEXT_LINES;
      // Letters have colours of their own; the first columns are always empty.
      const empty = new Set<number>();
      for (let y = 0; y < high; y++) for (let x = 0; x < 16; x++) empty.add(pixels[(top + y) * stride + x]);
      const plain = (x: number): boolean => {
        for (let y = 0; y < high; y++) if (!empty.has(pixels[(top + y) * stride + x])) return false;
        return true;
      };
      let from = 0;
      let to = stride;
      while (from < to && plain(from)) from++;
      while (to > from && plain(to - 1)) to--;
      if (from === to) return null;
      const width = to - from;
      const out = new Uint32Array(width * high);
      for (let y = 0; y < high; y++) out.set(pixels.subarray((top + y) * stride + from, (top + y) * stride + to), y * width);
      return { width, height: high, pixels: out };
    },
    consolePicture({ pixels, outWidth }) {
      const height = TABLE_LINES + DISPLAY;
      const out = new Uint32Array(SCREEN * height);
      const renderer = wideRenderer(machine);
      const [left, top] = [renderer?.left ?? 0, renderer?.top ?? 0];
      const rows = renderer?.outHeight ?? 0;
      for (let y = 0; y < height; y++) {
        const foot = y >= height - display();
        const row = (foot ? rows - height + y : top + y) * outWidth + (foot ? (outWidth - SCREEN) >> 1 : left);
        out.set(pixels.subarray(row, row + SCREEN), y * SCREEN);
      }
      return { width: SCREEN, height, pixels: out };
    },
  };
}
