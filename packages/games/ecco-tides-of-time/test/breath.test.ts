// Ecco: The Tides of Time: the last-breath ring. The game fills Ecco's air where he dies, on the
// frame after his health reaches nothing; that is not a breath, and the ring must not go there.
// Without a game file, on made-up memory; the same on the running game is test/breath-route.test.ts.

import { test } from "node:test";
import assert from "node:assert/strict";
import type { HookEvent } from "../../../companion-kit/src/memory/source.ts";
import { fed, madeRam, madeRom, open, put16, testStore } from "./made.ts";

const AIR = 0xaa18;
const HEALTH = 0xaa16;
const places = (events: HookEvent[]) => events.filter((e) => e.kind === "ecco2_air" && e.fields.at).map((e) => e.fields.at);

test("the game's refill where Ecco dies is not a breath: the ring stays at his last breath", async () => {
  const ram = madeRam();
  const f = fed(madeRom(), ram, "tides-a");
  const page = await open(testStore());
  let n = 0;
  const run = (frames: number) => {
    const out: HookEvent[] = [];
    for (let i = 0; i < frames; i++) {
      const now = f.frame();
      page.take(++n, ram, now);
      out.push(...now);
    }
    return out;
  };
  const at = (x: number, y: number) => {
    put16(ram, 0xaa1a, x);
    put16(ram, 0xaa1e, y);
  };
  run(10);
  // A breath at the surface, at 300,40.
  put16(ram, AIR, 500);
  run(2);
  put16(ram, AIR, 0x380);
  run(1);
  assert.deepEqual(places(run(3)), ["300,40"]);
  assert.deepEqual(page.views().guide.lastAir, { x: 300, y: 40 });

  // Down to 400,200, where his health runs out; on the next frame the game gives him all his air and health there.
  at(400, 200);
  put16(ram, AIR, 120);
  run(3);
  put16(ram, HEALTH, 0);
  run(1);
  put16(ram, HEALTH, 56);
  put16(ram, AIR, 0x380);
  assert.deepEqual(places(run(6)), [], "no breath is said at the place of the death");
  assert.deepEqual(page.views().guide.lastAir, { x: 300, y: 40 }, "the ring is where he last breathed");

  // The same when the health comes back a frame after the air.
  put16(ram, AIR, 100);
  run(3);
  put16(ram, HEALTH, 0);
  run(1);
  put16(ram, AIR, 0x380);
  run(1);
  put16(ram, HEALTH, 56);
  assert.deepEqual(places(run(6)), []);

  // The level begins again and he breathes at 320,48: that is a breath.
  at(320, 48);
  put16(ram, AIR, 0x370);
  run(2);
  put16(ram, AIR, 0x380);
  run(1);
  assert.deepEqual(places(run(3)), ["320,48"]);
  assert.deepEqual(page.views().guide.lastAir, { x: 320, y: 48 });
});

test("a death with his health below nothing is a death too, and air read below nothing is no breath", async () => {
  const ram = madeRam();
  const f = fed(madeRom(), ram, "tides-a");
  const run = (frames: number) => Array.from({ length: frames }, () => f.frame()).flat();
  run(4);
  // As the game does it in Asterite's Cave: his health passes nothing in one step (3 to -3), stays there for
  // some frames, and then the game fills his air, on the same frame as his health or on another.
  for (const [healthLate, airLate] of [
    [0, 0],
    [1, 0],
    [0, 1],
  ]) {
    put16(ram, AIR, 0);
    put16(ram, HEALTH, 3);
    run(3);
    put16(ram, HEALTH, -3);
    run(2);
    const out: HookEvent[] = [];
    for (let i = 0; i < 6; i++) {
      if (i === healthLate) put16(ram, HEALTH, 56);
      if (i === airLate) put16(ram, AIR, 0x380);
      out.push(...f.frame());
    }
    assert.deepEqual(places(out), [], `health ${healthLate} and air ${airLate} frames later`);
  }
  // Air that passes below nothing has not risen.
  put16(ram, AIR, 1);
  run(2);
  put16(ram, AIR, -1);
  assert.deepEqual(places(run(4)), []);
  // A position loaded while his health is below nothing: the refill that follows is still the death's.
  put16(ram, AIR, 0);
  put16(ram, HEALTH, -3);
  f.watch.reset?.();
  run(2);
  put16(ram, AIR, 0x380);
  run(1);
  put16(ram, HEALTH, 56);
  assert.deepEqual(places(run(4)), []);
  // And in the next life a breath is a breath.
  put16(ram, AIR, 0x300);
  run(2);
  put16(ram, AIR, 0x380);
  assert.equal(places(run(4)).length, 1);
});
