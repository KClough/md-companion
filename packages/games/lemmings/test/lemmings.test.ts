// Lemmings by touch and by controller on the first level: scripted taps and presses, no person.
import assert from "node:assert/strict";
import { test } from "node:test";
import { type Genesis, type MachineState, buttonMask } from "../../../machine/src/genesis.ts";
import { PAD_DEFAULTS } from "../../../player/controls.ts";
import { hand, inLevel, lemming, lemmings, paused, status, view } from "../level.ts";
import type { Lemming } from "../level.ts";
import { game } from "../module.ts";
import { StickHand } from "../pad.ts";
import { LemmingsTouch, REACH, canTake, meant } from "../touch.ts";
import { cartridge, firstLevel, hold, settle } from "./play.ts";

const rom = cartridge();
let first: { m: Genesis; at: MachineState } | null = null;
function level(): Genesis {
  if (!first) {
    const m = firstLevel(rom!);
    first = { m, at: m.snapshot() };
  }
  first.m.restore(first.at);
  return first.m;
}
const picture = { left: 0, top: 0 } as Parameters<LemmingsTouch["gesture"]>[2];
const walker: Lemming = { at: 0, x: 100, y: 80, doing: 0, climber: false, floater: false, blocker: false, fuse: false };

test("a finger means the nearest lemming in reach that can take the job", () => {
  const other = { ...walker, at: 1, x: 106 };
  assert.equal(meant([walker, other], 105, 75, 7)?.at, 1);
  assert.equal(meant([walker, { ...other, doing: 0x0d }], 105, 75, 7)?.at, 0, "a digger is not told to dig");
  assert.equal(meant([walker], 100 + REACH + 1, 75, 7), null);
  assert.equal(canTake({ ...walker, floater: true }, 1), false);
  assert.equal(canTake({ ...walker, doing: 3 }, 2), false);
});

test("the stick is as fast as it is pushed, never faster than the game, and slants", () => {
  // The game's own count of frames held, and its table of speeds.
  const run = (x: number, y: number) => {
    const ram = new Uint8Array(65536),
      stick = new StickHand();
    const table = [1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 2, 3, 3, 3, 4];
    let dx = 0,
      dy = 0;
    for (let i = 0; i < 120; i++) {
      const ways = stick.ways(ram, { x, y });
      ram[0xf493] = ways ? Math.min(15, ram[0xf493] + 1) : 0;
      if (ways & buttonMask("Right")) dx += table[ram[0xf493]];
      if (ways & buttonMask("Down")) dy += table[ram[0xf493]];
    }
    return [dx, dy];
  };
  assert.deepEqual(run(0.1, 0), [0, 0]);
  const [slow] = run(0.4, 0),
    [middle] = run(0.7, 0),
    [full, none] = run(1, 0);
  assert.ok(slow > 20 && slow < 70 && middle > 2 * slow && full > 1.5 * middle, `${slow} ${middle} ${full}`);
  // 1 to 4 pixels for the first 14 frames, 28 in all, then 4 a frame.
  assert.equal(full, 28 + 4 * 106, "the same as the D-pad held");
  assert.equal(none, 0);
  const [across, down] = run(1, 0.5);
  assert.ok(Math.abs(down / across - 0.5) < 0.05, `${across} ${down}`);
});

test("the shoulders step the jobs, and no button has two uses", () => {
  const pad = { ...PAD_DEFAULTS, ...game.defaultButtons!.pad };
  const used = Object.values(pad)
    .flat()
    .filter((code) => code !== "");
  assert.equal(new Set(used).size, used.length);
  assert.deepEqual([pad.X, pad.Z, pad.fast, pad.rewind], [["4"], ["5"], ["3"], ["10"]]);
});

test("one tap on the digger and one on a lemming win the first level", { skip: !rom }, () => {
  const m = level(),
    touch = new LemmingsTouch();
  assert.ok(touch.tap(m, 160, 196, null));
  settle(m, touch);
  assert.equal(status(m.ram).job, 7);
  // A finger lands beside a lemming.
  const some = lemmings(m.ram).find((l) => l.x > 280)!;
  const one = meant(lemmings(m.ram), some.x + 6, some.y - 9, 7)!;
  assert.ok(touch.tap(m, some.x - view(m.ram) + 8 + 6, some.y + 8 - 9, null));
  const frames = settle(m, touch);
  assert.ok(frames < 80, `${frames} frames`);
  assert.equal(lemming(m.ram, one.at)?.doing, 0x0d);
  assert.equal(status(m.ram).counts[7], 9);
  for (let i = 0; i < 1500 && status(m.ram).savedPercent < 10; i++) hold(m, "", 1);
  assert.ok(status(m.ram).savedPercent >= 10);
});

