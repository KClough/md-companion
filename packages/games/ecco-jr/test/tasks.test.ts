// Ecco Jr.'s tasks, on made-up memory: no cartridge is needed.
import test from "node:test";
import assert from "node:assert/strict";
import { BOX_KIND, DONE, FIND_ROUTINE, WANTED, readTasks } from "../tasks.ts";
import { LIST } from "../objects.ts";
import { drawPieces } from "../icons.ts";
import { JrObserver } from "../companion/find.ts";
import { leftLine } from "../companion/findmap.ts";
import { BLOCK_TABLE, CTX_A, HEIGHT, MAP, WIDTH } from "../wideview.ts";

const putWord = (m: Uint8Array, at: number, v: number) => {
  m[at] = (v >> 8) & 0xff;
  m[at + 1] = v & 0xff;
};
const putLong = (m: Uint8Array, at: number, v: number) => {
  putWord(m, at, v >>> 16);
  putWord(m, at + 2, v & 0xffff);
};

/** A level with two task boxes (pictures 5 and 2) and, when `thing` is given, the thing box 1 asks for. */
function level(thing?: { x: number; y: number }, map = 0xce9d8): Uint8Array {
  const ram = new Uint8Array(0x10000);
  putLong(ram, BLOCK_TABLE, 0xd5c00);
  putLong(ram, CTX_A + MAP, map);
  putWord(ram, CTX_A + WIDTH, 115);
  putWord(ram, CTX_A + HEIGHT, 14);
  ram[WANTED] = 0b11;
  const box = (at: number, next: number, bit: number, picture: number, kind: number) => {
    putLong(ram, at, next);
    putLong(ram, at + 0x0c, FIND_ROUTINE);
    putWord(ram, at + 0x10, 0x8011);
    putWord(ram, at + 0x12, bit);
    ram[at + 0x14] = BOX_KIND;
    putWord(ram, at + 0x64, 7);
    putWord(ram, at + 0x66, 3);
    putWord(ram, at + 0x6c, picture);
    ram[at + 0x70] = kind;
  };
  putLong(ram, LIST, 0xffffb000);
  box(0xb000, 0xffffb080, 1, 2, 0x3f);
  box(0xb080, thing ? 0xffffb100 : 0, 0, 5, 0x44);
  if (thing) {
    putWord(ram, 0xb100 + 0x10, 0xc011);
    ram[0xb100 + 0x14] = 0x3f;
    putWord(ram, 0xb100 + 0x18, 7);
    putWord(ram, 0xb100 + 0x1a, 3);
    putWord(ram, 0xb100 + 0x24, thing.x);
    putWord(ram, 0xb100 + 0x28, thing.y);
  }
  return ram;
}

test("the tasks are the boxes in bit order, and the count is the game's two bytes", () => {
  const ram = level();
  const t = readTasks(ram);
  assert.deepEqual(
    t.list.map((x) => [x.bit, x.picture, x.done]),
    [
      [0, 5, false],
      [1, 2, false],
    ],
  );
  assert.equal(t.left, 2);
  assert.equal(t.total, 2);
  ram[DONE] = 0b10;
  const after = readTasks(ram);
  assert.equal(after.left, 1);
  assert.deepEqual(
    after.list.map((x) => x.done),
    [false, true],
  );
});

test("a wanted thing is seen only when its kind and both numbers match the box", () => {
  assert.equal(readTasks(level()).list[1].seen, null);
  assert.deepEqual(readTasks(level({ x: 900, y: 300 })).list[1].seen, { x: 900, y: 300 });
  const other = level({ x: 900, y: 300 });
  putWord(other, 0xb100 + 0x1a, 4);
  assert.equal(readTasks(other).list[1].seen, null);
  const unread = level({ x: 900, y: 300 });
  putLong(unread, 0xb000 + 0x0c, 0x9a64a);
  assert.equal(readTasks(unread).list[1].seen, null);
});

test("a mark stays after the thing leaves the list, and goes when the task is done, the level changes or the frames go back", () => {
  const o = new JrObserver();
  const marks = (ram: Uint8Array, frame: number) => {
    o.take(frame, ram, []);
    // The map itself is off here (no picture was sent): read the kept marks through a level's views.
    return (o as unknown as { marks: Map<number, { x: number; y: number }> }).marks;
  };
  assert.equal(marks(level({ x: 900, y: 300 }), 100).get(1)?.x, 900);
  assert.equal(marks(level(), 108).get(1)?.x, 900);
  const done = level();
  done[DONE] = 0b10;
  assert.equal(marks(done, 116).size, 0);
  assert.equal(marks(level({ x: 500, y: 200 }), 124).size, 1);
  assert.equal(marks(level(undefined, 0xd0000), 132).size, 0);
  assert.equal(marks(level({ x: 500, y: 200 }), 140).size, 1);
  assert.equal(marks(level(), 20).size, 0);
});

test("a picture's pieces are drawn in the chip's colours, a sprite's tiles running down its columns", () => {
  const rom = new Uint8Array(0x400);
  // Two tiles, one above the other (size 1: one cell wide, two high): the first all colour 1, the second all colour 2.
  rom.fill(0x11, 0x200, 0x220);
  rom.fill(0x22, 0x220, 0x240);
  const cram = new Uint16Array(64);
  cram[16 + 1] = 0x00e;
  cram[16 + 2] = 0xe00;
  const icon = drawPieces(rom, new Uint8Array(0x10000), cram, [{ dx: -4, dy: -8, size: 1, attr: 0x2000, tiles: 0x200, count: 2 }])!;
  assert.equal(icon.width, 8);
  assert.equal(icon.height, 16);
  assert.deepEqual([...icon.rgba.subarray(0, 4)], [252, 0, 0, 255]);
  assert.deepEqual([...icon.rgba.subarray(8 * 8 * 4, 8 * 8 * 4 + 4)], [0, 0, 252, 255]);
});

test("the count's words", () => {
  assert.equal(leftLine(2, 2), "2 left");
  assert.equal(leftLine(0, 2), "All found");
  assert.equal(leftLine(0, 0), "");
});
