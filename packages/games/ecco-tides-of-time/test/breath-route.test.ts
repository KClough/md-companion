// Ecco: The Tides of Time on the running game (skipped without a local game file): the last-breath
// ring after a death. The route is the Two Tides list to "level in play",
// then Down held until Ecco has drowned. The game fills his air where he dies; the
// ring must stay where he last breathed. Scripted button presses; nothing is loaded.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import type { HookEvent } from "../../../companion-kit/src/memory/source.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { game } from "../module.ts";
import { RUNS, STEPS } from "../bot/two-tides-glyphs.ts";
import { open, testStore } from "./made.ts";

const found = findGames().find((g) => g.known.game.id === "ecco-tides-of-time");
const word = (ram: Uint8Array, at: number) => (ram[at] << 8) | ram[at + 1];
const AIR = 0xaa18;
const HEALTH = 0xaa16;
const FULL_AIR = 0x380;
const signed = (ram: Uint8Array, at: number) => (word(ram, at) << 16) >> 16;
const [UP, DOWN, LEFT, RIGHT, C, A, START] = ["Up", "Down", "Left", "Right", "C", "A", "Start"].map((b) => buttonMask([b] as never));

test("Two Tides, a death under water: the game's refill is not a breath and the ring stays at the last one", {
  skip: found ? false : "no Ecco: The Tides of Time ROM found",
}, async (t) => {
  const rom = cartridgeImage(new Uint8Array(readFileSync(found!.path)));
  const m = new Genesis(rom);
  const events: HookEvent[] = [];
  const watch = game.watch!(m, {
    push: (kind, fields, data) => events.push({ frame: m.frame, kind, fields, data: Uint8Array.from(data ?? []) }),
  });
  const page = await open(testStore(), rom);
  let frame = 0;
  const breaths: [number, string][] = [];
  const step = (mask: number) => {
    m.setButtons(0, mask);
    m.runFrame();
    watch.afterFrame();
    frame++;
    const now = events.splice(0);
    for (const e of now) if (e.kind === "ecco2_air" && e.fields.at) breaths.push([frame, e.fields.at]);
    page.take(frame, m.ram, now);
  };
  const place = () => [word(m.ram, 0xaa1a), word(m.ram, 0xaa1e)] as const;

  // 1. The Two Tides list to "level in play".
  let n = 0;
  for (const [mask, frames] of RUNS) for (let i = 0; i < frames && n < STEPS.levelInPlay; i++, n++) step(mask);
  assert.equal(frame, STEPS.levelInPlay);
  // 2. Down, held until his air, having run out, rises again: the death.
  const down = buttonMask(["Down"] as never);
  let death = -1;
  let air = word(m.ram, AIR);
  let before = { air, health: word(m.ram, HEALTH), at: place(), ring: page.views().guide.lastAir };
  for (let i = 0; i < 6000 && death < 0; i++) {
    before = { air, health: word(m.ram, HEALTH), at: place(), ring: page.views().guide.lastAir };
    step(down);
    const now = word(m.ram, AIR);
    // At the surface, in the first frames of the dive, his air may still rise: that is a breath.
    if (now > air && place()[1] > 600) death = frame;
    air = now;
  }
  assert.ok(death > 0, "step 2: his air rose again");
  const diedAt = place();
  const ringAtDeath = page.views().guide.lastAir;
  t.diagnostic(
    `the dive began at frame ${STEPS.levelInPlay}; on frame ${death - 1} air ${before.air}, health ${before.health} at ${before.at}; on frame ${death} air ${air}, health ${word(m.ram, HEALTH)} at ${diedAt}; the ring a frame before ${JSON.stringify(before.ring)}, then ${JSON.stringify(ringAtDeath)}`,
  );
  assert.equal(before.air, 0, "he had no air left");
  assert.equal(air, FULL_AIR, "the game filled his air on the frame of the death");
  assert.ok(diedAt[1] > 900, "deep under the start");
  assert.ok(Math.abs(diedAt[0] - before.at[0]) <= 16 && Math.abs(diedAt[1] - before.at[1]) <= 16, "where he was");
  assert.deepEqual(ringAtDeath, before.ring);
  // 3. On to the level beginning again.
  const said = breaths.length;
  for (let i = 0; i < 30; i++) step(0);
  assert.deepEqual(breaths.slice(said), [], "no breath is said for the game's refill");
  assert.deepEqual(page.views().guide.lastAir, ringAtDeath, "the ring has not moved to where he died");
  for (let i = 0; i < 270; i++) step(0);
  const ring = page.views().guide.lastAir;
  const now = place();
  t.diagnostic(
    `300 frames later Ecco is at ${now}, the ring at ${JSON.stringify(ring)}; breaths said since the death: ${JSON.stringify(breaths.slice(said))}`,
  );
  // Never at the place of the death (deeper than any breath of this run).
  assert.ok(!ring || !(Math.abs(ring.x - diedAt[0]) <= 16 && Math.abs(ring.y - diedAt[1]) <= 16), "the ring is not where he died");
  for (const [, at] of breaths) {
    const [x, y] = at.split(",").map(Number);
    assert.ok(!(Math.abs(x - diedAt[0]) <= 16 && Math.abs(y - diedAt[1]) <= 16), `a breath was said at the place of the death: ${at}`);
  }
});