test("the ground, a drag, the small map, slower and faster, pause and the bomb", { skip: !rom }, () => {
  const m = level(),
    touch = new LemmingsTouch();
  const tap = (x: number, y: number) => {
    assert.ok(touch.tap(m, x, y, null));
    settle(m, touch);
    return touch.takeNotes();
  };
  tap(30, 140);
  assert.ok(Math.abs(hand(m.ram).x - 22) <= 2 && Math.abs(hand(m.ram).y - 132) <= 2);
  assert.equal(status(m.ram).counts[7], 10, "no job was given");
  const from = { x: 200, y: 80 },
    before = view(m.ram);
  for (const x of [180, 160, 140]) {
    touch.drag(m, from, { x, y: 80 }, picture);
    settle(m, touch, 6);
  }
  touch.gesture(
    m,
    [
      { x: 200, y: 80 },
      { x: 136, y: 80 },
    ],
    picture,
    false,
  );
  settle(m, touch);
  assert.ok(Math.abs(view(m.ram) - before - 64) <= 4, `${before} to ${view(m.ram)}`);
  tap(209, 196);
  assert.ok(view(m.ram) <= 4);
  tap(32, 196);
  assert.equal(status(m.ram).rate, 55);
  tap(175, 196);
  assert.ok(paused(m.ram));
  // A lemming asked for in a pause gets its job once the game goes on.
  tap(160, 196);
  touch.hand.ask({ kind: "view", x: 144 });
  settle(m, touch);
  const one = lemmings(m.ram).find((l) => l.x > 160 && l.x < 370)!;
  touch.tap(m, one.x - 144 + 8, one.y - 5 + 8, null);
  settle(m, touch, 100);
  assert.equal(status(m.ram).counts[7], 10);
  touch.tap(m, 175, 196, null);
  settle(m, touch);
  assert.ok(!paused(m.ram));
  assert.equal(lemming(m.ram, one.at)?.doing, 0x0d);
  assert.deepEqual(tap(190, 196), ["Tap the bomb again to blow up every lemming."]);
  assert.equal(m.ram[0xf4cd], 0);
  tap(190, 196);
  assert.notEqual(m.ram[0xf4cd], 0);
});

test("on the controller a shoulder steps one job at a press, and the sticks move the hand and the view", { skip: !rom }, () => {
  const m = level();
  const run = (mask: number, frames: number, sticks = { x: 0, y: 0, rightX: 0, rightY: 0 }) => {
    for (let i = 0; i < frames; i++) {
      m.setButtons(0, game.mapButtons!(m, mask, sticks));
      m.runFrame();
    }
  };
  const X = buttonMask("X"),
    Z = buttonMask("Z"),
    right = buttonMask("Right");
  run(Z, 20);
  assert.equal(status(m.ram).job, 1, "held, it is still one step");
  run(0, 6);
  for (let i = 0; i < 3; i++) {
    run(Z, 3);
    run(0, 3);
  }
  run(0, 30);
  assert.equal(status(m.ram).job, 4, "three quick presses");
  run(right, 10);
  run(right | X, 4);
  run(right, 30);
  assert.equal(status(m.ram).job, 3, "while the hand moves");
  run(0, 6);
  const at = hand(m.ram);
  run(0, 30, { x: -0.4, y: 0, rightX: 0, rightY: 0 });
  const slow = at.x - hand(m.ram).x;
  run(right, 0);
  run(0, 30, { x: -1, y: 0, rightX: 0, rightY: 0 });
  assert.ok(slow > 2 && at.x - slow - hand(m.ram).x > 3 * slow, `${slow}`);
  const seen = view(m.ram);
  run(0, 30, { x: 0, y: 0, rightX: 1, rightY: 0 });
  assert.ok(view(m.ram) >= seen + 32);
  assert.ok(inLevel(m.ram));
});
