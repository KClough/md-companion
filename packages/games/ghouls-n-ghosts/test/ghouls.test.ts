// The cartridge on this computer and scripted presses. Where a test writes into the running game it says so.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { buttonMask, Genesis } from "../../../machine/src/genesis.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { gameFor } from "../../index.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { mapButtons } from "../buttons.ts";
import { codeOf } from "../code.ts";
import { chestWords } from "../companion/pagepanels.ts";
import { game } from "../module.ts";
import { keyOf, observer } from "../panels.ts";
import { chestHolds, status } from "../status.ts";
import { before, wideView } from "../wideview.ts";

const found = findGames().find((g) => g.known.game.id === game.id && g.identity.version?.startsWith("US"));
const path = found?.copies?.[0]?.path;
const rom = path ? cartridgeImage(new Uint8Array(readFileSync(path))) : undefined;

/** Start through the title, then right with jumps and lances. */
const play = (f: number): string =>
  f < 1050 ? (f > 200 && f < 600 && f % 60 < 5 ? "Start" : "") : "Right" + (f % 60 < 8 ? "+C" : "") + (f % 12 < 3 ? "+B" : "");

test("the cartridge is known, and one with other code keeps the console's picture", { skip: !rom }, () => {
  const { known, identity } = gameFor(rom!);
  assert.equal(known.game.id, "ghouls-n-ghosts");
  assert.equal(identity.support, "supported");
  const other = rom!.slice();
  other[0x10b0c] ^= 1;
  assert.equal(game.wideView!({ rom: other } as never).scene, "other layout");
});

test("the console's picture stands in the middle, nearer an end of the stage at that end", () => {
  assert.equal(before(160, 5376, 600), 80);
  assert.equal(before(160, 5376, 0), 0);
  assert.equal(before(160, 5376, 5056), 160);
});

test("a minute of play: the console's own part and work RAM untouched, the plan is what the planes hold, one size from black to black", {
  skip: !rom,
}, () => {
  const plain = new Genesis(rom!, { sound: true, render: true });
  const wide = new Genesis(rom!, { sound: true, render: drawWide });
  const rules = wideView(wide, codeOf(rom!)!);
  const renderer = wideRenderer(wide)!;
  rules.viewWidth = 480;
  let width = 0;
  let drawn = 0;
  let beside = 0;
  let off = 0;
  for (let f = 0; f < 3600; f++) {
    rules.beforeFrame();
    // A bigger picture has no limit of sprites on a line; the plain one is given none either.
    plain.renderer!.spriteLimit = renderer.outWidth === 320;
    for (const m of [plain, wide]) {
      m.setButtons(0, buttonMask(play(f)));
      m.runFrame();
    }
    assert.equal(Buffer.compare(plain.ram, wide.ram), 0, "work RAM, frame " + f);
    const p = plain.renderer!;
    for (let y = 0; y < p.outHeight; y++) {
      const own = p.pixels.subarray(y * p.outWidth, (y + 1) * p.outWidth);
      const at = y * renderer.outWidth + renderer.left;
      if (own.some((c, x) => c !== renderer.pixels[at + x])) assert.fail("the console's picture differs on line " + y + ", frame " + f);
    }
    const dark = p.pixels.every((c) => c === p.pixels[0]);
    if (f > 2 && renderer.outWidth !== width) assert.ok(width === 0 || dark, "the size changes in the dark, frame " + f);
    width = renderer.outWidth;
    if (width === 320 || dark) continue;
    if (renderer.mapDrawn) drawn++;
    const { vram } = wide.vdp;
    for (let at = 0xd800; at < 0xda80; at += 8) {
      const across = (((vram[at + 6] & 1) << 8) | vram[at + 7]) - 128;
      if (vram[at] | vram[at + 1] && (across >= 320 || (across < -31 && across > -80))) beside++;
      if (vram[at + 3] === 0) break;
    }
    if (rules.differed > 40) off++;
  }
  assert.ok(drawn > 1500, drawn + " pictures of the stage were wide");
  assert.ok(off < 5, off + " pictures differed from the plan");
  assert.ok(beside > 100, beside + " sprites stood beside the console's picture");
});

