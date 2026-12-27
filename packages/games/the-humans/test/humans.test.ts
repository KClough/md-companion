// The Humans by touch, by controller, on the second screen and in widescreen, on early levels:
// scripted taps and presses, people put in place by hand; no person played it.
import assert from "node:assert/strict";
import { test } from "node:test";
import { type Genesis, type MachineState, buttonMask } from "../../../machine/src/genesis.ts";
import { PAD_DEFAULTS } from "../../../player/controls.ts";
import type { WideRenderer } from "../../../wideview/render.ts";
import { u16 } from "../../shared/bytes.ts";
import type { Box } from "../../shared/sheet.ts";
import { closeWidth, glyph } from "../../shared/smallletters.ts";
import { groundFrom } from "../companion/pagepanels.ts";
import { DO, THING, bar, box, chosen, counts, human, humans, inLevel, inPlay, plates, throwing, tilt, view } from "../level.ts";
import { game } from "../module.ts";
import { JUMPS } from "../orders.ts";
import { HumansLogic } from "../panels.ts";
import type { GroundView, LevelView } from "../panels.ts";
import { NAMES, buttons, hit, layout, lineOf, shown } from "../picture.ts";
import { HumansTouch, barPlace } from "../touch.ts";
import { atLevel, cartridge, hold, lying, put, settle } from "./play.ts";

const rom = cartridge();
const made = new Map<number, { m: Genesis; at: MachineState }>();
function level(n: number): Genesis {
  let one = made.get(n);
  if (!one) {
    const m = atLevel(rom!, n);
    made.set(n, (one = { m, at: m.snapshot() }));
  }
  one.m.restore(one.at);
  return one.m;
}
const doing = (m: Genesis) => human(m.ram, chosen(m.ram))!.doing;
const run = (m: Genesis, logic: HumansLogic, frames: number) => {
  for (let i = 0; i < frames; i++) {
    m.setButtons(0, logic.pad(m.ram, { buttons: 0, any: false }));
    m.runFrame();
  }
};
const seen = (over: Partial<LevelView> = {}): LevelView => ({
  minutes: 5,
  seconds: 58,
  here: 4,
  needed: 4,
  waiting: 8,
  view: { x: 0, y: 0, w: 320, h: 184 },
  humans: [0, 40, 40, 1, 60, 40],
  chosen: 0,
  way: 1,
  goal: { words: "Goal: pick up the spear.", marks: [] },
  plates: { needs: 1, places: [] },
  figures: [],
  pictures: [],
  actions: [DO.throw, DO.jump, DO.wave, DO.drop].map((action) => ({ action, can: true, on: false, left: -1 })),
  aim: null,
  tilt: 0,
  note: "",
  ...over,
});

test("the shoulders step from human to human, and no button has two uses", () => {
  const pad = { ...PAD_DEFAULTS, ...game.defaultButtons!.pad };
  const used = Object.values(pad)
    .flat()
    .filter((code) => code !== "");
  assert.equal(new Set(used).size, used.length);
  assert.deepEqual([pad.X, pad.Y, pad.fast], [["4"], ["5"], ["3"]]);
});

test("every box is on the panel, none over another, its letters Size 4 or more, and a tap finds it", () => {
  const apart = (a: Box, b: Box) => a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
  const at = layout(1264, 841, 8.13);
  assert.equal(at.scale, 2);
  assert.ok(at.word >= 4);
  for (const v of [seen(), seen({ aim: "jump" }), seen({ aim: "throw" })]) {
    const all = buttons(v, at);
    const boxes = [at.map, ...at.figures, at.line, ...all];
    for (const [i, b] of boxes.entries()) {
      assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.w <= 1264 && b.y + b.h <= 841, `box ${i}`);
      for (const other of boxes.slice(i + 1)) assert.ok(apart(b, other), `box ${i}`);
    }
    if (v.aim === "jump") {
      // On the ground before the feet: the shortest and the longest, a little beside each; and nothing in the sky.
      const { part, scale, map } = shown(v, at);
      const tap = (x: number, y: number) => hit(v, at, map.x + (x - part.x) * scale, map.y + (y - part.y) * scale);
      assert.deepEqual([tap(40 + 8 + 17, 68), tap(40 + 8 + 58, 68), tap(80, 30)], [{ go: 0 }, { go: JUMPS - 1 }, null]);
    }
    for (const b of all) assert.deepEqual(hit(v, at, b.x + b.w / 2, b.y + 9), b.does);
    assert.ok(closeWidth(lineOf(v)) * 4 <= 1264);
  }
  // The nearer of two who stand close.
  assert.deepEqual(hit(seen(), at, 2 * 65, 2 * 50), { human: 1 });
  assert.deepEqual(hit(seen(), at, 2 * 45, 2 * 50), { human: 0 });
  assert.equal(hit(seen(), at, 700, 500), null);
  for (const char of `${Object.values(NAMES).join("")}GoalNeedsStopLowMidHighInreserveof0123456789:'`.replaceAll(" ", ""))
    assert.ok(glyph(char), char);
});

