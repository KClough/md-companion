// Lemmings 2 by touch, by controller and on the second screen, on the first beach level: scripted
// taps and presses, no person.
import assert from "node:assert/strict";
import { test } from "node:test";
import { type Genesis, type MachineState, buttonMask } from "../../../machine/src/genesis.ts";
import { PAD_DEFAULTS } from "../../../player/controls.ts";
import { base64ToBytes } from "../../shared/artmap.ts";
import type { Box } from "../../shared/sheet.ts";
import { closeGlyph, closeWidth, glyph } from "../../shared/smallletters.ts";
import { aiming, canTake, fan, fast, hand, inLevel, kindOf, lemming, lemmings, paused, status, view } from "../level.ts";
import { game } from "../module.ts";
import { Lemmings2Logic } from "../panels.ts";
import type { Ground } from "../panels.ts";
import { groundPixels, hit, layout, lineOf } from "../picture.ts";
import { SKILL_KINDS } from "../skills.ts";
import { Lemmings2Touch } from "../touch.ts";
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
const picture = { left: 0, top: 0 } as Parameters<Lemmings2Touch["gesture"]>[2];

test("the shoulders step the skills, and no button has two uses", () => {
  const pad = { ...PAD_DEFAULTS, ...game.defaultButtons!.pad };
  const used = Object.values(pad)
    .flat()
    .filter((code) => code !== "");
  assert.equal(new Set(used).size, used.length);
  assert.deepEqual([pad.X, pad.Y, pad.fast], [["4"], ["5"], ["3"]]);
});

test("all 51 skills have a name and a line that can be written on the panel", () => {
  assert.equal(SKILL_KINDS.length, 52);
  for (const one of SKILL_KINDS.slice(1)) {
    for (const char of `${one!.name}${one!.does}`.replaceAll(" ", "")) assert.ok(glyph(char), char);
    assert.ok(closeWidth(one!.does) * 5 <= 1264, one!.does);
  }
  for (const char of "OutComingSavedTimePauseGoonFastFanInExit0123456789:.'") assert.ok(glyph(char) && closeGlyph(char).width > 0, char);
});

test("every box is on the panel, none over another, and the Duo's letters are Size 4 or more", () => {
  const apart = (a: Box, b: Box) => a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
  for (const places of [3, 8])
    for (const [w, h] of [
      [528, 224],
      [640, 320],
      [320, 160],
    ]) {
      const at = layout(1264, 841, 8.13, { x: 16, y: 16, w, h }, places);
      const boxes = [...at.figures, ...at.signs, at.map, at.line, ...at.skills];
      for (const [i, b] of boxes.entries()) {
        assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.w <= 1264 && b.y + b.h <= 841, `${w} box ${i}`);
        for (const other of boxes.slice(i + 1)) assert.ok(apart(b, other), `${w} box ${i}`);
      }
      assert.ok(at.word >= 4 && at.name >= 4);
      assert.deepEqual(hit(at, at.skills[2].x + 3, at.skills[2].y + 3), { skill: 2 });
      assert.deepEqual(hit(at, at.signs[2].x + 3, at.signs[2].y + 3), { do: "fan" });
      assert.deepEqual(hit(at, at.map.x, at.map.y), { look: { x: 16, y: 16 } });
    }
});

