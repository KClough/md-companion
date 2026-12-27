import assert from "node:assert/strict";
import test from "node:test";
import type { Genesis } from "../../../machine/src/genesis.ts";
import { styleWatch as dizzyWatch } from "../../fantastic-dizzy/gamestyle.ts";
import { styleWatch as kidWatch } from "../../kid-chameleon/gamestyle.ts";
import { hiddenPace, steadyStyleWatch } from "../gamestyle.ts";

test("live and hidden consoles need separate pairs of readings and share the last look sent", () => {
  const machine = () => ({ frame: 0, vdp: {} }) as Genesis;
  const live = machine();
  let hidden = machine();
  let sent = 0;
  const look = { text: "#ffffff", back: "#000000", glyphs: "letters", frame: "box", palette: "" };
  const watch = steadyStyleWatch(live, { push: () => sent++ }, () => look, {
    fallback: (_, sample) => {
      sample(hidden);
    },
  });
  watch.afterFrame();
  assert.equal(sent, 0);
  hidden = machine();
  live.frame = 1;
  watch.afterFrame();
  assert.equal(sent, 0);
  live.frame = 2;
  watch.afterFrame();
  assert.equal(sent, 1);
  live.frame = 30;
  watch.afterFrame();
  assert.equal(sent, 1);
  watch.reset();
  live.frame = 60;
  watch.afterFrame();
  assert.equal(sent, 1);
  live.frame = 90;
  watch.afterFrame();
  assert.equal(sent, 2);
});

test("a hidden console looks at the first pace until the device keeps the look, then after every second frame", () => {
  const push = () => {};
  const five = (pace: () => number) => Array.from({ length: 5 }, pace);
  assert.deepEqual(five(hiddenPace({ push }, 4)), [4, 4, 4, 4, 4]);
  assert.deepEqual(five(hiddenPace({ push, lookKept: true }, 4)), [1, 0, 1, 0, 1]);
});

test("a look kept from the same cartridge by the same version starts no hidden console", () => {
  // A machine without a ROM: making a hidden console from it throws.
  const machine = { frame: 700, ram: new Uint8Array(0x10000) } as never;
  const push = () => assert.fail("nothing is sent");
  for (const watch of [dizzyWatch, kidWatch]) {
    const same = watch(machine, { push, lookKept: true, lookSame: true });
    for (let i = 0; i < 10; i++) same.afterFrame();
    const other = watch(machine, { push, lookKept: true });
    assert.throws(() => {
      for (let i = 0; i < 10; i++) other.afterFrame();
    });
  }
});
