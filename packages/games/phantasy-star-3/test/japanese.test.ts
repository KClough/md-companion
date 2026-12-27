// The Japanese cartridge's letters: names, the window font and the chests' handler. Every name, tile
// and memory here is made up (no game data).

import assert from "node:assert/strict";
import { test } from "node:test";
import { Genesis } from "../../../machine/src/genesis.ts";
import type { GameStyleView } from "../../shared/gamestyle.ts";
import { styleGlyphs } from "../../shared/gamestyle.ts";
import { lookFits } from "../../shared/panelstyle.ts";
import { openCompanion, observeCompanion } from "../companion/pagepanels.ts";
import { PS3_PANEL_TEXT } from "../companion/panelstyle.ts";
import { PS3_BATTLE_STYLE, PS3_JAPANESE_BATTLE_STYLE, PS3_STYLE } from "../gamestyle.ts";
import { isJapanese, kanaName } from "../japanese.ts";
import { game } from "../module.ts";
import {
  BATTLE_SCENE,
  CHEST_HANDLER,
  CHEST_HANDLER_JP,
  chestsOf,
  ENEMY_OBJECTS,
  OBJECT_BYTES,
  OBJECTS,
  partyView,
  ROUTINE,
  ROUTINE_PLAY,
  SCENE,
  WINDOW_ROUTINE,
} from "../panels.ts";
import { ps3AreaKey } from "../artmap.ts";
import { ART_MAP_EVENT } from "../../shared/artmap.ts";
import { SCREEN, SCREEN_MAIN } from "../wideview.ts";

function romWith(code: string): Uint8Array {
  const rom = new Uint8Array(0xc0000);
  rom.set(new TextEncoder().encode(code), 0x180);
  return rom;
}
const JAPAN = romWith("GM 5503-00");
const US = romWith("GM MK-1303 -00");

const put = (to: Uint8Array, at: number, ...bytes: number[]) => to.set(bytes, at);
const long = (n: number) => [n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255];

function partyOf(...names: number[][]): Uint8Array {
  const ram = new Uint8Array(0x10000);
  ram[0xd027] = names.length - 1;
  names.forEach((name, i) => {
    const record = (i + 1) * 0x80;
    put(ram, 0xd050 + 2 * i, record >> 8, record & 255);
    put(ram, 0xc000 + record + 0x27, ...name, 0xfc);
    ram[0xc000 + record + 0x2d] = 3;
    ram[0xc000 + record + 0x2f] = 9;
    ram[0xc000 + record + 0x33] = 7;
  });
  return ram;
}
const viewsOf = (rom: Uint8Array | null, ram: Uint8Array) => openCompanion({ kept: {}, keep() {}, rom }).observe(ram);

test("the Japanese cartridge is known by the product code in its header", () => {
  assert.equal(isJapanese(JAPAN), true);
  assert.equal(isJapanese(US), false);
  assert.equal(isJapanese(null), false);
});

test("names in the Japanese codes are read as kana", () => {
  const read = (...codes: number[]) => kanaName(new Uint8Array(codes));
  assert.equal(read(0x30, 0x31, 0x5d), "あいん");
  assert.equal(read(0x67, 0x68, 0x94), "アイン");
  assert.equal(read(0xf4, 0x6c, 0xf0, 0x80, 0xf4, 0x69), "ガパヴ");
  assert.equal(read(0x6c, 0x10, 0x9d, 0x6c, 0x9a), "カーッカャ");
  assert.equal(read(0x67, 0x13, 0x68, 0x02, 0x0a), "ア・イ19");
  assert.equal(read(0xa0, 0xb9), "AZ");
  // A mark on a letter that takes none leaves the letter; an unknown sign leaves no name.
  assert.equal(read(0x67, 0xf0, 0x9d), "アッ");
  for (const codes of [[0x67, 0xc3], [0x67, 0xf4], []]) assert.equal(read(...codes), "");
});

