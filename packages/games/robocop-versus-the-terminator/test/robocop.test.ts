// The right stick, the page and the sides in the first level of the running game, by scripted presses.
import assert from "node:assert/strict";
import { test } from "node:test";
import { buttonMask } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { wideRenderer } from "../../../wideview/render.ts";
import { u16 as word } from "../../shared/bytes.ts";
import { Sheet } from "../../shared/sheet.ts";
import { glyph } from "../../shared/smallletters.ts";
import { CAMERA_X, FACES_LEFT, GUNS, HAND, HEALTH, LAYOUT, ROW_BYTES, THING_SIZE, THINGS } from "../memory.ts";
import { draw, sizes } from "../picture.ts";
import { gun, KINDS, markPixels, status } from "../status.ts";
import { LevelView } from "../wideview.ts";
import { OPENING, power, press, rom } from "./play.ts";

const SHOT = 0x7d;
const ROBOCOP_X = 0x5a;
const ROBOCOP_Y = 0x64;

test("the right stick: every shot leaves the way it points, and he walks where he can", { skip: !rom }, () => {
  const m = power();
  for (const [frames, buttons] of OPENING) press(m, frames, buttons);
  press(m, 130);
  const start = m.snapshot() as MachineState;
  /** The ways the shots of some frames fly, how far he went, and which way he looks. */
  const tried = (buttons: string, x: number, y: number, frames = 60) => {
    m.restore(start);
    const place = () => word(m.ram, CAMERA_X) + word(m.ram, ROBOCOP_X);
    const from = place();
    const seen = new Map<number, [number, number]>();
    const ways = new Set<string>();
    for (let i = 0; i < frames; i++) {
      press(m, 1, buttons, x, y);
      for (let at = THINGS; at < THINGS + 33 * THING_SIZE; at += THING_SIZE) {
        if (m.ram[at] !== SHOT) seen.delete(at);
        else {
          const now: [number, number] = [word(m.ram, at + 2), word(m.ram, at + 4)];
          const was = seen.get(at);
          const [dx, dy] = was ? [now[0] - was[0], now[1] - was[1]] : [0, 0];
          if (Math.abs(dx) + Math.abs(dy) > 3 && Math.abs(dx) + Math.abs(dy) < 60)
            ways.add((dy < 0 ? "up" : dy > 0 ? "down" : "") + (dx < 0 ? "left" : dx > 0 ? "right" : ""));
          seen.set(at, now);
        }
      }
    }
    return { ways: [...ways].join(), went: place() - from, left: m.ram[FACES_LEFT] !== 0 };
  };
  assert.deepEqual(tried("", 1, 0), { ways: "right", went: 0, left: false });
  assert.deepEqual(tried("", -1, 0), { ways: "left", went: -2, left: true });
  assert.deepEqual(tried("", 0, -1), { ways: "up", went: 0, left: false });
  assert.deepEqual(tried("", -0.7, -0.7), { ways: "upleft", went: -8, left: true });
  assert.deepEqual(tried("Right", 0.7, -0.7), { ways: "upright", went: 120, left: false });
  assert.deepEqual(tried("Right", 0, 1), { ways: "downright", went: 120, left: false });
  assert.deepEqual(tried("Right", -1, 0), { ways: "left", went: -2, left: true }, "he cannot walk one way and fire the other");
  const jump = tried("Right+X", 0, -1, 30);
  assert.ok(jump.ways === "up" && jump.went > 40, "a jump goes on while he fires up");
  const back = tried("Right+X", -1, 0, 34);
  assert.ok(back.ways === "left" && back.went > 40, "and while he fires back");
});