test("what a chest holds, as opened in the running game in each armour", { skip: !rom }, () => {
  const code = codeOf(rom!)!;
  const bare = { armour: 1, golden: false, weapon: 0, rounds: 0, practice: true };
  const holds = (turn: number, more: object) => chestHolds(rom!, code, turn, { ...bare, ...more });
  const gold = { armour: 3, golden: true };
  assert.equal(holds(0, {}), "magician");
  assert.equal(holds(0, gold), "magician");
  assert.equal(holds(1, {}), "armour");
  assert.equal(holds(1, { practice: false }), "magician");
  assert.equal(holds(1, { armour: 2 }), "gold armour");
  assert.equal(holds(1, gold), "weapon");
  assert.equal(holds(1, { ...gold, rounds: 1 }), "cannon");
  assert.equal(holds(1, { ...gold, rounds: 1, weapon: 6 }), "weapon");
  assert.equal(holds(2, { armour: 2 }), "weapon");
});

test("the answers stay hidden until the player asks, and the choice is kept", { skip: !rom }, async () => {
  const held = new Map<string, Uint8Array>();
  const store = {
    get: async (k: string) => held.get(k) ?? null,
    set: async (k: string, v: Uint8Array) => void held.set(k, v),
    keys: async () => [],
  };
  const settled = (): Promise<void> => new Promise((done) => setImmediate(done));
  const m = new Genesis(rom!, { sound: true, render: false });
  for (let f = 0; f < 1100; f++) {
    m.setButtons(0, buttonMask(play(f)));
    m.runFrame();
  }
  const page = observer(rom!, store);
  await settled();
  page.take(1, m.ram, []);
  const seen = page.views();
  assert.deepEqual([seen.game?.weapon, seen.game?.armour, seen.chests, seen.last], [0, 2, null, false]);
  assert.match(seen.game!.time, /^2:\d\d$/);
  page.act!({ secret: "chests", tell: true });
  assert.deepEqual([...held.get(keyOf("chests"))!], [1]);
  const next = observer(rom!, store);
  await settled();
  next.take(1, m.ram, []);
  const told = next.views();
  assert.equal(told.last, false);
  assert.equal(told.chests?.pot, status(rom!, m.ram, codeOf(rom!)!)!.pot);
  assert.match(chestWords(told.chests!).big, /chest/);
});

test("fire up and fire down on one button each, also with a direction held", { skip: !rom }, () => {
  const m = new Genesis(rom!, { sound: true, render: false });
  const run = (buttons: string, frames: number): void => {
    for (let i = 0; i < frames; i++) {
      m.setButtons(0, mapButtons(m, buttonMask(buttons)));
      m.runFrame();
    }
  };
  // Until the clock's first second has gone.
  for (let f = 0; f < 1000 && !(m.ram[0xb048] === 2 && m.ram[0xb049] === 0x29); f++) run(play(f), 1);
  const start = m.snapshot();
  /** Across and up of the first shot under way. */
  const shot = (): [number, number] => {
    for (let at = 0xb400; at < 0xb880; at += 0x60) if (m.ram[at + 8] & 1) return [m.ram[at + 0x14], (m.ram[at + 0x16] << 24) >> 24];
    return [0, 0];
  };
  run("X", 12);
  assert.ok(shot()[0] === 0 && shot()[1] > 0, "up: " + shot());
  m.restore(start);
  run("Right+B", 8);
  run("Right+B+X", 14);
  let up = false;
  for (let at = 0xb400; at < 0xb880; at += 0x60)
    up ||= (m.ram[at + 8] & 1) !== 0 && m.ram[at + 0x14] === 0 && m.ram[at + 0x16] > 0 && m.ram[at + 0x16] < 128;
  assert.ok(up, "up on the run with the fire button held");
  m.restore(start);
  run("C", 4);
  run("", 12);
  run("Y", 12);
  assert.ok(shot()[0] === 0 && shot()[1] < 0, "down in the air: " + shot());
});