test("a tap takes over a human, and one on the bar does the action", { skip: !rom }, () => {
  const m = level(5),
    touch = new HumansTouch();
  const tap = (x: number, y: number) => {
    assert.ok(touch.tap(m, x, y, null));
    const frames = settle(m, touch.orders!);
    return { frames, notes: touch.takeNotes() };
  };
  const v = view(m.ram);
  const three = human(m.ram, 3)!;
  // Beside the human, as a finger lands.
  assert.ok(tap(three.x - v.x + 14, three.y - v.y + 6).frames <= 20);
  assert.equal(chosen(m.ram), 3);
  assert.deepEqual(tap(145, 200).notes, ["Nothing to pick up here."]);
  const spear = lying(m, THING.spear);
  put(m, spear.x, spear.y - 8);
  hold(m, "", 2);
  tap(145, 200);
  assert.equal(human(m.ram, 3)!.holds, THING.spear);
  assert.deepEqual(bar(m.ram)!.actions, [DO.throw, DO.jump, DO.wave, DO.drop]);
  assert.deepEqual(
    [106, 143, 180, 217].map((x) => barPlace(4, x)),
    [0, 1, 2, 3],
  );
  tap(217, 200);
  assert.equal(human(m.ram, 3)!.holds, 0);
  // A pause: a tap on its second row, back in play by a tap on the first.
  hold(m, "Start", 3);
  hold(m, "", 150);
  const up = box(m.ram)!;
  assert.equal(up.rows, 3);
  tap(160, up.top + 8);
  hold(m, "", 60);
  assert.ok(inPlay(m.ram));
});

test("the panel's buttons: a jump as far as it was asked, a throw as high, and an end to both", { skip: !rom }, () => {
  const m = level(5),
    logic = new HumansLogic(m.rom);
  run(m, logic, 1);
  const spear = lying(m, THING.spear);
  put(m, spear.x, spear.y - 8);
  run(m, logic, 2);
  logic.act({ do: DO.pick });
  run(m, logic, 10);
  const ready = m.snapshot();
  const carried = [0, 7, JUMPS - 1].map((go) => {
    m.restore(ready);
    logic.act({ do: DO.jump });
    run(m, logic, 12);
    assert.equal(logic.observe(m.ram).level!.aim, "jump");
    const from = human(m.ram, chosen(m.ram))!.x;
    logic.act({ go });
    run(m, logic, 130);
    return human(m.ram, chosen(m.ram))!.x - from;
  });
  assert.deepEqual(carried, [18, 32, 56]);
  logic.act({ do: DO.throw });
  run(m, logic, 12);
  assert.ok(throwing(doing(m)));
  logic.act({ aim: 2 });
  run(m, logic, 70);
  assert.equal(tilt(m.ram), 2);
  logic.act({ stop: true });
  run(m, logic, 6);
  assert.ok(!throwing(doing(m)));
  logic.act({ do: DO.throw });
  run(m, logic, 12);
  logic.act({ go: 1 });
  run(m, logic, 60);
  assert.equal(human(m.ram, chosen(m.ram))!.holds, 0);
  logic.act({ do: DO.ladder });
  run(m, logic, 10);
  assert.ok(logic.observe(m.ram).level!.actions[1].on);
  // A button of the player's own comes first.
  logic.act({ human: 0 });
  assert.equal(logic.pad(m.ram, { buttons: 1, any: true }), 0);
  assert.equal(logic.pad(m.ram, { buttons: 0, any: false }), 0);
});

test("the shoulders and the right stick step both ways, walking or not", { skip: !rom }, () => {
  const m = level(5);
  const press = (buttons: string) => {
    for (let i = 0; i < 30; i++) {
      m.setButtons(0, game.mapButtons!(m, i < 12 ? buttonMask(buttons.split("+")) : 0));
      m.runFrame();
    }
    return [chosen(m.ram), bar(m.ram)!.at];
  };
  assert.deepEqual(press("Y"), [1, 0]);
  assert.deepEqual(press("Y+Right"), [2, 0]);
  assert.deepEqual(press("X"), [1, 0]);
  assert.deepEqual(press("Mode"), [1, 1]);
  assert.deepEqual(press("Z"), [1, 0]);
});

