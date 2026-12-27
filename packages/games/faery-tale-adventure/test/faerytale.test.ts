// The Faery Tale Adventure's pages on the cartridge: the land against the game's own picture, what is
// seen and kept, the game's menu worked from a tap, and words that fit. Scripted presses, no person.
import assert from "node:assert/strict";
import { test } from "node:test";
import { base64ToBytes } from "../../shared/artmap.ts";
import { Sheet } from "../../shared/sheet.ts";
import { closeWidth, glyph } from "../../shared/smallletters.ts";
import { CHOICE, MENU, MENU_OPEN, carried, figures, livesLeft, missedBlows } from "../facts.ts";
import { towards } from "../hand.ts";
import { ITEMS } from "../items.ts";
import { FaeryObserver, WORLD_KEY } from "../panels.ts";
import type { FaeryViews } from "../panels.ts";
import { Letters, bagLayout, drawLand, heroLines, mapLayout, scaleOf } from "../picture.ts";
import { Places } from "../places.ts";
import { CELL, CELLS_ACROSS, CELL_ROWS, Seen, cellSeen, packBits, unpackBits } from "../seen.ts";
import { World, packWorld } from "../world.ts";
import { Shelf, campaign, hold, rom, village } from "./play.ts";

/** The Duo's lower screen: the room for a page and its layout unit, in device pixels. */
const [W, H, UNIT] = [1264, 841, 8.13];
const skip = !rom && "the cartridge is not here";
const settle = () => new Promise((done) => setTimeout(done, 0));

test("a record of what was seen comes back whole, and a broken one is left out", () => {
  const seen = new Seen();
  seen.shown(19000, 15600);
  seen.shown(0, 0);
  seen.reach(7753, 19036, 15755);
  seen.outside = { x: 19036, y: 15755 };
  const back = new Seen();
  assert.ok(back.add(seen.save()));
  assert.deepEqual([back.bits, [...back.found.values()], back.outside], [seen.bits, [...seen.found.values()], seen.outside]);
  assert.ok(cellSeen(back.bits, Math.floor(19160 / CELL), Math.floor(15670 / CELL)));
  assert.ok(!cellSeen(back.bits, Math.floor(19000 / CELL) - 1, Math.floor(15670 / CELL)));
  assert.equal(new Seen().add(seen.save().subarray(0, 40)), false);
  assert.equal(unpackBits(packBits(seen.bits), 12), null);
});

test("figures and ways through the menus follow the game's own rules", () => {
  assert.deepEqual([20, 6, 5, 0].map(livesLeft), [3, 1, 0, 0]);
  assert.equal(missedBlows(35), 14);
  for (const menu of [0, 1]) for (let to = 0; to < 10; to++) assert.equal(towards(menu, to, to), 0);
  assert.notEqual(towards(1, 0, 14), 0);
});

test("words fit the handheld's page at Size 4 or more, and there is a letter for each", () => {
  const { word, pad } = scaleOf(UNIT);
  assert.ok(word >= 4);
  const lines = [0, 1, 40, 80, 120, 180].flatMap((n) =>
    heroLines({
      brother: "Julian",
      vitality: n,
      most: 23,
      bravery: n * 5,
      luck: n,
      kindness: n,
      wealth: 999,
      hunger: n,
      tiredness: n,
      weapon: Math.min(4, n),
      arrows: 99,
      time: "Morning",
    }).map((line) => line.words),
  );
  for (const words of lines) assert.ok(closeWidth(words) * word <= W - pad * 2, words);
  for (const thing of ITEMS) assert.ok(closeWidth(thing.does) * word <= W - pad * 4 - 16 * word - 40 * scaleOf(UNIT).name, thing.does);
  for (const c of [...lines, ...ITEMS.map((i) => i.does)].join("")) assert.ok(c === " " || glyph(c), c);
  const bag = Array.from({ length: 31 }, (_, item) => ({ item, count: 1, usable: true }));
  const at = bagLayout({ bag } as unknown as FaeryViews, W, H, UNIT, 0);
  for (const { box } of [...at.buttons, ...mapLayout(W, H, UNIT).commands])
    assert.ok(box.x >= 0 && box.x + box.w <= W && box.y + box.h <= H);
});

