// Health and money are the leading run of high priority sprites at the top of the scrolling field:
// check both icons, the counters and every health segment together. The speech box is sprites too,
// with a corner piece at each of its four corners. Leave anything else alone, including menus and
// incomplete sprite lists during a fade.
import type { Genesis } from "../../machine/src/genesis.ts";
import type { OwnSizePiece } from "../../machine/src/game.ts";
import { u16 } from "../shared/bytes.ts";

interface Sprite {
  index: number;
  x: number;
  y: number;
  w: number;
  h: number;
  word: number;
}

/** The sprite list in drawing order (the first is in front), as the console's own positions. */
function spriteList(m: Genesis): Sprite[] {
  const { vram: v, reg } = m.vdp;
  const table = (reg[5] & 126) << 9;
  const list: Sprite[] = [];
  for (let index = 0, n = 0; n < 80; n++) {
    const a = table + index * 8;
    const size = v[a + 2];
    list.push({
      index,
      x: (u16(v, a + 6) & 511) - 128,
      y: (u16(v, a) & 511) - 128,
      w: (((size >> 2) & 3) + 1) * 8,
      h: ((size & 3) + 1) * 8,
      word: u16(v, a + 4),
    });
    index = v[a + 3] & 127;
    if (!index || index >= 80) break;
  }
  return list;
}

/** The health and money sprites, or none when the list is not the one of play. */
function statusSprites(list: Sprite[]): Sprite[] {
  const is = (s: Sprite | undefined, x: number, y: number, w: number, h: number, word: number) =>
    !!s && s.x === x && s.y === y && s.w === w && s.h === h && s.word === word;
  // The status display is one run of the list: sprite 1, then from the last piece down to 2. It comes
  // first, or behind the speech box's sprites while someone talks.
  const first = list.findIndex((s) => s.index === 1);
  if (first < 0 || !is(list[first], 16, 8, 16, 16, 0x80f0)) return [];
  const end = list[first + 1]?.index ?? 0;
  if (end < 5 || end > 14) return [];
  const run = list.slice(first, first + end);
  const at = (i: number) => run[i === 1 ? 0 : end - i + 1];
  for (let i = end; i >= 2; i--) if (at(i)?.index !== i) return [];
  if (!is(at(2), 32, 16, 16, 8, 0x8082) || !is(at(end - 1), 120, 8, 16, 16, 0x80ec) || !is(at(end), 144, 16, 32, 8, 0x8088)) return [];
  for (let i = 3; i < end - 1; i++) {
    const s = at(i);
    if (s.h !== 8 || s.word < 0x8080 || s.word >= 0x8100 || s.x !== 16 + 32 * (i - 3) || s.y !== 28) return [];
  }
  return run;
}

/** The speech box: its frame and everything written in it, or none unless all four corners stand. */
function speechSprites(list: Sprite[]): Sprite[] {
  const corner = (word: number) => list.find((s) => s.word === word && s.w === 8 && s.h === 32);
  const tl = corner(0x80e0),
    tr = corner(0x88e0),
    bl = corner(0x90e0),
    br = corner(0x98e0);
  if (!tl || !tr || !bl || !br || tr.y !== tl.y || bl.x !== tl.x || br.x !== tr.x || br.y !== bl.y) return [];
  if (tr.x <= tl.x || bl.y <= tl.y) return [];
  // High priority, first palette: the frame, the words and the sign to go on. The town's sprites are low.
  return list.filter((s) => (s.word & 0xe000) === 0x8000 && s.x >= tl.x && s.x < tr.x + 8 && s.y >= tl.y && s.y < bl.y + 40);
}

/** Sprites drawn into a picture of their own, in the game's colours now. */
function picture(m: Genesis, sprites: Sprite[], at: OwnSizePiece["at"]): OwnSizePiece {
  const left = Math.min(...sprites.map((s) => s.x)),
    top = Math.min(...sprites.map((s) => s.y));
  const width = Math.max(...sprites.map((s) => s.x + s.w)) - left,
    height = Math.max(...sprites.map((s) => s.y + s.h)) - top;
  const rgba = new Uint8ClampedArray(width * height * 4);
  const { vram, cram } = m.vdp;
  const levels = m.renderer!.levels;
  for (let n = sprites.length - 1; n >= 0; n--) {
    const s = sprites[n];
    const tile = s.word & 0x7ff,
      palette = (s.word >> 9) & 0x30;
    for (let y = 0; y < s.h; y++)
      for (let x = 0; x < s.w; x++) {
        const tx = s.word & 0x800 ? s.w - 1 - x : x,
          ty = s.word & 0x1000 ? s.h - 1 - y : y;
        // A sprite's tiles run down its columns.
        const byte = vram[(((tile + (tx >> 3) * (s.h >> 3) + (ty >> 3)) & 0x7ff) << 5) + (ty & 7) * 4 + ((tx & 7) >> 1)];
        const colour = tx & 1 ? byte & 15 : byte >> 4;
        if (!colour) continue;
        const c = cram[palette + colour];
        const to = ((s.y - top + y) * width + s.x - left + x) * 4;
        rgba[to] = levels[(c >> 1) & 7];
        rgba[to + 1] = levels[(c >> 5) & 7];
        rgba[to + 2] = levels[(c >> 9) & 7];
        rgba[to + 3] = 255;
      }
  }
  return { rgba, width, height, at };
}

/**
 * Takes the status display to the edges of a wider picture. With `own`, the player draws it and the
 * speech box itself: they are left out of the picture and returned as pieces.
 */
export function placeHud(m: Genesis, flags: Uint8Array, entries: Int16Array, width: number, height: number, own = false): OwnSizePiece[] {
  const dx = (width - 320) >> 1,
    dy = (height - 224) >> 1;
  if (dx < 0 || dy < 0 || !(dx || dy)) return [];
  const list = spriteList(m);
  const status = statusSprites(list);
  const set = (s: Sprite, x: number, y: number) => {
    flags[s.index] = 2;
    entries[s.index * 4] = x;
    entries[s.index * 4 + 1] = y;
    entries[s.index * 4 + 2] = m.vdp.vram[((m.vdp.reg[5] & 126) << 9) + s.index * 8 + 2];
    entries[s.index * 4 + 3] = s.word;
  };
  if (!own) {
    // The coin and the money go to the right edge, the rest to the left.
    for (const s of status) set(s, s.x + (s.x >= 120 && s.y < 28 ? dx + 128 : -dx), s.y - dy);
    return [];
  }
  const pieces: OwnSizePiece[] = [];
  for (const [sprites, at] of [
    [status, "top-left"],
    [speechSprites(list), "bottom"],
  ] as const) {
    if (!sprites.length) continue;
    pieces.push(picture(m, sprites, at));
    for (const s of sprites) set(s, s.x, 0x4000); // far below any line: not drawn in the picture
  }
  return pieces;
}
