// Cannon Fodder by touch, by controller and on the second screen, in the first phase of mission 8:
// scripted taps and presses, no person.
import assert from "node:assert/strict";
import { test } from "node:test";
import { type Genesis, type MachineState, buttonMask } from "../../../machine/src/genesis.ts";
import { PAD_DEFAULTS } from "../../../player/controls.ts";
import { base64ToBytes } from "../../shared/artmap.ts";
import type { Box } from "../../shared/sheet.ts";
import { glyph } from "../../shared/smallletters.ts";
import { barPart, middle } from "../hand.ts";
import { game } from "../module.ts";
import { SquadPad } from "../pad.ts";
import { CannonFodderLogic } from "../panels.ts";
import { AIM_NAMES, BAR_W, FIELD_X, countOf, firing, inPlay, leader, onMap, status, things, vehicleWord, view, weapon } from "../phase.ts";
import { AIM_WORDS, SIGNS, aimLine, figuresOf, groundPixels, hit, layout } from "../picture.ts";
import type { Ground, PhaseView } from "../panels.ts";
import { CannonFodderTouch, armedFor, orderFor } from "../touch.ts";
import { cartridge, hold, phaseOf, settle } from "./play.ts";

const rom = cartridge();
let first: { m: Genesis; at: MachineState } | null = null;
function phase(): Genesis {
  if (!first) {
    const m = phaseOf(rom!, "LKGMA");
    first = { m, at: m.snapshot() };
  }
  first.m.restore(first.at);
  return first.m;
}
const picture = { left: 0, top: 0 } as Parameters<CannonFodderTouch["finger"]>[2];

test("the throw has a button of its own and no button has two uses", () => {
  const pad = { ...PAD_DEFAULTS, ...game.defaultButtons!.pad };
  const used = Object.values(pad)
    .flat()
    .filter((code) => code !== "");
  assert.equal(new Set(used).size, used.length);
  assert.deepEqual([pad.X, pad.fast, pad.rewind], [["5"], ["3"], ["4"]]);
});

test("the panel's words can be written, and every box is on it, none over another", () => {
  const words = [
    ...Object.values(AIM_WORDS),
    ...Object.values(SIGNS).map((s) => s[0]),
    aimLine({ armed: "rocket" } as PhaseView),
    aimLine({ armed: "grenade" } as PhaseView),
  ];
  for (const type of [0x40, 0x41, 0x54, 0x28]) words.push(vehicleWord(type));
  for (const char of `${words.join("")}MenEnemiesBuildingsHostagesGrenadesRockets0123456789`.replaceAll(" ", ""))
    assert.ok(glyph(char), char);
  const apart = (a: Box, b: Box) => a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
  const all = AIM_NAMES.slice(0, 3)
    .map((aim) => AIM_WORDS[aim])
    .join(" ");
  // The narrowest, the widest, a large and the smallest of the game's maps.
  for (const [columns, rows] of [
    [19, 60],
    [120, 15],
    [76, 78],
    [19, 15],
  ]) {
    const at = layout(1264, 841, 8.13, columns, rows, 4, all);
    const boxes = [...at.figures, ...at.throws, at.aims, at.map];
    for (const [i, b] of boxes.entries()) {
      assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.w <= 1264 && b.y + b.h <= 841, `${columns} box ${i}`);
      for (const other of boxes.slice(i + 1)) assert.ok(apart(b, other), `${columns} box ${i}`);
    }
    assert.ok(at.word >= 4, "letters of 28 pixels or more");
  }
});

test("a tap on the ground sends the squad there, a finger that stays down shoots until it is gone", { skip: !rom }, () => {
  const m = phase(),
    r = m.ram;
  const touch = new CannonFodderTouch();
  const from = leader(r)!;
  const to = { x: from.x + 40, y: from.y + 2 };
  const v = view(r);
  assert.ok(touch.tap(m, to.x - v.x + FIELD_X, to.y - v.y, picture));
  assert.ok(settle(m, touch) < 60, "about a second at most");
  hold(m, "", 80);
  const now = leader(r)!;
  assert.ok(Math.hypot(now.x + 6 - to.x, now.y - to.y) < 12, `at ${now.x} ${now.y}, sent to ${to.x} ${to.y}`);

  touch.finger(m, { x: 200, y: 60 }, picture);
  let shots = 0;
  for (let i = 0; i < 60; i++) {
    m.setButtons(0, touch.pad(m, { buttons: 0, any: false }));
    m.runFrame();
    shots += Number(firing(r));
  }
  assert.ok(shots > 40);
  touch.finger(m, null, picture);
  assert.equal(touch.pad(m, { buttons: 0, any: false }), 0);
  assert.equal(touch.hand.busy, false);
});

