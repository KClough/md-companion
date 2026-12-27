// The second screen's Level panel: what it reads on the first level, where its boxes go, and what a
// tap on it does to the running game. Scripted presses and taps, no person.
import assert from "node:assert/strict";
import { test } from "node:test";
import { base64ToBytes } from "../../shared/artmap.ts";
import { Sheet } from "../../shared/sheet.ts";
import type { Box } from "../../shared/sheet.ts";
import { glyph, lineWidth } from "../../shared/smallletters.ts";
import { handOf } from "../hand.ts";
import { hand, status, view } from "../level.ts";
import { JOBS } from "../level.ts";
import { LemmingsLogic } from "../panels.ts";
import type { Ground } from "../panels.ts";
import { drawFigures, drawMap, groundPixels, hit, layout } from "../picture.ts";
import { LemmingsTouch } from "../touch.ts";
import { cartridge, firstLevel, hold } from "./play.ts";

const rom = cartridge();
const apart = (a: Box, b: Box) => a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;

test("every box is on the panel, none over another, words fit, and the Duo's letters are Size 4 or more", () => {
  for (const [w, h, unit] of [
    [1264, 841, 8.13],
    [600, 420, 4],
    [420, 900, 6],
  ]) {
    const at = layout(w, h, unit);
    const boxes = [...at.figures, at.pause, at.map, ...at.jobs];
    for (const [i, b] of boxes.entries()) {
      assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.w <= w && b.y + b.h <= h, `${w}x${h} box ${i}`);
      for (const other of boxes.slice(i + 1)) assert.ok(apart(b, other), `${w}x${h} box ${i}`);
    }
    for (const b of at.jobs) assert.ok(lineWidth("Climber") * at.word < b.w && 16 * at.word < b.h);
    assert.deepEqual(hit(at, at.jobs[5].x + 3, at.jobs[5].y + 3), { job: 5 });
    assert.deepEqual(hit(at, at.pause.x + 3, at.pause.y + 3), { pause: true });
    assert.deepEqual(hit(at, at.map.x + at.map.w / 2, at.map.y + 3), { look: 256 });
  }
  assert.ok(layout(1264, 841, 8.13).word >= 4);
  for (const char of [...JOBS, "Out", "Saved", "Need", "Time", "Pause", "Goon", "In", "Exit", "0123456789%:"].join(""))
    assert.ok(glyph(char), char);
});

test("the panel shows the first level and works the game's hand from a tap", { skip: !rom }, () => {
  const m = firstLevel(rom!),
    logic = new LemmingsLogic(m.rom);
  const run = (frames: number) => {
    for (let i = 0; i < frames; i++) {
      m.setButtons(0, logic.pad(m.ram, { buttons: 0, any: false }));
      m.runFrame();
    }
  };
  run(1);
  const views = logic.observe(m.ram);
  const level = views.level!;
  assert.deepEqual(level.ins, [{ x: 216, y: 50 }]);
  assert.deepEqual(level.outs, [{ x: 362, y: 136 }]);
  assert.equal(level.lemmings.length, level.out * 3);
  // The ground is the game's own picture, where nothing stands before it.
  const at = layout(1264, 841, 8.13);
  const ground = views.ground as Ground;
  assert.deepEqual(logic.observe(m.ram).ground, { key: ground.key }, "the same ground goes once");
  const planes = base64ToBytes(ground.b64)!;
  const plain = groundPixels(planes, ground.colours, { x: 0, y: 0, w: 512, h: 160 });
  let same = 0,
    all = 0;
  // The strip of earth at the bottom of the level, clear of lemmings, doors and the hand.
  for (let y = 145; y < 160; y++)
    for (let x = 0; x < 240; x++) {
      all++;
      const seen = m.renderer!.pixels[(y + 8) * m.renderer!.outWidth + x + 8];
      if ((seen & 0xe0e0e0) === (plain[y * 512 + x + level.view] & 0xe0e0e0)) same++;
    }
  assert.ok(same > 0.98 * all, `${same} of ${all}`);
  const sheet = new Sheet(1264, 841);
  drawFigures(sheet, level, at);
  drawMap(sheet, level, at, groundPixels(planes, ground.colours, at.map));

  logic.act({ job: 7 });
  run(60);
  assert.equal(status(m.ram).job, 7);
  logic.act({ look: 0 });
  run(200);
  assert.ok(view(m.ram) <= 4);
  logic.act({ pause: true });
  run(20);
  assert.equal(logic.observe(m.ram).level!.paused, true);
  logic.act({ pause: true });
  run(20);
  assert.equal(status(m.ram).paused, false);
  // A tap on the picture right after one on the panel: the job is chosen first, then the hand goes.
  logic.act({ job: 0 });
  const touch = new LemmingsTouch();
  touch.tap(m, 60, 60, null);
  for (let i = 0; i < 80; i++) {
    const held = { buttons: 0, any: false };
    m.setButtons(0, touch.pad(m, held) | logic.pad(m.ram, held));
    m.runFrame();
  }
  assert.equal(status(m.ram).job, 0);
  assert.ok(Math.abs(hand(m.ram).x - 52) <= 2, "the panel's hand and the picture's are one");
  assert.equal(handOf(m.ram).busy, false);
  // A button of the player's own takes the hand back.
  logic.act({ look: 512 });
  run(5);
  logic.pad(m.ram, { buttons: 1, any: true });
  assert.equal(handOf(m.ram).busy, false);
  hold(m, "", 1);
  assert.equal(logic.observe(new Uint8Array(65536)).level, null);
  assert.equal(new LemmingsLogic(new Uint8Array(0x100000)).observe(m.ram).level, null, "another cartridge shows nothing");
});
