// The cartridge on this computer with scripted presses, and made-up work RAM where a test says so. Nothing is written
// into the running game.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { buttonMask, Genesis } from "../../../machine/src/genesis.ts";
import type { HookEvent } from "../../../companion-kit/src/memory/source.ts";
import type { PanelStore } from "../../../companion-kit/src/pagepanels.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { ART_MAP_EVENT } from "../../shared/artmap.ts";
import { s16, u16 } from "../../shared/bytes.ts";
import { mapButtons } from "../buttons.ts";
import { lines } from "../companion/layout.ts";
import { mission } from "../mission.ts";
import { game } from "../module.ts";
import { observer } from "../panels.ts";
import { watch } from "../picture.ts";
import { ALIVE, BALL, COUNT, HITS, LEVEL, sameCode, TABLE_LINES, THING, THINGS } from "../table.ts";
import { columnsLeft, rowsAbove, wideView } from "../wideview.ts";

const found = findGames().find((g) => g.known.game.id === game.id);
const rom = (found?.copies ?? [])
  .map((copy) => cartridgeImage(new Uint8Array(readFileSync(copy.path))))
  .find((bytes): bytes is Uint8Array => bytes !== null && sameCode(bytes));
const nowhere = { set: async () => {}, get: async () => undefined } as unknown as PanelStore;

/** Past the titles into level 1, the ball shot, and both flippers whenever it is near a pair of them. */
function press(ram: Uint8Array, frame: number): string {
  if (frame < 760) return frame === 700 ? "Start" : "";
  const doing = u16(ram, 0x83fe);
  if (doing === 0x1c || doing === 0x20) return u16(ram, 0x841e) < 13 ? "A" : "";
  const y = s16(ram, u16(ram, BALL + 2) + 0x18);
  return frame % 16 < 8 && ((y > 672 && y < 735) || (y > 440 && y < 520)) ? "Left+C" : "";
}

test("the bigger picture stands round the console's, and stops at the ends of the table", () => {
  assert.equal(rowsAbove(46, 300), 23);
  assert.equal(rowsAbove(46, 0), 0);
  assert.equal(rowsAbove(46, 600), 46);
  assert.equal(columnsLeft(480, 0), 52);
  assert.equal(columnsLeft(480, 56), 108);
});

test("a minute from power-on: the game and its own part of the picture are untouched, the size stays, and the page follows", {
  skip: !rom,
}, () => {
  const plain = new Genesis(rom!, { sound: true, render: true });
  const wide = new Genesis(rom!, { sound: true, render: drawWide });
  const rules = wideView(wide);
  rules.viewWidth = 480;
  rules.viewHeight = 270;
  const renderer = wideRenderer(wide)!;
  let events: HookEvent[] = [];
  let pictures = 0;
  const table = watch(wide, {
    push(kind, fields, data) {
      if (kind === ART_MAP_EVENT) pictures++;
      events.push({ kind, fields, data } as unknown as HookEvent);
    },
  });
  const page = observer(rom!, nowhere);
  let lit = 0;
  let most = 0;
  let played = 0;
  for (let f = 0; f < 3600; f++) {
    rules.beforeFrame();
    // A bigger picture has no limit of sprites on a line; the plain one is given none either.
    plain.renderer!.spriteLimit = renderer.outWidth === 320 && renderer.outHeight === 224;
    const buttons = buttonMask(press(plain.ram, f));
    for (const m of [plain, wide]) {
      m.setButtons(0, buttons);
      m.runFrame();
    }
    table.afterFrame();
    if (f % 6 === 0) {
      page.take(f, wide.ram, events);
      events = [];
    }
    assert.equal(Buffer.compare(plain.ram, wide.ram), 0, `work RAM, frame ${f}`);
    assert.equal(Buffer.compare(plain.vdp.vram, wide.vdp.vram), 0, `video RAM, frame ${f}`);
    const p = plain.renderer!;
    for (let y = 0; y < TABLE_LINES; y++) {
      const a = p.pixels.subarray(y * p.outWidth, (y + 1) * p.outWidth);
      const at = (y + renderer.top) * renderer.outWidth + renderer.left;
      const x = a.findIndex((c, i) => c !== renderer.pixels[at + i]);
      if (x >= 0) assert.fail(`the console's picture differs at ${x}, ${y}, frame ${f}`);
    }
    // From the first lit frame of the level on.
    if (f > 700 && !lit && u16(wide.ram, 0x859c) > 0 && wide.vdp.cram.some((colour) => colour !== 0) && rules.scene === "table") lit = f;
    if (lit) assert.deepEqual([rules.scene, renderer.outWidth, renderer.outHeight], ["table", 480, 270], `frame ${f}`);
    if (u16(wide.ram, 0x83fe) === 0x34) played++;
    most = Math.max(most, renderer.map?.extraCount ?? 0);
  }
  assert.ok(lit > 0 && lit < 760, `the level is in the bigger picture from frame ${lit}`);
  assert.ok(played > 1200, `frames with the ball in play: ${played}`);
  assert.ok(most > 5, `things beside the console's picture: ${most}`);
  assert.ok(pictures > 0 && pictures < 60, `pictures of the table: ${pictures}`);
  const view = page.views();
  assert.equal(view.mission?.level, 1);
  assert.ok(view.looks.includes(1), "the ball has its look");
  assert.ok(view.ball);
});