test("the grenade on the bar and then the ground throws one there; a second tap on it changes nothing", { skip: !rom }, () => {
  const m = phase(),
    r = m.ram;
  const touch = new CannonFodderTouch();
  assert.equal(barPart(r, 8, 24), "grenade");
  assert.equal(barPart(r, 42, 24), "rocket");
  const had = countOf(r, "grenade");
  touch.tap(m, 42, 24, picture);
  settle(m, touch);
  assert.deepEqual([armedFor(r), weapon(r)], ["rocket", "rocket"]);
  touch.tap(m, 42, 24, picture);
  assert.equal(armedFor(r), null);
  touch.tap(m, 8, 24, picture);
  settle(m, touch);
  const from = leader(r)!,
    v = view(r);
  touch.tap(m, from.x - v.x + FIELD_X + 3, from.y - v.y - 70, picture);
  assert.ok(settle(m, touch) < 60);
  assert.equal(countOf(r, "grenade"), had - 1);
  assert.equal(armedFor(r), null);
  hold(m, "", 30);
  // Nothing was thrown by the taps that only chose, and none of them sent the squad anywhere.
  assert.equal(countOf(r, "grenade") + countOf(r, "rocket"), had - 1 + 3);
  assert.deepEqual(leader(r), from);
});

test("a civilian is never shot at by a tap, a man of the enemy is", { skip: !rom }, () => {
  const r = phase().ram.slice();
  const enemy = things(r).find((t) => t.kind === "enemy")!;
  const at = middle(enemy);
  assert.equal(orderFor(r, at, null).kind, "shoot");
  // Made up: the same man as each kind of civilian and as the leader who is wanted alive.
  for (const type of [0x3d, 0x3e, 0x46, 0x48, 0x6a]) {
    r[0x41f4 + enemy.at * 0x76 + 0x19] = type;
    assert.equal(orderFor(r, at, null).kind, "go", `type ${type}`);
  }
});

test("the left stick walks the squad, the right one shoots, and the one button throws", { skip: !rom }, () => {
  const m = phase(),
    r = m.ram;
  const pad = new SquadPad();
  const run = (frames: number, sticks: Partial<Record<"x" | "y" | "rightX" | "rightY", number>>, mask = 0) => {
    let fired = 0;
    for (let i = 0; i < frames; i++) {
      m.setButtons(0, pad.buttons(m, mask, { x: 0, y: 0, rightX: 0, rightY: 0, ...sticks }));
      m.runFrame();
      fired += Number(firing(r));
    }
    return fired;
  };
  const from = leader(r)!;
  assert.equal(run(80, { x: 1 }), 0);
  const there = leader(r)!;
  assert.ok(there.x - from.x > 30 && Math.abs(there.y - from.y) < 12, `${from.x} ${from.y} to ${there.x} ${there.y}`);
  run(60, {});
  const still = leader(r)!;
  run(30, {});
  assert.deepEqual(leader(r), still, "let go, the squad stops");
  assert.ok(run(50, { rightX: -1 }) > 25);
  const had = countOf(r, "grenade") + countOf(r, "rocket");
  run(60, {}, buttonMask("X"));
  assert.equal(countOf(r, "grenade") + countOf(r, "rocket"), had - 1, "one press throws one, held or not");
  // The console's own buttons go through as they are.
  assert.equal(pad.buttons(m, buttonMask(["B", "Left"]), { x: 0, y: 0, rightX: 0, rightY: 0 }), buttonMask(["B", "Left"]));
});

test("the panel's ground is the game's own picture, and a tap there is a tap in the game", { skip: !rom }, () => {
  const m = phase(),
    r = m.ram;
  const logic = new CannonFodderLogic(rom!);
  const { phase: v, ground: sent } = logic.observe(r);
  const ground = sent as Ground;
  assert.ok(v && ground);
  assert.deepEqual(logic.observe(r).ground, { key: ground.key }, "the same ground goes once");
  assert.deepEqual([v.aims, v.men, v.buildings, v.grenades, v.rockets], [["enemy", "buildings"], 3, 5, 6, 3]);
  const whole = { x: 0, y: 0, w: ground.columns * 16, h: ground.rows * 16 };
  const px = groundPixels(
    base64ToBytes(ground.squares)!,
    base64ToBytes(ground.pictures)!,
    ground.colours,
    ground.columns,
    ground.rows,
    whole,
  );
  const shown = m.renderer!,
    screen = new Uint32Array(shown.pixels.buffer, shown.pixels.byteOffset, 320 * 224);
  let same = 0,
    all = 0;
  for (let y = 0; y < 224; y++)
    for (let x = BAR_W; x < 320; x++) {
      const at = onMap(r, x, y);
      if (at.y >= whole.h || at.x >= whole.w) continue;
      all++;
      same += Number(px[at.y * whole.w + at.x] === screen[y * 320 + x]);
    }
  // What differs is the men, the huts' roofs and the pointer.
  assert.ok(same / all > 0.93, `${((same / all) * 100).toFixed(1)}%`);

  const at = layout(1264, 841, 8.13, ground.columns, ground.rows, figuresOf(v).length, aimLine(v));
  const from = leader(r)!;
  const tap = hit(at, at.map.x + (from.x + 40) * at.scale, at.map.y + (from.y + 2) * at.scale);
  assert.ok(tap && "at" in tap);
  logic.pad(r, { buttons: 0, any: false });
  logic.act(tap);
  for (let i = 0; i < 120; i++) {
    m.setButtons(0, logic.pad(r, { buttons: 0, any: false }));
    m.runFrame();
  }
  assert.ok(leader(r)!.x - from.x > 25);
  assert.ok(inPlay(r) && status(r).grenades === 6);
});
