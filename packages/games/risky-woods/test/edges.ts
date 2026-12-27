import assert from "node:assert/strict";
import type { Genesis } from "../../../machine/src/genesis.ts";
import { wideRenderer } from "../../../wideview/render.ts";
import type { MapSource } from "../../../wideview/render.ts";
import { FIELD, foreground, mapEnd, readStage, word } from "../map.ts";

// Independent pixel check across both seams. Use the chip's live list, never
// the wide renderer's sprite buffers. The far objects come from the module's own list here
// (objects.test.ts holds its sums against the game's), behind the chip's. Count even frames with no margin sprites:
// a copy appearing on those frames is just as much a failure as a missing one.
export function inspectEdges(m: Genesis) {
  const r = wideRenderer(m)!;
  const { vram, sat, cram } = m.vdp;
  const render = r.renderLine.bind(r);
  const EDGE = 512; // room beside the console's picture
  const pixels = new Uint16Array(EDGE + 320 + EDGE);
  const stats = { frames: 0, left: 0, right: 0, leftFrames: 0, rightFrames: 0 };
  let left = 0,
    right = 0;
  function colour(attr: number, x: number, y: number, bank: Uint8Array = vram) {
    const at = (attr & 2047) * 32 + y * 4 + (x >> 1);
    const ink = (bank[at] >> (x & 1 ? 0 : 4)) & 15;
    return ink ? ink | ((attr >> 9) & 48) | (attr & 0x8000) : 0;
  }
  function plane(attr: number, x: number, y: number) {
    return colour(attr, (x & 7) ^ (attr & 2048 ? 7 : 0), (y & 7) ^ (attr & 4096 ? 7 : 0));
  }
  r.renderLine = (y) => {
    render(y);
    if (!r.mapDrawn || y >= FIELD) return;
    if (y === 0) {
      left = 0;
      right = 0;
    }
    pixels.fill(0);
    let id = 0;
    for (let n = 0; n < 80; n++) {
      const a = id * 8;
      const sy = (word(sat, a) & 511) - 128;
      const size = sat[a + 2],
        w = 8 * (1 + ((size >> 2) & 3)),
        h = 8 * (1 + (size & 3));
      if (y >= sy && y < sy + h) {
        const sx = (word(vram, 0x1006 + a) & 511) - 128;
        const attr = word(vram, 0x1004 + a);
        const dy = attr & 4096 ? h - 1 - (y - sy) : y - sy;
        for (let dx = 0; dx < w; dx++) {
          const x = sx + (attr & 2048 ? w - 1 - dx : dx);
          const index = x + EDGE;
          if (!pixels[index]) pixels[index] = colour(attr + (dx >> 3) * (h >> 3) + (dy >> 3), dx & 7, dy & 7);
        }
      }
      id = sat[a + 3] & 127;
      if (!id) break;
    }
    const map = r.map as MapSource;
    const e = map.extraEntry!;
    for (let n = 0; n < map.extraCount! * 4; n += 4) {
      const w = 8 * (1 + ((e[n + 2] >> 2) & 3)),
        h = 8 * (1 + (e[n + 2] & 3)),
        attr = e[n + 3];
      if (y < e[n + 1] || y >= e[n + 1] + h) continue;
      for (let dx = 0; dx < w; dx++) {
        const index = e[n] + (attr & 2048 ? w - 1 - dx : dx) + EDGE;
        const dy = y - e[n + 1];
        if (index >= 0 && index < pixels.length && !pixels[index])
          pixels[index] = colour(attr + (dx >> 3) * (h >> 3) + (dy >> 3), dx & 7, dy & 7, map.extraTiles);
      }
    }
    const stage = readStage(m.ram, { number: 0, width: 0, blocks: 0, tiles: 0, words: false })!;
    // A shake moves the foreground only.
    const ay = y + ((m.vdp.vsram[0] << 21) >> 21);
    if (ay >= FIELD) return;
    const line = 0x1400 + (y & ~7) * 4;
    const cam = word(m.ram, 0x11d0);
    const ax = cam + (((-word(vram, line) - cam + 256) & 511) - 256);
    const bx = -word(vram, line + 2);
    for (let x = -r.left; x < 320 + r.right; x++) {
      if (x >= 8 && x < 312) continue;
      const wx = ax + x;
      if (wx < 0 || wx >= mapEnd(stage) * 8) continue;
      const a = plane(foreground(m.ram, stage, wx >> 3, ay >> 3), wx, ay);
      const b = plane(word(vram, (y >> 3) * 128 + (((bx + x) >> 3) & 63) * 2), bx + x, y);
      const s = pixels[x + EDGE];
      const top = Math.max(s, a, b) & 0x8000;
      const visible = (s & 0x8000) === top && s ? s : (a & 0x8000) === top && a ? a : b;
      if (s && (s & 0x8000) === top) {
        if (x < 0) left++;
        if (x >= 320) right++;
      }
      const v = cram[visible ? visible & 63 : m.vdp.reg[7] & 63];
      const expected = ((v >> 1) & 7) * 34 + ((v >> 5) & 7) * 34 * 256 + ((v >> 9) & 7) * 34 * 65536;
      const actual = r.pixels[y * r.outWidth + r.left + x] & 0xffffff;
      if (actual !== expected) assert.fail("edge frame, x, y, expected, actual " + [m.frame + 1, x, y, expected, actual]);
    }
    if (y === FIELD - 1) {
      stats.frames++;
      stats.left += left;
      stats.right += right;
      if (left) stats.leftFrames++;
      if (right) stats.rightFrames++;
    }
  };
  return stats;
}