test("the page: the two guns, what a found one costs, and words that fit", { skip: !rom }, () => {
  const title = power();
  press(title, 300);
  assert.equal(status(title.ram, rom!), null);
  const m = power();
  for (const [frames, buttons] of OPENING) press(m, frames, buttons);
  press(m, 130);
  assert.deepEqual([status(m.ram, rom!)!.health, status(m.ram, rom!)!.lives, status(m.ram, rom!)!.hand.name], [64, 5, "Pistol"]);
  assert.deepEqual(
    KINDS.map((_, id) => gun(rom!, id).damage),
    [3.8, 100, 18.5, 17.6, 14.1, 9.2, 36, 11.3],
  );
  // Put in by hand: two guns, and a third that waits on the ground some steps ahead. The game does the rest.
  const { ram } = m;
  ram[HAND] = 0;
  ram[GUNS] = 6;
  ram[GUNS + 1] = 2;
  const column = ((word(ram, CAMERA_X) + 16) >> 4) + 23;
  const row = ((word(ram, ROBOCOP_Y) - 240) >> 4) - 1;
  const block = word(ram, LAYOUT + row * word(ram, ROW_BYTES) + column * 2) >> 1;
  ram[0xd147 + block] = 0x15;
  let near = false;
  for (let i = 0; i < 300 && ram[GUNS] === 6; i++) {
    press(m, 1, "Right");
    ram[HEALTH] = 64;
    const now = status(ram, rom!)!;
    if (now.near) {
      near = true;
      assert.deepEqual([now.near.name, now.other.name], ["Rockets", "Pulse gun"]);
    }
  }
  assert.ok(near, "seen before it is taken");
  assert.deepEqual([status(ram, rom!)!.hand.name, status(ram, rom!)!.other.name], ["Rockets", "Red laser"]);

  const all = KINDS.map((_, id) => gun(rom!, id));
  const marks = KINDS.map((_, id) => markPixels(rom!, id));
  for (const list of [null, all]) {
    const button = draw(new Sheet(1264, 841), status(ram, rom!)!, list, marks, 8.13);
    assert.ok(button.x > 632 && button.y + button.h <= 841 && button.h >= 96);
  }
  assert.ok(sizes(8.13).word >= 4);
  for (const char of KINDS.map((k) => k.name + k.does)
    .join("")
    .replaceAll(" ", ""))
    assert.ok(glyph(char), char);
});

test("a scripted minute with widescreen: the game's memory is the plain game's, and the ground is its map", { skip: !rom }, () => {
  const plain = power();
  const wide = power(true);
  const view = new LevelView(wide);
  view.viewWidth = 480;
  const run: (readonly [number, string])[] = [
    ...OPENING,
    [1500, "Right+B"],
    [40, "Right+C+B"],
    [600, "Right+B"],
    [200, "Left+B"],
    [600, "Right+C+B"],
  ];
  const sizesSeen = new Set<number>();
  let extras = 0;
  let same = 0;
  for (const [frames, buttons] of run)
    for (let i = 0; i < frames; i++) {
      view.beforeFrame();
      for (const m of [plain, wide]) {
        m.setButtons(0, buttons ? buttonMask(buttons) : 0);
        m.runFrame();
      }
      assert.ok(Buffer.from(plain.ram).equals(Buffer.from(wide.ram)), `frame ${wide.frame}`);
      if (view.scene !== "level") continue;
      const renderer = wideRenderer(wide)!;
      sizesSeen.add(renderer.outWidth);
      assert.equal(view.differed, 0, `frame ${wide.frame}`);
      extras = Math.max(extras, view.extraCount);
      if (wide.frame % 50) continue;
      // Under the status strip the middle is the console's picture.
      const { outWidth: own, pixels } = plain.renderer!;
      for (let y = 24; y < 224; y++)
        assert.deepEqual(
          pixels.subarray(y * own, y * own + 320),
          renderer.pixels.subarray(y * 480 + renderer.left, y * 480 + renderer.left + 320),
          `frame ${wide.frame} line ${y}`,
        );
      same++;
    }
  assert.deepEqual([...sizesSeen], [480]);
  assert.ok(extras > 5 && same > 40, "things in the sides");
});