test("the land is the game's own picture, dark where nobody was, and a tap works the game's menu", { skip }, async () => {
  const m = village(rom!);
  const shelf = new Shelf();
  const open = () => new FaeryObserver({ rom: rom!, store: shelf, now: () => m.frame * 17 });
  const pages = open();
  pages.take(m.frame, m.ram.slice(), [campaign("one")]);
  await settle();
  const look = () => {
    pages.take(m.frame, m.ram.slice(), []);
    return pages.views();
  };
  const v = look();
  assert.equal(v.on && v.world, true);
  assert.equal(v.where, "Tambry");
  assert.deepEqual([v.figures!.brother, v.figures!.vitality, v.figures!.luck, v.figures!.time], ["Julian", 23, 20, "Morning"]);
  assert.deepEqual(v.bag, [{ item: 0, count: 1, usable: false }]);

  // The land at the size of the game: every point of the picture away from the people is the same.
  const world = new World((await shelf.get(WORLD_KEY))!);
  const bits = unpackBits(base64ToBytes(v.seen.b64)!, (CELLS_ACROSS * CELL_ROWS) / 8)!;
  const land = new Sheet(320, 140);
  while (drawLand(land, world, bits, { ...v.view, scale: 1 }, false, false));
  // A strip at the edges, less than a quarter of a cell, may still be dark.
  let same = 0,
    all = 0;
  const r = m.renderer!;
  for (let y = 0; y < 140; y += 3)
    for (let x = 0; x < 320; x += 3) {
      if (Math.abs(x - (v.hero.x - v.view.x)) < 24 || x < 16 || x >= 304 || y < 16 || y >= 128) continue;
      all++;
      if (((r.pixels[y * r.outWidth + x] ^ land.px[y * 320 + x]) & 0xe0e0e0) === 0) same++;
    }
  assert.ok(same > 0.97 * all, `${same} of ${all}`);
  const far = new Sheet(64, 64);
  drawLand(far, world, bits, { x: 8000, y: 8000, scale: 0.1 }, false, false);
  assert.ok(far.px.every((p) => p === far.px[0]));
  assert.equal(new Places(world).at(0x4e80, 0x6680)?.name, "Ring: Southern Rivers");
  assert.ok(new Letters((await shelf.get(WORLD_KEY))!).width("Tiredness", 5) > 100);

  // Look, by the game's menu alone: it opens, stands on the place asked for, and closes again.
  pages.act({ act: "look" });
  let opened = false,
    frames = 0;
  while (look().busy && frames++ < 200) {
    m.setButtons(0, pages.pad(m.ram, { buttons: 0, any: false }));
    m.runFrame();
    opened ||= m.ram[MENU_OPEN] === 1;
  }
  assert.ok(opened && frames < 80, `${frames} frames`);
  assert.deepEqual([m.ram[MENU_OPEN], m.ram[MENU], m.ram[CHOICE]], [0, 0, 3]);
  pages.act({ use: 0 });
  assert.equal(look().busy, false, "a weapon already in hand is not drawn");
  pages.act({ act: "talk" });
  assert.equal(pages.pad(m.ram, { buttons: 1, any: true }), 0, "a button of the player's own takes the hand back");
  assert.equal(look().busy, false);

  // A walk to the right is on the map, is kept, and comes back; another playthrough starts dark.
  const before = look().seen.b64;
  hold(m, "Right", 240);
  const walked = look();
  assert.notEqual(walked.seen.b64, before);
  pages.close();
  const again = open();
  again.take(0, m.ram.slice(), [campaign("one")]);
  await settle();
  again.take(1, m.ram.slice(), []);
  assert.equal(again.views().seen.b64, walked.seen.b64);
  again.take(2, m.ram.slice(), [campaign("two")]);
  await settle();
  again.take(3, m.ram.slice(), []);
  assert.ok(again.views().seen.b64.length < walked.seen.b64.length);
  assert.equal(figures(m.ram).luck, 20);
  assert.equal(carried(m.ram).length, 1);
  again.take(4, new Uint8Array(0x10000), []);
  assert.equal(again.views().on, false);
  assert.ok(packWorld(rom!).length > 200_000);
});