test("Asterite's Cave, two deaths with his health at nothing and below it: no breath is said where he dies", {
  skip: found ? false : "no Ecco: The Tides of Time ROM found",
}, async (t) => {
  const rom = cartridgeImage(new Uint8Array(readFileSync(found!.path)));
  const m = new Genesis(rom);
  const events: HookEvent[] = [];
  const watch = game.watch!(m, {
    push: (kind, fields, data) => events.push({ frame: m.frame, kind, fields, data: Uint8Array.from(data ?? []) }),
  });
  const page = await open(testStore(), rom);
  let frame = 0;
  const breaths: string[] = [];
  const step = (mask: number) => {
    m.setButtons(0, mask);
    m.runFrame();
    watch.afterFrame();
    frame++;
    const now = events.splice(0);
    for (const e of now) if (e.kind === "ecco2_air" && e.fields.at) breaths.push(e.fields.at);
    page.take(frame, m.ram, now);
  };
  const hold = (frames: number, mask = 0) => {
    for (let i = 0; i < frames; i++) step(mask);
  };
  const tap = (mask: number, gap: number) => {
    hold(3, mask);
    hold(gap);
  };
  // Power-on to the level by its public password (two-tides-death.md, "Asterite's Cave").
  for (const [frames, mask] of [
    [700, 0],
    [8, START],
    [200, 0],
    [8, START],
    [300, 0],
    [300, LEFT],
    [300, 0],
  ])
    hold(frames, mask);
  let [row, col] = [0, 0];
  for (const letter of "AOJRDZWA") {
    const k = letter.charCodeAt(0) - 65;
    for (; row < Math.floor(k / 13); row++) tap(DOWN, 14);
    for (; row > Math.floor(k / 13); row--) tap(UP, 14);
    for (; col < k % 13; col++) tap(RIGHT, 14);
    for (; col > k % 13; col--) tap(LEFT, 14);
    tap(C, 34);
  }
  tap(START, 20);
  hold(300);
  tap(A, 200);
  // Down, mostly, for two deaths.
  const deaths: { frame: number; health: number; at: readonly [number, number] }[] = [];
  for (let i = 0; i < 9000 && deaths.length < 2; i++) {
    const health = signed(m.ram, HEALTH);
    step(i % 300 < 3 ? C : i % 500 < 440 ? DOWN : i % 1000 < 500 ? RIGHT : LEFT);
    if (health <= 0 && signed(m.ram, HEALTH) > 0) deaths.push({ frame, health, at: [word(m.ram, 0xaa1a), word(m.ram, 0xaa1e)] });
  }
  t.diagnostic(`deaths: ${JSON.stringify(deaths)}; breaths said: ${JSON.stringify(breaths)}`);
  assert.equal(deaths.length, 2);
  assert.ok(deaths[1].health < 0, "his health was below nothing on the frame before the second refill");
  hold(300);
  for (const said of breaths) {
    const [x, y] = said.split(",").map(Number);
    for (const { at } of deaths)
      assert.ok(!(Math.abs(x - at[0]) <= 16 && Math.abs(y - at[1]) <= 16), `a breath was said at the place of a death: ${said}`);
  }
  const ring = page.views().guide.lastAir;
  assert.ok(
    !ring || !deaths.some(({ at }) => Math.abs(ring.x - at[0]) <= 16 && Math.abs(ring.y - at[1]) <= 16),
    "the ring is not where he died",
  );
});