test("a tap on a skill and one on a lemming give it, in play and in a pause; a rope goes where it is told", { skip: !rom }, () => {
  const m = level(),
    touch = new Lemmings2Touch();
  const tap = (x: number, y: number) => {
    assert.ok(touch.tap(m, x, y, null));
    const frames = settle(m, touch);
    return { frames, notes: touch.takeNotes() };
  };
  const walker = () => {
    const v = view(m.ram);
    return lemmings(m.ram).find((l) => l.doing === 0 && l.x > v.x + 150 && l.x < v.x + 280 && l.y > v.y + 80 && l.y < v.y + 120)!;
  };
  // A finger lands beside the lemming.
  const give = (at: number) => {
    const one = lemming(m.ram, at)!;
    const v = view(m.ram);
    return tap(one.x - v.x + 6, one.y - v.y + 8 - 9);
  };
  tap(5 * 32 + 16, 190);
  assert.equal(status(m.ram).skill, 5);
  const runner = walker().at;
  const { frames } = give(runner);
  assert.ok(frames < 90, `${frames} frames`);
  assert.equal(lemming(m.ram, runner)!.doing, 2);
  assert.equal(status(m.ram).counts[5], 14);

  tap(272, 182);
  assert.ok(paused(m.ram));
  tap(0 * 32 + 16, 190);
  assert.ok(paused(m.ram), "a skill is chosen in a pause");
  give(lemmings(m.ram).find((l) => l.doing === 0 && l.x > 40 && l.x < 300 && l.y > 30 && l.y < 120)!.at);
  assert.equal(paused(m.ram), false, "giving goes on with the game, as with the pad");
  assert.equal(status(m.ram).counts[0], 14);

  tap(6 * 32 + 16, 190);
  for (let i = 0; i < 60 && !walker(); i++) hold(m, "", 10);
  const roper = walker();
  assert.deepEqual(give(roper.at).notes, ["Now tap where to shoot."]);
  assert.ok(aiming(m.ram));
  const logic = new Lemmings2Logic(m.rom);
  const before = logic.observe(m.ram).ground as Ground;
  assert.equal(lineOf(logic.observe(m.ram).level!), "Tap the game's picture where to shoot.");
  // The steel block above.
  tap(210, 40);
  hold(m, "", 90);
  assert.equal(aiming(m.ram), false);
  const after = logic.observe(m.ram).ground as Ground;
  assert.notEqual(after.pictures, before.pictures, "the rope is in the ground now");
});

test("the ground, a drag both ways, the fan, fast forward and the bomb", { skip: !rom }, () => {
  const m = level(),
    touch = new Lemmings2Touch();
  const tap = (x: number, y: number) => {
    assert.ok(touch.tap(m, x, y, null));
    settle(m, touch);
    return touch.takeNotes();
  };
  const counts = status(m.ram).counts;
  tap(130, 150);
  assert.ok(Math.abs(hand(m.ram).x - 122) <= 2 && Math.abs(hand(m.ram).y - 134) <= 2);
  assert.deepEqual(status(m.ram).counts, counts, "no skill was given");
  const from = { x: 200, y: 140 },
    was = view(m.ram);
  for (const x of [180, 160]) {
    touch.drag(m, from, { x, y: x - 40 }, picture);
    settle(m, touch, 6);
  }
  touch.gesture(m, [from, { x: 120, y: 100 }], picture, false);
  settle(m, touch);
  const now = view(m.ram);
  assert.ok(Math.abs(now.x - was.x - 80) <= 4 && Math.abs(now.y - was.y - 40) <= 4, `${now.x} ${now.y}`);
  // Drags in quick succession never become the game's two B, its fast forward.
  for (let i = 0; i < 4; i++) {
    touch.drag(m, { x: 100, y: 80 }, { x: i % 2 ? 90 : 110, y: 80 }, picture);
    settle(m, touch);
  }
  assert.equal(fast(m.ram), false);
  tap(300, 200);
  assert.ok(fast(m.ram));
  tap(300, 200);
  tap(272, 200);
  assert.ok(fan(m.ram) && !fast(m.ram));
  touch.drag(m, { x: 100, y: 100 }, { x: 150, y: 90 }, picture);
  settle(m, touch, 25);
  assert.ok(Math.abs(hand(m.ram).x - 142) <= 2, "the fan is where the finger is");
  assert.ok(m.ram[0x37] & 0x10, "and blows");
  touch.gesture(
    m,
    [
      { x: 100, y: 100 },
      { x: 150, y: 90 },
    ],
    picture,
    false,
  );
  hold(m, "", 3);
  tap(16, 190);
  assert.equal(fan(m.ram), false, "a skill puts the fan away");
  assert.deepEqual(tap(310, 180), ["Tap the bomb again to blow up every lemming."]);
  assert.equal(m.ram[0x287a], 0);
  tap(310, 180);
  assert.notEqual(m.ram[0x287a], 0);
});

