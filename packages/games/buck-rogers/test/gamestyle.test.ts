// Buck Rogers' Game theme reader (gamestyle.ts): made-up letters first, then, with a local game file
// (skipped without it), the look read from the console by the route's first button presses.
import assert from "node:assert/strict";
import { test } from "node:test";
import { glyphRows, readGameStyle, styleGlyphs } from "../../shared/gamestyle.ts";
import { lookFits } from "../../shared/panelstyle.ts";
import { text } from "../companion/panelstyle.ts";
import { STYLE_GUIDE } from "../companion/styleguide.ts";
import { BACK, BUCK_STYLE, FONT_TILE, LETTER, LINE, SPACE } from "../gamestyle.ts";
import { buttonMask } from "../../../machine/src/genesis.ts";
import { Play, skip } from "./drive.ts";

/** Video memory with a made-up letter for every code from '!' to 'Z': a bar down its left column, on `back`. */
function madeUp(back: number): Uint8Array {
  const vram = new Uint8Array(0x10000);
  vram.fill(back * 0x11);
  for (let code = 0x21; code <= 0x5a; code++)
    for (let row = 0; row < 7; row++) vram[(FONT_TILE + code) * 32 + row * 4] = (LETTER << 4) | back;
  return vram;
}

test("made-up letters: yellow on the boxes' black is a look the panels wear, with the game's other colours by name", () => {
  const cram = new Uint16Array(64);
  cram[LINE * 16 + LETTER] = 0x0ee;
  cram[LINE * 16 + BACK] = 0x000;
  cram[LINE * 16 + 9] = 0xe44;
  cram[LINE * 16 + 15] = 0xeee;
  cram[16 + LETTER] = 0x00e;
  cram[32 + LETTER] = 0x0e0;
  const look = readGameStyle(BUCK_STYLE, { vram: madeUp(BACK), cram, reg: new Uint8Array(24) });
  assert.ok(look);
  assert.equal(look.text, "#eeee00");
  assert.equal(look.back, "#000000");
  assert.equal(look.accents, "warning=#ee0000,name=#00ee00,heading=#eeeeee,frame=#4444ee");
  assert.ok(lookFits(look, text));
  const chars = new Set(styleGlyphs(BUCK_STYLE, look).map((g) => String.fromCharCode(g.char)));
  for (const c of "AZ09!?:/") assert.ok(chars.has(c), c);
  assert.equal(glyphRows(BUCK_STYLE), 8);
  assert.equal(SPACE, 6);
  // Before play the same tiles stand on colour 0: that is not the look.
  assert.equal(readGameStyle(BUCK_STYLE, { vram: madeUp(0), cram, reg: new Uint8Array(24) }), null);
  // A fade's black letters are not worn.
  cram.fill(0);
  assert.equal(lookFits(readGameStyle(BUCK_STYLE, { vram: madeUp(BACK), cram, reg: new Uint8Array(24) })!, text), false);
});

test("by buttons: the look reaches the panels with the style guide's presses, capitals and digits whole", { skip }, () => {
  const p = new Play();
  let frames = 0;
  p.run(
    STYLE_GUIDE.presses.map(([count, button]) => ({ frames: count, held: button ? buttonMask(button as never) : 0 })),
    () => {
      frames++;
      return !!p.companion.observe(p.machine.ram, p.machine.frame).gameStyle;
    },
  );
  const look = p.companion.observe(p.machine.ram, p.machine.frame).gameStyle;
  assert.ok(look, `no look after ${frames} frames`);
  assert.equal(look.text, "#eeee00");
  assert.equal(look.back, "#000000");
  assert.match(look.accents ?? "", /name=#00ee00/);
  assert.match(look.accents ?? "", /heading=#eeeeee/);
  assert.ok(lookFits(look, text));
  const glyphs = styleGlyphs(BUCK_STYLE, look);
  const chars = new Set(glyphs.map((g) => String.fromCharCode(g.char)));
  for (const c of "ABCXYZ0123456789:./") assert.ok(chars.has(c), c);
  // Letters and digits stand on the baseline: nothing lit in a cell's last row.
  for (const g of glyphs) if (/[A-Z0-9]/.test(String.fromCharCode(g.char))) assert.equal(g.rows[7], 0, String.fromCharCode(g.char));
  // The look is no part of the record: nothing was kept for it.
  assert.ok(!JSON.stringify(p.kept).includes("glyphs"));
});
