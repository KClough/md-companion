// When game frames run against the screen's refreshes, with made-up refresh times: the count of frames
// must be exact at every screen rate, with Even scrolling (speed.ts, FramePacer) on or off.

import assert from "node:assert/strict";
import { test } from "node:test";
import { FramePacer, PictureCounter, pictureLine } from "../speed.ts";

const NTSC = 16.688;
const PAL = 20.12;
const TEN_MINUTES = 600_000;

/** Refresh times at `hz`, each up to `wobbleMs` early or late (the same every run, and never adding up). */
function* refreshes(hz: number, wobbleMs: number, forMs: number): Generator<[now: number, elapsed: number]> {
  let seed = 12345;
  let last = 0;
  for (let i = 1; (i * 1000) / hz <= forMs; i++) {
    seed = (seed * 48271) % 2147483647;
    const now = (i * 1000) / hz + (seed / 1073741824 - 1) * wobbleMs;
    yield [now, now - last];
    last = now;
  }
}

/** Ten minutes at one screen rate: frames run, the exact number, and what the screen was given. */
function play(hz: number, frameMs: number, even: boolean) {
  const pacer = new FramePacer();
  const pictures = new PictureCounter(0);
  let ran = 0;
  let end = 0;
  let doubles = 0;
  for (const [now, elapsed] of refreshes(hz, 0.5, TEN_MINUTES)) {
    const due = pacer.due(elapsed, 1, frameMs, even);
    assert.ok(due >= 0, "never below 0");
    if (due > 1) doubles++;
    ran += due;
    end = now;
    pictures.tick(now, elapsed, due, due > 0);
  }
  return { ran, exact: end / frameMs, doubles, pictures: pictures.take(end) };
}

test("ten minutes give the exact number of frames at every screen rate, with Even scrolling on and off", () => {
  for (const frameMs of [NTSC, PAL])
    for (const hz of [60, 59.94, 90, 120, 144])
      for (const even of [false, true]) {
        const { ran, exact } = play(hz, frameMs, even);
        assert.ok(Math.abs(ran - exact) <= 1, `${hz} Hz, ${frameMs} ms, even ${even}: ${ran} frames for ${exact.toFixed(2)}`);
      }
});

test("Even scrolling: no picture is skipped on a 60 Hz screen, and one is held only as often as the rates differ", () => {
  for (const hz of [60, 59.94]) {
    const { doubles, pictures } = play(hz, NTSC, true);
    assert.equal(doubles, 0, `${hz} Hz`);
    assert.equal(pictures.skipped + pictures.skippedLong, 0);
    // The game runs 59.92 frames a second: what the screen has more than that is held, and nothing else.
    const more = pictures.ticks - TEN_MINUTES / NTSC;
    assert.ok(Math.abs(pictures.held - more) <= 2, `${hz} Hz: ${pictures.held} held for ${more.toFixed(1)}`);
  }
});

test("off, the frames due are the same as without the setting", () => {
  const off = new FramePacer();
  let owed = 0;
  for (const [, elapsed] of refreshes(60, 0.5, 60_000)) {
    owed += elapsed / NTSC;
    const due = Math.floor(owed);
    owed -= due;
    assert.equal(off.due(elapsed, 1, NTSC), due);
  }
});

test("after a frame run early, no speed, rate or switch gives less than 0, and the time is still owed", () => {
  const early = () => {
    const p = new FramePacer();
    assert.equal(p.due(0.86 * NTSC, 1, NTSC, true), 1);
    assert.ok(p.owed < 0);
    return p;
  };
  assert.equal(early().due(1, 0.5, NTSC, true), 0);
  assert.equal(early().due(1, 1, NTSC, false), 0);
  assert.equal(early().due(1, 1, PAL, true), 0);
  assert.equal(early().due(NTSC, 8, NTSC, true), 7, "8 frames less the part already run");
  // A long gap: at most four frames in one go, as without the setting, and the debt is dropped.
  const p = early();
  assert.equal(p.due(250, 1, NTSC, true), 4);
  assert.equal(p.owed, 0);
});

test("the frame-rate line divides by the real length, and calls held and skipped normal where they are", () => {
  const c = new PictureCounter(0);
  c.tick(16, 16, 1, true);
  c.tick(33, 17, 0, false);
  c.tick(50, 17, 2, true);
  c.tick(100, 50, 3, true);
  const p = c.take(100);
  assert.deepEqual(p, { lengthMs: 100, ticks: 4, game: 6, shown: 3, held: 1, skipped: 1, skippedLong: 2, longestGap: 50 });
  assert.equal(pictureLine(p, true, NTSC), "game 60.0 · shown 30.0 · held 1 · skipped 3 · longest gap 50 ms");
  assert.match(pictureLine(p, false, NTSC), /skipped 3 \(normal here\)/, "another speed");
  assert.match(pictureLine(p, true, PAL), /\(normal here\)/, "a 50 Hz game");
  assert.match(pictureLine({ ...p, ticks: 12 }, true, NTSC), /\(normal here\)/, "a 120 Hz screen");
  // A pause leaves no gap behind, and an empty count does not divide by zero.
  c.restart(5000);
  assert.match(pictureLine(c.take(5000), true, NTSC), /^game 0\.0 · shown 0\.0 · held 0 .* longest gap -$/);
  c.tick(5016, 16, 1, true);
  assert.equal(c.take(5016).longestGap, 0);
});
