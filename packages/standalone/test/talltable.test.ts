import assert from "node:assert/strict";
import { test } from "node:test";
import { cutTable, hingeMark, packPart, stepView, TallLink, type TallMessage, TallWindow, unpackPart, upperMm } from "../talltable.ts";

const TABLE = { width: 376, height: 800 };
const DUO = { upper: { width: 1920, height: 1080 }, lower: { width: 1280, height: 960, mm: 356 / 25.4 } };

test("the cut: every line once, equally tall in millimetres on both screens, the hidden ones between", () => {
  const upper = { ...DUO.upper, mm: upperMm(DUO.upper, DUO.lower) };
  for (const hidden of [0, 24]) {
    const cut = cutTable(upper, DUO.lower, TABLE, hidden);
    assert.equal(cut.lower.from, cut.upper.lines + hidden);
    assert.equal(cut.lower.from + cut.lower.lines, 800);
    assert.ok(Math.abs(cut.upper.scale / upper.mm! - cut.lower.scale / DUO.lower.mm) < 1e-9);
    assert.ok(cut.upper.scale * cut.upper.lines <= 1080.001 && cut.lower.scale * cut.lower.lines <= 960.001);
  }
  // Two equal screens of unknown size: cut in the middle, one size.
  const two = cutTable({ width: 640, height: 480, mm: null }, { width: 640, height: 480, mm: null }, TABLE, 0);
  assert.deepEqual(two.upper, { from: 0, lines: 400, scale: 1.2 });
  assert.equal(two.lower.scale, 1.2);
});

test("the mark shows only while some of the ball is behind the gap", () => {
  const { upper, lower } = cutTable({ ...DUO.upper, mm: null }, DUO.lower, TABLE, 20);
  const edge = upper.lines;
  assert.equal(hingeMark({ x: 90, y: edge - 9, radius: 8 }, upper, lower, 376), -1);
  assert.equal(hingeMark({ x: 90, y: edge - 7, radius: 8 }, upper, lower, 376), 90);
  assert.equal(hingeMark({ x: 90, y: edge + 28, radius: 8 }, upper, lower, 376), -1);
  const whole = cutTable({ ...DUO.upper, mm: null }, DUO.lower, TABLE, 0);
  assert.equal(hingeMark({ x: 90, y: whole.upper.lines, radius: 8 }, whole.upper, whole.lower, 376), -1);
});

test("a part packed and unpacked is the same picture", () => {
  const pixels = Uint32Array.from({ length: 40 * 10 }, (_, i) => (0xff000000 | ((i % 97) * 0x030507)) >>> 0);
  const px = new Uint8Array(20 * 5);
  const colours = packPart(pixels, 40, 7, 3, 20, 5, px);
  const out = new Uint32Array(100);
  unpackPart(px, colours, out);
  for (let y = 0; y < 5; y++) assert.deepEqual(out.slice(y * 20, y * 20 + 20), pixels.slice((3 + y) * 40 + 7, (3 + y) * 40 + 27));
});

test("nothing goes to a screen that is not there, and no more than two halves wait", () => {
  let now = 0;
  const sent: TallMessage[] = [];
  const link = new TallLink(
    "s",
    (m) => sent.push(m),
    () => now,
  );
  assert.equal(link.free(), false);
  link.receive({ kind: "here", session: "other", width: 1, height: 1, mm: 1 });
  assert.equal(link.free(), false);
  link.receive({ kind: "here", session: "s", width: 1280, height: 960, mm: 14 });
  const half = { kind: "half" } as never;
  link.send(half);
  assert.equal(link.free(), true);
  link.send(half);
  assert.equal(link.free(), false);
  link.receive({ kind: "drawn", session: "s", frame: 1, late: 9 });
  assert.equal(link.free(), true);
  now = 3000;
  link.look();
  assert.equal(link.screen, null);
  assert.equal(link.free(), false);
});

test("full width: one size on both screens, and the whole table where all of it fits", () => {
  const upper = { ...DUO.upper, mm: upperMm(DUO.upper, DUO.lower) };
  const cut = cutTable(upper, DUO.lower, TABLE, 12, 1, 1, true);
  assert.ok(Math.abs(cut.lower.scale * 376 - 1280) < 1e-6);
  assert.ok(Math.abs(cut.upper.scale / upper.mm! - cut.lower.scale / DUO.lower.mm) < 1e-9);
  assert.equal(cut.lower.from, cut.upper.lines + 12);
  assert.ok(cut.upper.lines * cut.upper.scale <= 1080.001 && cut.lower.lines * cut.lower.scale <= 960.001);
  const tall = { width: 376, height: 500, mm: null };
  assert.deepEqual(cutTable(tall, tall, TABLE, 0, 1, 1, true), cutTable(tall, tall, TABLE, 0));
});

test("the window holds a ball, stands at the foot before the gap, ignores a small bounce, and stops with the game", () => {
  const follow = new TallWindow();
  const [upper, most] = [280, 240];
  let frame = 0;
  let at = follow.step(frame, 100, upper, most);
  assert.equal(at, 0);
  for (let ball = 100; ball < 700; ball += 9) {
    at = follow.step(++frame, ball, upper, most);
    assert.ok(ball >= at && ball < at + 560);
    if (ball > most + upper - 32) assert.equal(at, most);
  }
  // Back above the middle, then a bounce of a few lines.
  for (let i = 0; i < 60; i++) at = follow.step(++frame, 200, upper, most);
  const still = at;
  for (let i = 0; i < 60; i++) assert.equal(follow.step(++frame, 200 + (i % 9), upper, most), still);
  for (let i = 0; i < 9; i++) assert.equal(follow.step(frame, 600, upper, most), still);
  // No ball: to the foot, a few lines a frame. A state from elsewhere: there at once.
  const next = follow.step(++frame, null, upper, most);
  assert.ok(next - still <= 24 && next < most);
  assert.equal(follow.step(frame + 1000, 0, upper, most), 0);
});

test("the views go round, the other way with Panel right", () => {
  assert.equal(stepView("whole", -1), "wide");
  assert.equal(stepView("wide", -1), "one");
  assert.equal(stepView("one", -1), "whole");
  assert.equal(stepView("whole", 1), "one");
});
