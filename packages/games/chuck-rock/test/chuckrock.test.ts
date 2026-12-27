import assert from "node:assert/strict";
import { test } from "node:test";
import { gameFor } from "../../index.ts";
import { s16, word } from "../map.ts";
import { FROM_CLIFF, OVER, pair, play, ROCK, rom } from "./play.ts";

const THINGS = 0x1620;
const LIST = 0x2094;

test("the cartridge is known, and another one with its serial gets no wide view", { skip: !rom }, () => {
  const { known, identity } = gameFor(rom!);
  assert.equal(known.game.id, "chuck-rock");
  assert.equal(identity.support, "supported");
  const other = rom!.slice();
  other[0x1fa7a] ^= 1;
  assert.notEqual(known.game.identify(other).support, "supported");
  assert.equal(known.game.wideView!({ rom: other } as never).scene, "other layout");
});

test("the first stage: the console's own part untouched, one size, and what waits stands where the game starts it", { skip: !rom }, () => {
  const p = pair(rom!);
  const { ram } = p.wide;
  const lit = (): boolean => p.plain.renderer!.pixels.some((c) => (c & 0xffffff) !== 0);
  let [size, dark, drawn, started, moved] = ["", true, 0, 0, 0];
  let waiting = new Set<number>();
  let rockLeft = 999;
  const step = (buttons: string): void => {
    p.step(buttons);
    const now = p.renderer.outWidth + "x" + p.renderer.outHeight;
    if (p.wide.frame > 3 && now !== size) assert.ok(size === "" || (dark && !lit()), "it grows in the dark, frame " + p.wide.frame);
    if (p.wide.frame > 3) size = now;
    dark = !lit();
    if (p.rules.scene !== "stage") return;
    assert.ok(p.renderer.mapDrawn, "the sides are drawn, frame " + p.wide.frame);
    drawn++;
    // Something the stage's list held in the last picture and that has now been started.
    for (let at = THINGS, i = 0; i < 24; i++, at += 90) {
      const from = word(ram, at + 0x34);
      if (word(ram, at) === 0 || !waiting.has(from) || ram[from + 6] === 0) continue;
      started++;
      const x = s16(word(ram, at + 4)) + 16 + (word(ram, 0x600) & 0xfff0) - word(ram, from);
      const y = s16(word(ram, at + 8)) + (word(ram, 0x5fe) & 0xfff0) - word(ram, from + 2);
      if (Math.abs(x) > 4 || Math.abs(y) > 8) moved++;
    }
    waiting = new Set();
    for (let at = LIST; word(ram, at) !== 0xffff && at < LIST + 0x400; at += 8) if (ram[at + 6] === 0) waiting.add(at);
    if (word(ram, 0x652) === 2) rockLeft = Math.min(rockLeft, s16(word(ram, 0x1f5e)) - 96);
  };
  for (let f = 0; f < FROM_CLIFF; f++) step(play(f));
  assert.equal(size, "480x270");
  const saved = p.plain.snapshot();
  for (const [buttons, frames] of ROCK) for (let i = 0; i < frames; i++) step(buttons);
  assert.ok(rockLeft < 200, "a rock was carried");
  p.load(saved);
  waiting.clear();
  for (const [buttons, frames] of OVER) for (let i = 0; i < frames; i++) step(buttons);
  // On to the water, a life lost there and the stage begun again.
  for (let f = 0; f < 700; f++) step("Right" + (f % 90 < 40 ? "+C" : ""));
  assert.ok(drawn > 1800, drawn + " pictures");
  assert.ok(started > 15, started + " creatures started");
  assert.equal(moved, 0, moved + " of " + started + " started elsewhere");
});
