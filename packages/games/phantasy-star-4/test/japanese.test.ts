// The Japanese copies' letters: names and the window font. Every name, tile and memory here is made up
// (no game data).

import assert from "node:assert/strict";
import { test } from "node:test";
import { styleGlyphs } from "../../shared/gamestyle.ts";
import { lookFits } from "../../shared/panelstyle.ts";
import { bytesToBase64 } from "../../shared/artmap.ts";
import { Genesis } from "../../../machine/src/genesis.ts";
import { watch } from "../artmap.ts";
import { PS4_PANEL_TEXT } from "../companion/panelstyle.ts";
import { lettersAreLatin, NO_LETTERS, PS4_STYLE, styleWatch } from "../gamestyle.ts";
import { isJapanese, kanaName } from "../japanese.ts";
import { enemiesView, memberName, panelViews, partyView } from "../panels.ts";

const PARTY = 0xf40a;
const RECORD = 0xf500;

function romWith(code: string): Uint8Array {
  const rom = new Uint8Array(0x300000);
  rom.set(new TextEncoder().encode(`GM ${code} -00`), 0x180);
  return rom;
}
const JAPAN = romWith("G-5524 ");
const US = romWith("MK-1307");

function partyOf(...names: number[][]): Uint8Array {
  const ram = new Uint8Array(0x10000);
  ram.fill(0xff, PARTY, PARTY + 6);
  names.forEach((name, id) => {
    ram[PARTY + id] = id;
    ram.set([...name, 0xfe], RECORD + id * 0x80);
    ram[RECORD + id * 0x80 + 0x09] = 1;
    ram[RECORD + id * 0x80 + 0x0f] = 9;
  });
  return ram;
}

test("a copy is Japanese by the product code in its header", () => {
  assert.equal(isJapanese(JAPAN), true);
  assert.equal(isJapanese(US), false);
  assert.equal(isJapanese(new Uint8Array(16)), false);
  assert.equal(isJapanese(null), false);
});

test("names in the Japanese codes are read as kana", () => {
  const read = (...codes: number[]) => kanaName(new Uint8Array(codes));
  assert.equal(read(0x01, 0x02, 0x2e), "あいん");
  assert.equal(read(0x32, 0x33, 0x5d), "アイン");
  // The sound marks come before their letter.
  assert.equal(read(0xf0, 0x37, 0xf1, 0x4b, 0xf0, 0x34), "ガパヴ");
  assert.equal(read(0x37, 0xb0, 0x62, 0x37, 0x63), "カーッカャ");
  // One HE serves both alphabets.
  assert.equal(read(0x1d, 0x32, 0xf0, 0x1d), "ヘアベ");
  assert.equal(read(0x01, 0x1d), "あへ");
  assert.equal(read(0x32, 0x76, 0x33, 0x9c, 0xa3), "ア・イ29");
  // The narrow tiles that hold a long name's end.
  assert.equal(read(0x32, 0x7b, 0x7c, 0x7d), "アォーレン");
});

test("a name with a sign that is not known is not read at all", () => {
  for (const codes of [[0x32, 0xc3], [0x32, 0xf0], [0xf0, 0xf0, 0x37], [0xf0, 0x32], [0xf0, 0x7c], []])
    assert.equal(kanaName(new Uint8Array(codes)), "");
});

test("the party on a Japanese copy has its names, or the usual one where a name cannot be read", () => {
  const ram = partyOf([0x32, 0xf0, 0x37], [0x57, 0x4f], [0xc3, 0x32]);
  ram[0xef01] = 12; // walking: at the title there is no party
  const names = (rom: Uint8Array | null) => panelViews(rom)(ram).party.map((m) => m.name);
  assert.deepEqual(names(JAPAN), ["アガ", "ラマ", "Hahn"]);
  assert.equal(memberName(ram, 1, true), "ラマ");
  // The same bytes on any other copy, and with no ROM known, are read as they always were.
  assert.deepEqual(names(US), names(null));
  assert.deepEqual(
    names(US),
    partyView(ram).map((m) => m.name),
  );
});

test("no copy shows a party before the game has filled the records", () => {
  const ram = new Uint8Array(0x10000);
  assert.deepEqual(panelViews(JAPAN)(ram).party, []);
  assert.deepEqual(panelViews(US)(ram).party, []);
});