test("the party has its names on the Japanese cartridge, and plain letters on every other", () => {
  const ram = partyOf([0x6f, 0x68, 0x6f], [0xc3, 0x67]);
  assert.deepEqual(
    viewsOf(JAPAN, ram).party.map((m) => m.name),
    ["ケイケ", "2"],
  );
  assert.deepEqual(viewsOf(US, ram).party, partyView(ram));
  assert.equal(partyView(ram)[0]!.name, "oho");
});

test("enemies have their names on the Japanese cartridge", () => {
  const ram = new Uint8Array(0x10000);
  put(ram, SCENE, BATTLE_SCENE >> 8, BATTLE_SCENE & 255);
  put(ram, ENEMY_OBJECTS, 0x80);
  put(ram, ENEMY_OBJECTS + 0x33, 4, ...long(0x3000));
  put(ram, ENEMY_OBJECTS + 0x3c, ...long(0x4000));
  const namesOn = (from: Uint8Array) => {
    const rom = from.slice();
    put(rom, 0x3000, 0x6e, 0xf4, 0x6e, 0xfc);
    return viewsOf(rom, ram).enemies?.map((e) => e.name);
  };
  assert.deepEqual(namesOn(JAPAN), ["クグ"]);
  assert.deepEqual(namesOn(US), ["n n"]);
});

test("the chests are found by the handler of the cartridge that runs", () => {
  const made = (handler: number) => {
    const ram = new Uint8Array(0x10000);
    ram[0xd209] = 48;
    ram[0xd20f] = 24;
    put(ram, OBJECTS, 0x80, 0, 0, 0, ...long(handler), 0x02, 0x70, 0x01, 0x50);
    return ram;
  };
  assert.equal(chestsOf(made(CHEST_HANDLER_JP), true).length, 1);
  assert.equal(chestsOf(made(CHEST_HANDLER_JP)).length, 0);
  assert.equal(chestsOf(made(CHEST_HANDLER), true).length, 0);
  assert.equal(chestsOf(made(CHEST_HANDLER)).length, 1);
});

/**
 * The look sent by a console whose font tile n holds the number n in its second row, with the field's
 * window open, or a battle's window of the nine tiles given.
 */
function lookOf(rom: Uint8Array, battle?: readonly number[]): GameStyleView {
  const m = new Genesis(rom, { render: false, sound: false });
  const { vram, cram, reg } = m.vdp;
  vram.fill(0x22);
  for (let tile = 1; tile < 0xc0; tile++)
    for (let x = 0; x < 8; x++) if (tile & (0x80 >> x)) vram[tile * 32 + 4 + (x >> 1)]! ^= x & 1 ? 0x03 : 0x30;
  reg[2] = 0xc000 >> 10;
  reg[16] = 1;
  vram.fill(0, 0xc000, 0xd000);
  const cell = (x: number, y: number, entry: number) => put(vram, 0xc000 + 2 * (y * 64 + x), entry >> 8, entry & 255);
  if (battle) {
    reg[18] = 1;
    for (let y = 2; y <= 6; y++)
      for (let x = 4; x <= 9; x++) cell(x, y, battle[(y === 2 ? 0 : y === 6 ? 6 : 3) + (x === 4 ? 0 : x === 9 ? 2 : 1)]!);
  } else {
    for (let x = 4; x <= 9; x++) for (let y = 2; y <= 6; y++) cell(x, y, 0x300);
    cell(4, 2, 0x301);
    cell(9, 2, 0xb01);
    cell(4, 6, 0x1301);
    cell(9, 6, 0x1b01);
  }
  cram.fill(0x620);
  cram[1] = 0xeee;
  const looks: GameStyleView[] = [];
  const watching = game.watch!(m, {
    holding: false,
    push: (kind: string, fields: unknown) => {
      if (kind === "game_style") looks.push(fields as GameStyleView);
    },
  } as never);
  for (let i = 0; i < 120; i++) watching.afterFrame!();
  assert.equal(looks.length, 1);
  return looks[0]!;
}
const tileIn = (look: GameStyleView, ch: string) => styleGlyphs(PS3_STYLE, look).find((g) => g.char === ch.charCodeAt(0))!.rows[1];

