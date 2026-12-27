// The GPU's copy of video memory equals the console's after every frame, though only the changed rows are sent.
import { test } from "node:test";
import assert from "node:assert/strict";

import { ChipMap } from "../../wideview/chipmap.ts";
import { ChipComposer } from "../presentchip.ts";

/** A stand-in for WebGL2 that keeps the tile texture's bytes and counts what is sent to it. */
function fakeGl() {
  const held = new Uint8Array(0x20000);
  const sent = { bytes: 0, calls: 0 };
  const texSubImage2D = (...a: unknown[]) => {
    if (a[6] !== "RED_INTEGER") return;
    const [y, width, height] = [a[3] as number, a[4] as number, a[5] as number];
    held.set((a[8] as Uint8Array).subarray(0, width * height), y * 256);
    sent.bytes += width * height;
    sent.calls++;
  };
  const gl = new Proxy({} as Record<string, unknown>, {
    get: (_, name: string) => (name === "texSubImage2D" ? texSubImage2D : /^[A-Z]/.test(name) ? name : () => ({})),
  });
  return { gl: gl as unknown as WebGL2RenderingContext, held, sent };
}

test("only the rows of video memory that changed are sent, and the chip holds the console's own", () => {
  const { gl, held, sent } = fakeGl();
  const composer = new ChipComposer(gl, () => {});
  const chip = new ChipMap();
  const frame = (change: (memory: Uint8Array) => void) => {
    change(chip.tiles);
    chip.tilesVersion++;
    Object.assign(sent, { bytes: 0, calls: 0 });
    composer.compose({}, {}, chip, 8, 8);
    assert.deepEqual(held.subarray(0, 0x10000), chip.tiles.subarray(0, 0x10000));
  };
  chip.bankVersion = -1; // no bank of the map's own here
  frame((m) => {
    for (let i = 0; i < 0x10000; i++) m[i] = (i * 7 + 1) & 0xff;
  });
  assert.equal(sent.bytes, 0x10000);
  frame((m) => void m.fill(9, 0xf800, 0xfa80)); // the sprites' table: 640 bytes in three rows
  assert.deepEqual(sent, { bytes: 768, calls: 1 });
  frame((m) => {
    m[0]++;
    m[0xffff]++;
  });
  assert.deepEqual(sent, { bytes: 512, calls: 2 });
  frame((m) => {
    for (let row = 10; row < 30; row += 2) m[row * 256 + 5]++;
  });
  assert.deepEqual(sent, { bytes: 19 * 256, calls: 1 });
});
