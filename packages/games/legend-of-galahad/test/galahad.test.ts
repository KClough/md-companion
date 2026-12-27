import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { buttonMask, Genesis } from "../../../machine/src/genesis.ts";
import { drawWide, type WideRenderer } from "../../../wideview/render.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { u16 } from "../../shared/bytes.ts";
import type { CompareTable } from "../../shared/comparetable.ts";
import { mapButtons } from "../buttons.ts";
import { place } from "../map.ts";
import { game } from "../module.ts";
import { shopOf } from "../shop.ts";

const found = findGames().find((g) => g.known.game.id === game.id && g.identity.support === "supported");
const rom = found && cartridgeImage(new Uint8Array(readFileSync(found.path)));

function press(machines: Genesis[], buttons: string, frames: number, before = (): void => {}): void {
  for (let i = 0; i < frames; i++) {
    before();
    for (const m of machines) {
      m.setButtons(0, mapButtons(m, buttonMask(buttons)));
      m.runFrame();
    }
  }
}
/** Past the title into the first level. */
function begin(machines: Genesis[]): void {
  press(machines, "", 1000);
  for (const [button, wait] of [
    ["Start", 200],
    ["A", 200],
    ["A", 200],
    ["A", 300],
  ] as const) {
    press(machines, button, 6);
    press(machines, "", wait);
  }
}
const lines = (table: CompareTable): string[] =>
  table.rows.map((row) => `${row.label}: ${row.cells.map((c) => (c.now ? `${c.now}>${c.after}` : c.after)).join(" | ")}`);

test("a minute in the first level: the console's own part and memory stay the same, and the map says where things are", {
  skip: !rom,
}, () => {
  const plain = new Genesis(rom!, { render: true, sound: true });
  const wide = new Genesis(rom!, { render: drawWide, sound: true });
  const view = game.wideView!(wide);
  view.viewWidth = 536;
  begin([plain, wide]);
  // The figures in the corners are left out of the middle by design: here they stay where the console has them.
  view.panelsAtEdges = false;
  let shown = 0;
  let wrong = 0;
  for (let f = 0; f < 3000; f++) {
    const way = Math.floor(f / 240) % 2 ? "Left" : "Right";
    press([plain, wide], way + (f % 70 < 20 ? "+B" : "") + (f % 50 > 44 ? "+X" : ""), 1, () => {
      view.beforeFrame();
    });
    if (view.scene === "map") shown++;
    const r = wide.renderer as WideRenderer;
    for (let y = 0; y < 224; y += 9)
      for (let x = 0; x < 320; x++)
        if (r.pixels[y * r.outWidth + r.left + x] !== plain.renderer!.pixels[y * plain.renderer!.outWidth + x]) wrong++;
  }
  assert.ok(shown > 2900, `${shown} frames`);
  assert.equal(wrong, 0);
  assert.deepEqual(wide.ram, plain.ram);
  const at = place(plain.ram)!;
  assert.deepEqual([at.key, at.hasKey, at.keyPast], ["level 1.0", false, true]);
  assert.ok(at.marks.some((m) => m.letter === "D") && at.marks.some((m) => m.letter === "P"));
});

test("the shop: figures by the cartridge's own words, a sword bought, and what its blow then takes", { skip: !rom }, () => {
  const words = (thing: number): string => String.fromCharCode(...rom!.subarray(0xb85a + thing * 192, 0xb85a + (thing + 1) * 192));
  const m = new Genesis(rom!, { sound: true });
  const { ram } = m;
  const set = (at: number, value: number): void => {
    ram[at] = value >> 8;
    ram[at + 1] = value & 255;
  };
  // Straight to the second level, and to its shop: a check may do that.
  let level = 2;
  m.onExec(0x5ae8, () => {
    ram[0x1433] = level;
  });
  m.onExec(0x5492, () => {
    set(0xf78, 10);
    set(0xf7c, 51 * 240);
  });
  begin([m]);
  assert.equal(shopOf(rom!, ram), null);
  set(0x146c, 900);
  ram[0xf3f] = 2;
  press([m], "", 400);
  press([m], "Down", 30);
  press([m], "", 120);
  const { swords, armour, bomb, on } = shopOf(rom!, ram)!;
  assert.equal(on, "swords");
  assert.deepEqual([swords.title, swords.price, swords.purse], ["Short sword", "200 coins", "700 left of 900"]);
  assert.deepEqual(
    swords.rows.map((r) => [r.cells[0].after, r.cells[1].after]),
    [
      ["200", "4"],
      ["350", "4"],
      ["500", "4"],
      ["1,000", "6"],
      ["2,000", "8"],
      ["3,000", "8"],
    ],
  );
  // The game's own words give half of that: the figure for the hard game.
  for (let i = 0; i < 6; i++) assert.match(words(i), new RegExp(`INFLICT.{0,3}${Number(swords.rows[i].cells[1].after) / 2} HIT`));
  assert.equal(lines(armour)[0], "Light armour: 200 | 3>2 | 3>2 | 700");
  assert.equal(lines(armour)[4], "Mage armour: 400 | 3>6 | 3>6 | 500");
  assert.equal(bomb.tone, -1);
  // Two to the left of the way out stands the purse.
  press([m], "Left", 4);
  press([m], "", 60);
  press([m], "Left", 4);
  press([m], "", 60);
  press([m], "B", 6);
  press([m], "", 60);
  const after = shopOf(rom!, ram)!.swords;
  assert.deepEqual([u16(ram, 0x146c), after.rows[0].what, after.verdict], [700, "The sword you carry", "You carry this sword."]);
  assert.equal(u16(ram, 0x1442), 4);
  press([m], "Right", 4);
  press([m], "", 60);
  press([m], "Right", 4);
  press([m], "", 60);
  press([m], "B", 6);
  press([m], "", 200);
  assert.equal(shopOf(rom!, ram), null);
  level = 0;
});