test("the look of the Japanese cartridge has its own capitals and digits at the letters' places", () => {
  const [japan, us] = [lookOf(JAPAN), lookOf(US)];
  assert.deepEqual({ ...japan, glyphs: us.glyphs }, us, "the same colours and frame");
  assert.deepEqual(
    ["A", "Z", "a", "z", "0", "9", ".", "-"].map((c) => tileIn(japan, c)),
    [0xa0, 0xb9, 0xa0, 0xb9, 0x01, 0x0a, 0x13, 0x10],
  );
  assert.deepEqual(
    ["A", "z", "0", "."].map((c) => tileIn(us, c)),
    [0x41, 0x7a, 0x30, 0x2e],
  );
  // No mark the panels' words use is left blank.
  for (const g of styleGlyphs(PS3_STYLE, japan)) assert.ok(Array.from(g.rows).some(Boolean), String.fromCharCode(g.char));
  assert.equal(lookFits(japan, PS3_PANEL_TEXT), true);
});

test("a battle's windows are found by the tiles of the cartridge that runs", () => {
  const japan = lookOf(JAPAN, PS3_JAPANESE_BATTLE_STYLE.frameTiles);
  assert.deepEqual(
    ["A", "9"].map((c) => tileIn(japan, c)),
    [0xa0, 0x0a],
  );
  assert.equal(tileIn(lookOf(US, PS3_BATTLE_STYLE.frameTiles), "A"), 0x41);
});

test("a look kept with kana in the letters' places is not worn again", () => {
  const look = lookOf(US);
  assert.equal(lookFits(look, PS3_PANEL_TEXT), true);
  const glyphs = Buffer.from(look.glyphs, "base64");
  glyphs.fill(0, (0x2e - 1) * 8, 0x2e * 8);
  assert.equal(lookFits({ ...look, glyphs: glyphs.toString("base64") }, PS3_PANEL_TEXT), false);
});

test("the page's own observer reads the cartridge it is given: the party and the map's chests", async () => {
  const store = { get: async () => null, set: async () => {}, delete: async () => {}, list: async () => [] };
  for (const [rom, name, handler, other] of [
    [JAPAN, "ケイケ", CHEST_HANDLER_JP, CHEST_HANDLER],
    [US, "oho", CHEST_HANDLER, CHEST_HANDLER_JP],
  ] as const) {
    // Walking a map of 20 by 16 blocks, with one chest of each cartridge's kind on it.
    const ram = partyOf([0x6f, 0x68, 0x6f]);
    put(ram, SCREEN, SCREEN_MAIN >> 8, SCREEN_MAIN & 255);
    put(ram, ROUTINE, 0, ROUTINE_PLAY);
    put(ram, WINDOW_ROUTINE, 0xff, 0x10);
    put(ram, SCENE, 0, 7);
    ram[0xd209] = 20;
    ram[0xd20f] = 16;
    put(ram, 0xc088, 0, 228, 0, 228);
    put(ram, OBJECTS, 0x80, 0, 0, 0, ...long(handler), 0, 178, 0, 178);
    put(ram, OBJECTS + OBJECT_BYTES, 0x80, 0, 0, 0, ...long(other), 0, 200, 0, 200);
    const observer = await observeCompanion({ rom, store, now: () => 0 } as never);
    const fields = { key: "picture", areaKey: ps3AreaKey(7, 20, 16), width: "640", height: "512" };
    observer.take(1, ram, [{ kind: ART_MAP_EVENT, frame: 1, fields, data: new Uint8Array(16) }]);
    observer.views();
    observer.take(2, ram.slice(), []);
    const views = observer.views();
    assert.equal(views.party[0]!.name, name);
    assert.equal(views.art!.on, true);
    assert.deepEqual(views.art!.chests, [{ x: 50, y: 50, opened: false, white: false }]);
  }
});
