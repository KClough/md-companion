// Ecco Jr.'s task boxes in the wide view, on made-up memory: no cartridge is needed.
import test from "node:test";
import assert from "node:assert/strict";
import { boxMiddles, boxPieces, shift } from "../boxes.ts";
import { LIST } from "../objects.ts";
import { BOX_KIND } from "../tasks.ts";

const putWord = (m: Uint8Array, at: number, v: number) => {
  m[at] = (v >> 8) & 0xff;
  m[at + 1] = v & 0xff;
};
const putLong = (m: Uint8Array, at: number, v: number) => {
  putWord(m, at, v >>> 16);
  putWord(m, at + 2, v & 0xffff);
};

/** Two boxes, their middles at (66, 24) and (32, 24) on the console's picture. */
function boxes(): Uint8Array {
  const ram = new Uint8Array(0x10000);
  putLong(ram, LIST, 0xffffb000);
  putLong(ram, 0xb000, 0xffffb080);
  const box = (at: number, x: number) => {
    putWord(ram, at + 0x10, 0x8011);
    ram[at + 0x14] = BOX_KIND;
    putWord(ram, at + 0x5c, x);
    putWord(ram, at + 0x60, 24);
  };
  box(0xb000, 66);
  box(0xb080, 32);
  return ram;
}

/** A sprite table at 0: each sprite's place on the console's picture, its size and the next sprite's number. */
function table(sprites: [number, number, number, number][]): Uint8Array {
  const vram = new Uint8Array(0x10000);
  sprites.forEach(([x, y, size, next], i) => {
    putWord(vram, i * 8, y + 128);
    vram[i * 8 + 2] = size;
    vram[i * 8 + 3] = next;
    putWord(vram, i * 8 + 4, 0x8000 + i);
    putWord(vram, i * 8 + 6, x + 128);
  });
  return vram;
}

test("the boxes' middles are the offsets the game adds to its camera", () => {
  assert.deepEqual(boxMiddles(boxes()), [
    [66, 24],
    [32, 24],
  ]);
});

test("each box's frame and the picture after it are taken, wherever they stand in the list, and no fish", () => {
  // Size 15 is 32 by 32, 13 is 32 by 16, 9 is 24 by 16, 5 is 16 by 16.
  const vram = table([
    [150, 100, 5, 1],
    [56, 18, 5, 2],
    [51, 12, 15, 3],
    [55, 16, 13, 4],
    [17, 12, 15, 5],
    [21, 16, 9, 6],
    [200, 90, 5, 7],
    [24, 18, 5, 0],
  ]);
  assert.deepEqual(
    boxPieces(boxes(), vram, 0).map((p) => [p.index, p.x, p.y]),
    [
      [2, 51, 12],
      [3, 55, 16],
      [4, 17, 12],
      [5, 21, 16],
    ],
  );
});

test("with no box in memory no sprite is taken", () => {
  assert.deepEqual(boxPieces(new Uint8Array(0x10000), table([[16, 8, 15, 0]]), 0), []);
});

test("a box on its way is taken two pixels behind its place in memory", () => {
  const vram = table([[49, 12, 15, 0]]);
  assert.deepEqual(
    boxPieces(boxes(), vram, 0).map((p) => [p.x, p.middle]),
    [[49, 64]],
  );
});

test("boxes keep to the left corner until found, and end in the right one", () => {
  assert.deepEqual(
    [32, 66, 134, 160, 186, 288].map((x) => shift(x, 320)),
    [0, 0, 0, 160, 320, 320],
  );
});
