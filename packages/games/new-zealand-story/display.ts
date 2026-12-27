// The status display round a bigger picture: the score at the top, lives and air in the lower left corner, the letters the player
// has at the right edge. The game writes all of it into plane A, which never scrolls and holds nothing else in a round; only the
// mark on the air bar is a sprite. Each cell gets a fixed place in the whole picture, whatever part of it is the console's.
import type { Genesis } from "../../machine/src/genesis.ts";
import type { WideRenderer } from "../../wideview/render.ts";
import { u16 } from "../shared/bytes.ts";

const PLANE = 0xc000;
const ROW = 256;
const LIST = 0xbc00;
/** The mark on the air bar, an 8 x 8 sprite ($AAA0). */
const AIR_MARK = 0x8079;
/** The letters: two columns from the seventh row on, two rows each ($A804). */
const LETTERS_X = 29;
const LETTERS_Y = 6;
/** Below this row the lives ($9E74) and the air bar ($AA5A). */
const FOOT = 22;
const NOWHERE = 0x4000;
const MAX = 128;

export class Display {
  /** Four numbers a piece, as MapSource.statusEntry. */
  readonly entries = new Int16Array(MAX * 4);
  count = 0;

  /** As the frame begins. The game's own mark on the air bar is put away in `set` and `moved` (MapSource.spriteSet, spriteEntry). */
  read({ vdp }: Genesis, picture: WideRenderer, set: Uint8Array, moved: Int16Array): void {
    this.count = 0;
    const { vram } = vdp;
    // A zoom too big for the screen cuts the picture evenly at both sides.
    const cutX = Math.max(0, Math.ceil((picture.outWidth - picture.seenWidth) / 2));
    const cutY = Math.max(0, Math.ceil((picture.outHeight - picture.seenHeight) / 2));
    const spareX = picture.outWidth - 256;
    const spareY = picture.outHeight - 224;
    const place = (x: number, y: number, entry: number): void => {
      const [column, row] = [x >> 3, y >> 3];
      const letter = column >= LETTERS_X && row >= LETTERS_Y && row < LETTERS_Y + 12;
      const foot = row >= FOOT && column < 16;
      const right = letter ? spareX - cutX : foot ? cutX : spareX >> 1;
      const down = foot ? spareY - cutY : row < LETTERS_Y ? cutY : spareY >> 1;
      if (this.count < MAX) this.entries.set([x + right - picture.left, y + down - picture.top, 0, entry], this.count++ * 4);
    };
    for (let n = 0, i = 0; n < 64; n++) {
      const at = LIST + i * 8;
      if (u16(vram, at + 4) === AIR_MARK) {
        place((u16(vram, at + 6) & 0x1ff) - 128, (u16(vram, at) & 0x1ff) - 128, AIR_MARK);
        set[i] = 2;
        moved[i * 4 + 1] = NOWHERE;
      }
      i = vram[at + 3] & 0x7f;
      if (i === 0 || i >= 64) break;
    }
    for (let y = 0; y < 28; y++)
      for (let x = 0; x < 32; x++) {
        const entry = u16(vram, PLANE + y * ROW + x * 2);
        if (entry !== 0) place(x * 8, y * 8, entry);
      }
  }
}
