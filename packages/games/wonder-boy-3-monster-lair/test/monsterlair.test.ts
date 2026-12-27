import assert from "node:assert/strict";
import { test } from "node:test";
import { buttonMask } from "../../../machine/src/genesis.ts";
import { gameFor } from "../../index.ts";
import { pagePanels } from "../companion/pagepanels.ts";
import { word } from "../map.ts";
import { game } from "../module.ts";
import { status } from "../status.ts";
import { before } from "../wideview.ts";
import { pair, play, rom } from "./play.ts";

test("the cartridge is known, and one with other code gets no wide view", { skip: !rom }, () => {
  const { known, identity } = gameFor(rom!);
  assert.equal(known.game.id, "wonder-boy-3-monster-lair");
  assert.equal(identity.support, "supported");
  const other = rom!.slice();
  other[0x12c23] ^= 1;
  assert.equal(known.game.wideView!({ rom: other } as never).scene, "other layout");
});

test("the console's picture stands in the middle, nearer an end of the run at that end", () => {
  assert.equal(before(160, 4672, 900), 80);
  assert.equal(before(160, 4672, 0), 0);
  assert.equal(before(160, 4672, 4352), 160);
});

test("the extra buttons shoot and jump as the console's do", () => {
  const give = (b: string): number => game.mapButtons!(null as never, buttonMask(b));
  for (const [held, given] of [
    ["X", "B"],
    ["Y+Right", "B+Right"],
    ["Z", "C"],
    ["X+B+A", "B+A"],
    ["Start", "Start"],
  ])
    assert.equal(give(held), buttonMask(given), held);
});

test("the weapon and its time: made-up memory of a run and a flight, one and two players", () => {
  const ram = new Uint8Array(0x10000);
  const put = (at: number, v: number): void => void ram.set([v >> 8, v & 255], at);
  assert.equal(status(ram), null);
  put(0x9090, 2);
  put(0x92a2, 0x8103);
  put(0x92b8, 0x1110);
  assert.deepEqual(status(ram), { round: 2, players: [{ weapon: 0, seconds: 0, share: 0 }] });
  ram[0x91e0] = 3;
  put(0xcd2c, 301);
  assert.deepEqual(status(ram)!.players, [{ weapon: 3, seconds: 6, share: 51 }]);
  put(0x92a2, 4);
  put(0x92b8, 0xfff2);
  ram[0xc889] = 1;
  ram[0xc886] = 0xff;
  ram[0x9270] = 5;
  put(0xcd2e, 1200);
  assert.deepEqual(status(ram)!.players, [null, { weapon: 5, seconds: 20, share: 100 }]);
});

test("the first round: the console's own part untouched, the sides show what comes into the picture, and the weapon's time runs down", {
  skip: !rom,
}, () => {
  const p = pair(rom!);
  const { vram, reg } = p.wide.vdp;
  const page = pagePanels.open!({ rom: rom! } as never);
  const shown = new Map<string, number>();
  let width = 0;
  let met = 0;
  let wrong = 0;
  let beside = 0;
  for (let f = 0; f < 2300; f++) {
    p.step(play(f));
    const off = (reg[1] & 0x40) === 0;
    if (f > 2 && p.renderer.outWidth !== width) {
      assert.ok(width === 0 || off, "it grows in the dark, frame " + f);
      width = p.renderer.outWidth;
    }
    if (!p.renderer.mapDrawn || off) continue;
    beside += p.rules.extraCount;
    assert.equal(p.rules.differed, 0, "cells differ, frame " + f);
    // The ground beside the picture, by its place in the round, against the chip's when it comes in.
    const first = p.rules.originX[0] >> 3;
    for (let y = 0; y < 32; y++) {
      for (const side of [-8, 48]) shown.set(first + side + "," + y, p.rules.tile(0, first + side, y));
      for (const inside of [2, 37]) {
        const was = shown.get(first + inside + "," + y);
        if (was === undefined) continue;
        met++;
        if (was !== word(vram, 0xc000 + y * 128 + ((first + inside) & 63) * 2)) wrong++;
      }
    }
  }
  assert.equal(width, 480);
  assert.ok(met > 5000, met + " cells came into the picture");
  assert.equal(wrong, 0);
  assert.ok(beside > 500, beside + " pieces stood beside the picture");
  assert.equal(pagePanels.follow!(page.observe(p.wide.ram)), "weapon");
});
