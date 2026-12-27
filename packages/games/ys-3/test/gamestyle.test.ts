// Ys III's own letters and box for the second screen: made-up tiles here, never the game's, and one
// look at the running cartridge where there is one.

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import { Genesis } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { cartridgeImage } from "../../romfile.ts";
import { base64ToBytes } from "../../shared/artmap.ts";
import { readGameStyle, styleGlyphs } from "../../shared/gamestyle.ts";
import { MAIN, localPath } from "../../shared/localdata.ts";
import { YS3_STYLE, ysLookFits, ysTiles } from "../gamestyle.ts";

const WORDS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz!?/:'.";

/** Tiles $780 on: every letter a bar of colour 2 over all its rows, on colour 1; the box's three tiles. */
function madeUp(): Uint8Array {
  const vram = new Uint8Array(0x10000);
  vram.fill(0x11, 0x780 * 32, 0x7d0 * 32);
  for (let n = 0; n < 0x4a; n++) for (let y = n < 0x30 ? 0 : 2; y < (n < 0x30 ? 7 : 8); y++) vram[(0x780 + n) * 32 + 4 * y] = 0x22;
  return vram;
}
const colours = (back = 0x000, text = 0xccc) => {
  const cram = new Uint16Array(64);
  [cram[1], cram[2], cram[6], cram[14]] = [back, text, 0x4ae, 0x240];
  return cram;
};
const read = (vram: Uint8Array, cram: Uint16Array) => readGameStyle(YS3_STYLE, { vram: ysTiles(vram), cram, reg: new Uint8Array(24) });

test("made up: capitals and small letters stand on one line, and five letters get a tail", () => {
  const look = read(madeUp(), colours())!;
  assert.ok(look && ysLookFits(look));
  const glyphs = new Map(styleGlyphs(YS3_STYLE, look).map((g) => [String.fromCharCode(g.char), [...(g.rows as Uint8Array)]]));
  for (const letter of WORDS) assert.ok(glyphs.has(letter), letter);
  const lit = (letter: string) => glyphs.get(letter)!.flatMap((bits, row) => (bits ? [row] : []));
  assert.deepEqual(lit("A"), [1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(lit("a"), [2, 3, 4, 5, 6, 7]);
  for (const letter of "gjpqy") assert.deepEqual(lit(letter), [2, 3, 4, 5, 6, 7, 8, 9], letter);
  assert.equal(base64ToBytes(look.frame)!.length, 576);
});

test("made up: a fade, or tiles that are not the letters, is no look", () => {
  const dim = read(madeUp(), colours(0x000, 0x444));
  assert.equal(dim && ysLookFits(dim), false);
  const pale = read(madeUp(), colours(0x666, 0xccc));
  assert.equal(pale && ysLookFits(pale), false);
  const other = madeUp();
  other[0x791 * 32] = 0x99;
  assert.equal(read(other, colours()), null);
});

for (const [file, state] of [
  ["Ys III - Wanderers from Ys (U) [!].gen", "us-counter"],
  ["Ys III (USA) [T-En by Plombo v1.1] [Retranslated].md", "re-harb"],
] as const) {
  const rom = resolve(MAIN, "genesis-roms", file);
  const at = localPath(`states/ys-3/compare/${state}.state`);
  test(`the running game gives its look: ${file}`, {
    skip: existsSync(rom) && existsSync(at) ? false : "no cartridge or saved position",
  }, () => {
    const m = new Genesis(cartridgeImage(new Uint8Array(readFileSync(rom))), { battery: true });
    m.restore(decodeState(new Uint8Array(readFileSync(at))) as MachineState);
    m.runFrame();
    const look = read(m.vdp.vram, m.vdp.cram)!;
    assert.ok(look && ysLookFits(look));
    assert.match(look.accents!, /^window=#[0-9a-f]{6},bar=#[0-9a-f]{6}$/);
  });
}
