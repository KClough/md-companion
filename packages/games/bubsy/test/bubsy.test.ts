import assert from "node:assert/strict";
import { test } from "node:test";
import { buttonMask, Genesis } from "../../../machine/src/genesis.ts";
import { u16 } from "../../shared/bytes.ts";
import { gameFor } from "../../index.ts";
import { decodeArtMap, recallArtPicture } from "../../shared/artmap.ts";
import { mapButtons } from "../buttons.ts";
import { observer, watch } from "../panels.ts";
import { before } from "../wideview.ts";
import { pair, play, rom, STARTS } from "./play.ts";

const PLAYER_X = 0;
const CAMERA_X = 0x6e;
const CAMERA_Y = 0x70;

test("the cartridge is known, and another one with its serial gets no wide view", { skip: !rom }, () => {
  const { known, identity } = gameFor(rom!);
  assert.equal(known.game.id, "bubsy");
  assert.equal(identity.support, "supported");
  const other = rom!.slice();
  other[0x4062] ^= 1;
  assert.notEqual(known.game.identify(other).support, "supported");
  assert.equal(known.game.wideView!({ rom: other } as never).scene, "other layout");
});

test("the picture leans away from a chapter's ends and is centred between them", () => {
  assert.deepEqual(
    [0, 60, 5000, 9344].map((at) => before(480, 256, 0, 9600, at)),
    [0, 60, 112, 224],
  );
  assert.equal(before(480, 256, 100, 356, 100), 112, "a room of one picture stands in the middle");
});

test("the stick looks only while he stands on the ground with nothing held, and the shoulder glides with the button the options give", {
  skip: !rom,
}, () => {
  const ram = new Uint8Array(0x10000);
  const m = { ram, rom: rom! };
  const push = (rightX: number, rightY: number, held = ""): number => mapButtons(m, buttonMask(held), { x: 0, y: 0, rightX, rightY });
  assert.equal(push(1, 0), 0, "in the air");
  ram[0x22] = 2;
  assert.equal(push(1, 0), buttonMask("C+Right"));
  assert.equal(push(-1, 0.4), buttonMask("C+Left"));
  assert.equal(push(0.2, -1), buttonMask("Up"));
  assert.equal(push(0, 1), buttonMask("Down"));
  assert.equal(push(0.3, 0.3), 0);
  assert.equal(push(1, 0, "Right"), buttonMask("Right"), "a run is not stopped");
  ram[0x5e] = ram[0x5f] = 0x40;
  assert.equal(push(0, 0, "X"), buttonMask("A"));
  ram[0x5e] = ram[0x5f] = 0x80;
  assert.equal(push(0, 0, "X"), buttonMask("B"));
});

test("the first chapter: the console's own part untouched, one size, everything in its place, and the map drawn", {
  skip: !rom,
}, () => {
  const p = pair(rom!);
  const { ram } = p.wide;
  const page = observer({ get: async () => null, set: async () => {}, keys: async () => [] });
  const seen = watch(p.wide, {
    push: (kind, fields, data) => page.take(0, null, [{ frame: 0, kind, fields, data: Uint8Array.from(data ?? []) }]),
  });
  const lit = (): boolean => p.plain.renderer!.pixels.some((c) => (c & 0xffffff) !== 0);
  let [size, dark, drawn, farthest, past] = ["", true, 0, 0, 0];
  for (let f = 0; f < 3500; f++) {
    p.step(play(f));
    seen.afterFrame();
    const now = p.renderer.outWidth + "x" + p.renderer.outHeight;
    if (f > 3 && size !== "" && now !== size) assert.ok(dark || !lit(), "the size changes in the dark, frame " + p.wide.frame);
    if (f > 3) size = now;
    dark = !lit();
    // A chapter is laid out in the dark.
    if (p.rules.scene !== "chapter" || dark) continue;
    assert.ok(p.renderer.mapDrawn, "the sides are drawn, frame " + p.wide.frame);
    drawn++;
    assert.equal(p.rules.differed, 0, "the plan is the console's ground, frame " + p.wide.frame);
    assert.equal(p.rules.astray, 0, "things at their places, frame " + p.wide.frame);
    past += p.rules.extraCount;
    farthest = Math.max(farthest, u16(ram, CAMERA_X));
  }
  assert.ok(drawn > 2000 && farthest > 800 && past > 1000, JSON.stringify({ drawn, farthest, past }));
  // He has fallen twice by now: the map is still there.
  page.take(1, ram, []);
  const { at, art } = page.views();
  const map = decodeArtMap(recallArtPicture(art)!)!;
  assert.deepEqual([at!.chapter, map.width, map.height], [0, 9600, 1792]);
  assert.ok(at!.x > at!.screenX && at!.x < at!.screenX + 256 && at!.yarn.length > 100);
});

test("the stick looks round from where he stands, and lets go again", { skip: !rom }, () => {
  const m = new Genesis(rom!, { sound: true, render: true });
  for (let f = 0; f < STARTS + 60; f++) {
    m.setButtons(0, f < STARTS ? buttonMask(play(f)) : buttonMask(f < STARTS + 40 ? "Right" : ""));
    m.runFrame();
  }
  const hold = (rightX: number, rightY: number, frames: number): number[] => {
    for (let f = 0; f < frames; f++) {
      m.setButtons(0, mapButtons(m, 0, { x: 0, y: 0, rightX, rightY }));
      m.runFrame();
    }
    return [PLAYER_X, CAMERA_X, CAMERA_Y].map((a) => u16(m.ram, a));
  };
  const still = hold(0, 0, 90);
  const right = hold(1, 0, 90);
  // He stands still, 40 pixels from the picture's left edge.
  assert.deepEqual(right, [still[0], still[0] - 40, still[2]]);
  assert.deepEqual(hold(0, 0, 90), still);
  assert.ok(hold(0, -1, 60)[2] < still[2], "up");
});