test("enemies on a Japanese copy have their names", () => {
  const ram = new Uint8Array(0x10000);
  const enemy = (n: number, name: number[]) => {
    ram[0x4540 + n * 0x40] = 1;
    ram.set([0x42 + (n >> 1), (n & 1) * 0x80], 0x4546 + n * 0x40);
    ram.set([...name, 0xff], 0x4200 + n * 0x80);
  };
  enemy(0, [0x3b, 0xb0, 0xf0, 0x3b]);
  enemy(1, [0xc3]);
  assert.deepEqual(
    enemiesView(ram, true).map((e) => e.name),
    ["コーゴ", "Enemy 2"],
  );
  // The panels ask for them by the cartridge that is running.
  ram[0xef01] = 16;
  const names = (rom: Uint8Array) => panelViews(rom)(ram).enemies?.map((e) => e.name);
  assert.deepEqual(names(JAPAN), ["コーゴ", "Enemy 2"]);
  assert.deepEqual(
    names(US),
    enemiesView(ram).map((e) => e.name),
  );
});

/** A console whose window shows and whose font tiles all hold the same block. */
function consoleOf(rom: Uint8Array) {
  const vram = new Uint8Array(0x10000).fill(0xee);
  const reg = new Uint8Array(32);
  reg[2] = 0xc000 >> 10;
  reg[16] = 1;
  for (let code = 1; code <= 85; code++) vram.fill(0xff, (0x680 + code) * 32, (0x680 + code) * 32 + 8);
  vram.fill(0, 0xc000, 0xd000);
  const put = (x: number, y: number, entry: number) => vram.set([entry >> 8, entry & 255], 0xc000 + 2 * (y * 64 + x));
  for (let x = 4; x <= 9; x++) for (let y = 2; y <= 6; y++) put(x, y, 0x13);
  put(4, 2, 0x10);
  put(9, 2, 0x810);
  put(4, 6, 0x1010);
  put(9, 6, 0x1810);
  const cram = new Uint16Array(64).fill(0x620);
  cram[15] = 0xeee;
  return { rom, frame: 0, vdp: { vram, cram, reg } };
}

function lookOf(rom: Uint8Array) {
  const machine = consoleOf(rom);
  const sent: Record<string, string>[] = [];
  const watch = styleWatch(
    machine as never,
    { holding: false, push: (_kind: string, fields: Record<string, string>) => sent.push(fields) } as never,
  );
  for (; machine.frame <= 120; machine.frame++) watch.afterFrame!();
  assert.equal(sent.length, 1);
  return sent[0] as unknown as Parameters<typeof lettersAreLatin>[0];
}

test("a Japanese copy's look has the window's colours and frame and none of its letters", () => {
  const [japan, us] = [lookOf(JAPAN), lookOf(US)];
  assert.deepEqual({ ...japan, glyphs: us.glyphs }, us);
  assert.equal(japan.glyphs, NO_LETTERS);
  assert.deepEqual(styleGlyphs(PS4_STYLE, japan), []);
  assert.ok(styleGlyphs(PS4_STYLE, us).some((g) => g.char === 65));
});

test("a look kept with kana in the letters' places is not worn again", () => {
  const look = lookOf(US);
  assert.equal(lettersAreLatin(look), false, "a full stop with its top rows lit");
  assert.equal(lettersAreLatin({ ...look, glyphs: NO_LETTERS }), true);
  // The panels' own check of a look, read or kept.
  assert.equal(lookFits(look, PS4_PANEL_TEXT), false);
  assert.equal(lookFits({ ...look, glyphs: NO_LETTERS }, PS4_PANEL_TEXT), true);
  const letters = new Uint8Array(85 * 8).fill(0xff);
  letters.fill(0, 82 * 8, 82 * 8 + 6);
  assert.equal(lettersAreLatin({ ...look, glyphs: bytesToBase64(letters) }), true);
});

test("the game's own watcher sends the look of the copy that runs", () => {
  for (const [rom, bare] of [
    [JAPAN, true],
    [US, false],
  ] as const) {
    const made = consoleOf(rom).vdp;
    const machine = new Genesis(rom, { render: false, sound: false });
    machine.vdp.vram.set(made.vram);
    machine.vdp.cram.set(made.cram);
    machine.vdp.reg.set(made.reg.subarray(0, machine.vdp.reg.length));
    const looks: string[] = [];
    const watching = watch(machine, {
      holding: false,
      push: (kind: string, fields: Record<string, string>) => {
        if (kind === "game_style") looks.push(fields.glyphs!);
      },
    } as never);
    for (let i = 0; i < 120; i++) watching.afterFrame();
    assert.equal(looks.length, 1);
    assert.equal(looks[0] === NO_LETTERS, bare);
  }
});
