import assert from "node:assert/strict";
import { test } from "node:test";
import { before } from "../wideview.ts";
import { checkRound } from "./rounds.ts";
import { advance, inPlay, nextRound, pair, play, power, roundSelect, west } from "./play.ts";

test("the console's picture stands in the middle, nearer an end of the stage at that end", () => {
  assert.equal(before(480, 320, 6136, 1000), 80);
  assert.equal(before(480, 320, 6136, 0), 0);
  assert.equal(before(480, 320, 6136, 30), 30);
  assert.equal(before(480, 320, 6136, 5816), 160);
  // A room no wider than the console's picture stays in the middle.
  assert.equal(before(480, 320, 320, 0), 80);
  assert.equal(before(480, 320, 336, 16), 88);
  assert.equal(before(320, 320, 6136, 500), 0);
});

/** Colours on the console's part of the picture: 1 when it is black. */
function colours(r: { pixels: Uint32Array; outWidth: number; left: number; top: number }): number {
  const seen = new Set<number>();
  for (let y = 0; y < 224; y += 3) for (let x = 0; x < 320; x += 3) seen.add(r.pixels[(y + r.top) * r.outWidth + r.left + x]);
  return seen.size;
}

test("round 1-1 from its card through a pause and a load, the console's part untouched", { skip: !west }, () => {
  const p = pair(west!, 60, 480, 270);
  p.rules.panelsAtEdges = false;
  let width = 0;
  let black = 1;
  let saved = p.plain.snapshot();
  for (let f = 0; f < 2300; f++) {
    const pause = (f >= 1900 && f < 1906) || (f >= 1960 && f < 1966);
    p.step(pause ? "Start" : play(f));
    if (f > 2 && p.renderer.outWidth !== width && width) {
      assert.equal(p.renderer.outWidth, 480, "it grows once, at " + f);
      assert.equal(black, 1, "from a black screen");
      assert.equal(colours(p.renderer), 1, "to a black screen");
    }
    if (f > 2) width = p.renderer.outWidth;
    black = colours(p.renderer);
    if (f === 1700) saved = p.plain.snapshot();
  }
  assert.ok(inPlay(p.plain) && width === 480);
  p.both(saved);
  for (let f = 0; f < 60; f++) {
    p.step("Right");
    assert.equal(p.renderer.outWidth, 480, "wide from the first frame after a load");
  }
});

// 2-2: water. 5-1: the slide, with snow. 6-2: a room that shakes. All rounds: rounds.ts.
const ROUNDS = [4, 12, 16];

test("three rounds from the game's own round select, the sides against what the game draws next", { skip: !west }, () => {
  const m = power(west!);
  roundSelect(m);
  for (let round = 0; round <= ROUNDS.at(-1)!; round++) {
    if (round) nextRound(m);
    if (ROUNDS.includes(round)) checkRound(west!, m.snapshot(), round, 240);
  }
});

test("the status display goes to the corners, or stays where the console has it", { skip: !west }, () => {
  const p = pair(west!, 60, 480, 270);
  const go = (n: number) => {
    for (let i = 0; i < n; i++) {
      p.rules.beforeFrame();
      advance(p.wide, 1, play);
    }
  };
  go(1800);
  const yellow = (x0: number, y0: number, x1: number, y1: number) => {
    const r = p.renderer;
    let n = 0;
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const c = r.pixels[y * r.outWidth + x];
        if ((c & 255) > 200 && ((c >> 8) & 255) > 200 && ((c >> 16) & 255) < 90) n++;
      }
    }
    return n;
  };
  // Four stars, 16 pixels apart, from 232 on the console: 88 pixels from the right edge.
  assert.ok(yellow(480 - 96, 12, 480 - 24, 28) > 100, "the stars in the top right corner");
  p.rules.panelsAtEdges = false;
  go(1);
  assert.ok(yellow(p.renderer.left + 224, p.renderer.top + 12, p.renderer.left + 296, p.renderer.top + 28) > 100, "and in the middle");
});