/** Made-up work RAM: a level with the ball in play and these things on the table. */
function made(level: number, kinds: number[] = []): Uint8Array {
  const ram = new Uint8Array(0x10000);
  for (let i = 0; i < COUNT; i++) ram[THINGS + i * THING + 0x45] = 0xff;
  [1, ...kinds].forEach((kind, i) => {
    const at = THINGS + i * THING;
    ram[at + 0x44] = kind;
    ram[at + 0x45] = 1;
    ram[at + 0x15] = 100;
    ram[at + 0x18] = 1;
    ram[ALIVE + kind]++;
  });
  ram.set([0xff, 0xff, THINGS >> 8, THINGS & 0xff], BALL);
  ram[LEVEL + 1] = level - 1;
  return ram;
}

const told = (ram: Uint8Array): string[] => {
  const now = mission(ram, rom!);
  return now ? lines(now).map((line) => (line.more ? `${line.text}: ${line.more}` : line.text)) : [];
};

test("the words for made-up tables: level 1's heads, the wheels of level 7, the way on once the gate is open", { skip: !rom }, () => {
  const one = made(1, [0xab, 0xab]);
  one[HITS + 0xab] = 1;
  assert.deepEqual(told(one).slice(2, 4), ["Dread heads: 2 of 3 left", "Pays 1,500 each"]);

  const seven = made(7, [0x3c, 0x3c]);
  // The letters are GATE.
  seven[0x844d] = 1;
  seven[0x8411] = 45;
  assert.ok(told(seven).includes("Turns of the wheels: 15 of 60 left"));
  seven[0x8410] = 0xff;
  assert.ok(told(seven).includes("Turns of the wheels: done"));
  // Letters and bricks are still to do, so nothing says that the gate opens.
  assert.ok(!told(seven).includes("The gate opens"));

  const open = made(2);
  open[0xb491] = 1;
  assert.deepEqual(told(open).slice(0, 6), [
    "Level 2",
    "To the next level",
    "Wall under the knob: done",
    "The volume knob: next level",
    "Hit its left or right side, hard.",
    "Pays 250,000",
  ]);
  assert.deepEqual(told(new Uint8Array(0x10000)), [], "no ball, no words");
});

test("the shoulders are the flippers and the nudge, and the game never sees X, Y and Z", () => {
  assert.equal(mapButtons(buttonMask("X+Y")), buttonMask("Left+C"));
  assert.equal(mapButtons(buttonMask("Z+A")), buttonMask("B+A"));
  assert.equal(mapButtons(buttonMask("Right+C")), buttonMask("Right+C"));
});
