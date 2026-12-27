import assert from "node:assert/strict";
import { test } from "node:test";
import { MIXES, PASSAGE, status, TURN } from "../status.ts";
import { rom } from "./play.ts";

/** Made-up work RAM: a game just begun, the player in Earth with these steps of sand and flasks. */
function memory(
  o: { place?: number; grains?: number; part?: number; flasks?: number[]; plane?: number; energy?: number } = {},
): Uint8Array {
  const ram = new Uint8Array(0x10000);
  const put = (at: number, v: number): void => {
    ram[at] = v >> 8;
    ram[at + 1] = v;
  };
  for (let i = 0; i < 4; i++) put(0xbf8e + i * 2, 10);
  put(0xbf8e, o.grains ?? 10);
  put(0xbfae, o.place ?? 0);
  put(0xbfb0, o.plane ?? 0);
  put(0xc076, o.part ?? 2700);
  put(0xc04c, 0xffff);
  put(0xbad0, o.place === undefined || o.place < 4 ? 1 : 0);
  ram[0xc0d0] = o.energy ?? 12;
  for (const [i, n] of (o.flasks ?? []).entries()) put(0xc056 + i * 2, n);
  return ram;
}

test("The mixes are the cartridge's own table", { skip: !rom }, () => {
  MIXES.forEach((mix, i) => {
    const [a, b] = mix.takes;
    const at = 0xdabd6 + i * 4;
    assert.deepEqual([...rom!.subarray(at, at + 4)], a === b ? [a, 2, 0, 0] : [a, 1, b, 1], mix.name);
  });
});

test("A mix is offered as often as the flasks allow", () => {
  const s = status(memory({ flasks: [3, 1, 0, 2] }))!;
  assert.deepEqual(
    s.mixes.map((m) => m.times),
    [1, 1, 0, 2, 0, 0, 1, 0, 0, 1, 0, 1],
  );
});

test("Turning a full glass over is told as the loss it is, and a nearly empty one as a gain", () => {
  const full = status(memory())!.mixes[TURN];
  assert.equal(full.effect, "The glass is full: this world ends at once");
  assert.equal(full.warn, true);
  const low = status(memory({ grains: 2, part: 1200 }))!.mixes[TURN];
  assert.equal(low.effect, "Time 2:10 → 12:00");
  assert.equal(low.warn, false);
  assert.equal(status(memory(), 50)!.time, 1080);
});

test("In the portal place only Passage does anything", () => {
  const s = status(memory({ place: -1 & 0xffff, flasks: [4, 4, 4, 4] }))!;
  assert.deepEqual(
    s.mixes.flatMap((m, i) => (m.usable ? [i] : [])),
    [PASSAGE],
  );
});

test("Before a game is started, and in a demo, there is nothing to show", () => {
  assert.equal(status(new Uint8Array(0x10000)), null);
  const demo = memory();
  demo[0xfee0] = 1;
  assert.equal(status(demo), null);
});