test("the sticks move the hand and the view, and R1 is the next skill", { skip: !rom }, () => {
  const m = level();
  const run = (mask: number, frames: number, sticks = { x: 0, y: 0, rightX: 0, rightY: 0 }) => {
    for (let i = 0; i < frames; i++) {
      m.setButtons(0, game.mapButtons!(m, mask, sticks));
      m.runFrame();
    }
  };
  run(buttonMask("Y"), 20);
  assert.equal(status(m.ram).skill, 1, "held, it is still one step");
  run(0, 6);
  const moved = (x: number, y: number) => {
    const at = hand(m.ram);
    run(0, 24, { x, y, rightX: 0, rightY: 0 });
    run(0, 4);
    return { x: hand(m.ram).x - at.x, y: hand(m.ram).y - at.y };
  };
  const slow = moved(-0.4, 0).x,
    full = moved(-1, 0).x;
  assert.ok(slow < -3 && full < 3 * slow, `${slow} ${full}`);
  const slant = moved(1, 0.5);
  assert.ok(slant.x > 20 && slant.y > 8 && Math.abs(slant.y / slant.x - 0.5) < 0.15, `${slant.x} ${slant.y}`);
  const seen = view(m.ram);
  run(0, 45, { x: 0, y: 0, rightX: 1, rightY: 1 });
  assert.ok(view(m.ram).x > seen.x + 30 && view(m.ram).y > seen.y + 30);
  for (let i = 0; i < 4; i++) {
    run(0, 3);
    run(0, 4, { x: 0, y: 0, rightX: -1, rightY: 0 });
  }
  assert.equal(fast(m.ram), false, "quick pushes of the stick are not two B");
  assert.ok(inLevel(m.ram));
});

test("the panel's level is the game's own picture, and a tap there works the hand", { skip: !rom }, () => {
  const m = level(),
    logic = new Lemmings2Logic(m.rom);
  const run = (frames: number) => {
    for (let i = 0; i < frames; i++) {
      m.setButtons(0, logic.pad(m.ram, { buttons: 0, any: false }));
      m.runFrame();
    }
  };
  run(1);
  const { level: v, ground } = logic.observe(m.ram);
  const g = ground as Ground;
  assert.deepEqual(logic.observe(m.ram).ground, { key: g.key }, "the same ground goes once");
  assert.deepEqual(v!.outs, [{ x: 204, y: 232 }]);
  assert.equal(v!.ins.length, 4);
  assert.equal(v!.lemmings.length, lemmings(m.ram).length * 2);
  const part = { x: g!.x, y: g!.y, w: g!.columns * 16, h: g!.rows * 8 };
  const plain = groundPixels(base64ToBytes(g!.blocks)!, base64ToBytes(g!.pictures)!, g!.colours, part, {
    x: 0,
    y: 0,
    w: part.w,
    h: part.h,
  });
  let same = 0;
  // All the console shows of it; only lemmings and the hand stand before it.
  for (let y = 0; y < 158; y++)
    for (let x = 0; x < 320; x++) {
      const seen = m.renderer!.pixels[(y + 8) * m.renderer!.outWidth + x];
      if ((seen & 0xe0e0e0) === (plain[(y + v!.view.y - part.y) * part.w + x + v!.view.x - part.x] & 0xe0e0e0)) same++;
    }
  assert.ok(same > 0.98 * 158 * 320, `${same} of ${158 * 320}`);

  logic.act({ skill: 7 });
  run(60);
  assert.equal(status(m.ram).skill, 7);
  logic.act({ look: { x: 900, y: 900 } });
  run(200);
  assert.deepEqual(view(m.ram), { x: 224, y: 80 });
  logic.act({ do: "pause" });
  run(20);
  assert.ok(paused(m.ram));
  logic.act({ do: "pause" });
  run(20);
  assert.equal(paused(m.ram), false);
  // A button of the player's own takes the hand back.
  logic.act({ look: { x: 0, y: 0 } });
  run(5);
  logic.pad(m.ram, { buttons: 1, any: true });
  const stopped = view(m.ram);
  run(20);
  assert.ok(Math.abs(view(m.ram).x - stopped.x) <= 4);
  assert.equal(logic.observe(new Uint8Array(65536)).level, null);
  assert.equal(new Lemmings2Logic(new Uint8Array(0x200000)).observe(m.ram).level, null, "another cartridge shows nothing");
  assert.equal(canTake(m.rom, 0, 11), false, "no kayak on land");
  assert.equal(kindOf(m.ram, 0), 1);
});