test("the panel's level is the console's own ground, and its facts are the level's", { skip: !rom }, () => {
  const m = level(2),
    logic = new HumansLogic(m.rom);
  const v = logic.observe(m.ram);
  assert.deepEqual([v.level!.here, v.level!.needed, v.level!.waiting], [4, 4, 8]);
  assert.equal(v.level!.goal.marks.length, 1);
  const sent = v.ground as GroundView;
  assert.deepEqual(logic.observe(m.ram).ground, { key: sent.key }, "the same ground goes once");
  const ground = groundFrom(sent)!;
  // The squares of the level's map, which hide the far view: as the chip has them on its nearer screen map.
  const { vram, cram } = m.vdp;
  let same = 0,
    all = 0;
  for (let y = 0; y < 240; y++)
    for (let x = 0; x < 512; x++) {
      const word = u16(vram, 0xc000 + (y >> 3) * 128 + (x >> 3) * 2);
      const row = word & 0x1000 ? 7 - (y & 7) : y & 7,
        col = word & 0x800 ? 7 - (x & 7) : x & 7;
      const two = vram[(word & 0x7ff) * 32 + row * 4 + (col >> 1)];
      const ink = col & 1 ? two & 15 : two >> 4;
      if (!ink) continue;
      const c = cram[((word >> 9) & 48) | ink];
      const rgb = (((c >> 1) & 7) * 0x24 * 0x10000) | (((c >> 5) & 7) * 0x24 * 0x100) | (((c >> 9) & 7) * 0x24);
      all++;
      if (ground[y * 512 + x] === rgb) same++;
    }
  assert.ok(all > 30000 && same > all * 0.999, `${same} of ${all}`);
  assert.equal(logic.observe(new Uint8Array(65536)).level, null);
  assert.equal(new HumansLogic(new Uint8Array(0x100000)).observe(m.ram).level, null, "another cartridge shows nothing");
});

test("a plate that needs two opens its door for two", { skip: !rom }, () => {
  const m = level(10);
  const { needs, places } = plates(m.ram);
  assert.deepEqual([needs, places.length], [2, 1]);
  const open = () => m.ram[0x49f2] !== 0;
  put(m, places[0].x - 8, places[0].y - 16, 1);
  hold(m, "", 40);
  assert.equal(open(), false);
  put(m, places[0].x - 8, places[0].y - 16, 2);
  hold(m, "", 40);
  assert.equal(open(), true);
  assert.equal(counts(m.ram).here, 5);
  assert.equal(humans(m.ram).length, 5);
});

test("widescreen: the console's picture and memory stay as they are, and the sides are the level", { skip: !rom }, () => {
  const m = level(11);
  const from = m.snapshot();
  const play = (wide: boolean) => {
    m.restore(from);
    const rules = game.wideView!(m)!;
    rules.viewWidth = wide ? 480 : 320;
    const renderer = m.renderer as WideRenderer;
    const kept: Uint32Array[] = [];
    for (let i = 0; i < 600; i++) {
      m.setButtons(0, buttonMask(i % 200 === 0 ? "A" : i % 300 < 150 ? "Right" : "Left"));
      rules.beforeFrame();
      m.runFrame();
      if (i % 20) continue;
      const own = new Uint32Array(320 * 224);
      for (let y = 0; y < 224; y++) {
        const left = y < 184 ? renderer.left : (renderer.outWidth - 320) >> 1;
        own.set(renderer.pixels.subarray(y * renderer.outWidth + left, y * renderer.outWidth + left + 320), y * 320);
      }
      kept.push(own);
    }
    assert.equal(renderer.outWidth, wide ? 480 : 320);
    let lit = 0;
    if (wide) for (let y = 0; y < 184; y++) for (const x of [2, 477]) if (renderer.pixels[y * 480 + x] & 0xffffff) lit++;
    return { kept, ram: m.ram.slice(), lit };
  };
  const plain = play(false),
    wide = play(true);
  assert.deepEqual(wide.ram, plain.ram);
  assert.deepEqual(wide.kept, plain.kept);
  assert.ok(wide.lit > 300, `${wide.lit}`);
  assert.ok(inLevel(m.ram));
});
