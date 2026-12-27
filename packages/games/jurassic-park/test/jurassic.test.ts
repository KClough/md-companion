// The cartridge on this computer and scripted presses. Nothing is written into the game.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { gameFor } from "../../index.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { mapButtons, neighbour } from "../buttons.ts";
import { charge, DINOSAURS, needed, STUN_GUN } from "../dinosaurs.ts";
import { place } from "../level.ts";
import { CHOSEN, COUNTS, inLevel, u16 } from "../memory.ts";
import { game } from "../module.ts";
import { weaponAt, weaponLayout } from "../pages.ts";
import { observer, watch } from "../panels.ts";
import { before, wideView } from "../wideview.ts";

const found = findGames().find((g) => g.known.game.id === game.id && g.identity.support === "supported");
const rom = found && cartridgeImage(new Uint8Array(readFileSync(found.path)));

/** Start until the first level runs, then right with a jump and a dart now and then. */
function play(f: number, level: boolean): string {
  if (!level) return f > 300 && f % 90 < 5 ? "Start" : "";
  return (f % 700 > 620 ? "Left" : "Right") + (f % 110 < 30 ? "+C" : "") + (f % 60 < 4 ? "+B" : "");
}

test("the console's picture stays inside both layers", () => {
  const far = { length: 2240, at: 50 };
  assert.equal(before(160, 320, { length: 3264, at: 1000 }, { length: 2240, at: 500 }), 80);
  // At a level's start the far layer has less to show before it.
  assert.equal(before(160, 320, { length: 3264, at: 100 }, far), 50);
  assert.equal(before(160, 320, { length: 3264, at: 0 }, { length: 2240, at: 0 }), 0);
  assert.equal(before(160, 320, { length: 3264, at: 2944 }, { length: 2240, at: 1472 }), 160);
});

test("how many hits a dinosaur takes, by the game's figures", () => {
  const hits = (name: string, strength?: number): unknown[] => {
    const d = DINOSAURS.find((one) => one.name === name)!;
    return [1, 2, 3, 4, 5, 6, 7].map((weapon) => needed(d, weapon, strength ?? d.strength));
  };
  assert.deepEqual(hits("Raptor"), [3, 1, 1, 1, "stuns", 1, 1]);
  assert.deepEqual(hits("Raptor", 2), [2, 1, 1, 1, "stuns", 1, 1]);
  assert.deepEqual(hits("Trike"), [4, 2, 1, 1, "stuns", 1, 1]);
  assert.deepEqual(hits("Brachio"), [10, 4, 1, 4, "nothing", 1, "nothing"]);
  // Without enough for a full charge the raptor is only stunned.
  assert.equal(needed(DINOSAURS[0], STUN_GUN, 3, charge(4)), "stuns");
});

test("a tap on a weapon's column is that weapon", () => {
  const at = weaponLayout(1280, 960, 8.23);
  at.columns.forEach((c, i) => {
    assert.equal(weaponAt(at, c.x + c.w / 2, 500), i + 1);
    assert.ok(c.x + c.w <= 1280);
  });
  assert.equal(weaponAt(at, 20, 500), 0);
});

test("the first level: the console's own part and work RAM untouched, one size, and what the pages need", { skip: !rom }, () => {
  assert.equal(gameFor(rom!).known.game.id, "jurassic-park");
  const plain = new Genesis(rom!, { render: true });
  const wide = new Genesis(rom!, { render: drawWide });
  const rules = wideView(wide);
  const renderer = wideRenderer(wide)!;
  rules.viewWidth = 480;
  rules.viewHeight = 270;
  // The status display stays where the console has it, so that the whole middle compares.
  rules.panelsAtEdges = false;
  const page = observer(rom!, { get: async () => null, set: async () => {}, keys: async () => [] });
  const seen = watch(wide, {
    push: (kind, fields, data) => page.take(0, null, [{ frame: 0, kind, fields, data: Uint8Array.from(data ?? []) }]),
  });
  let drawn = 0;
  let art = "";
  let level = false;
  for (let f = 0; f < 5400 && drawn < 2400; f++) {
    rules.beforeFrame();
    plain.renderer!.spriteLimit = renderer.outWidth === 320;
    level ||= inLevel(wide.ram) && u16(wide.ram, CHOSEN) > 0;
    for (const m of [plain, wide]) {
      m.setButtons(0, buttonMask(play(f, level)));
      m.runFrame();
    }
    assert.equal(Buffer.compare(plain.ram, wide.ram), 0, "work RAM, frame " + f);
    seen.afterFrame();
    if (!renderer.mapDrawn) continue;
    drawn++;
    assert.equal(renderer.outWidth, 480);
    const p = plain.renderer!;
    for (let y = 0; y < 224; y++) {
      const a = p.pixels.subarray(y * 320, (y + 1) * 320);
      const at = (y + renderer.top) * renderer.outWidth + renderer.left;
      if (a.some((c, x) => c !== renderer.pixels[at + x])) assert.fail("the console's picture differs on line " + y + ", frame " + f);
    }
    if (!art) {
      page.take(f, wide.ram, []);
      art = page.views().art;
    }
  }
  assert.ok(drawn >= 1500, "drawn " + drawn);
  assert.ok(art, "the map is made");
  const at = place(rom!, wide.ram)!;
  assert.ok(at.supplies.length > 10 && at.supplies.every((s) => s.x < at.width && s.y < at.height));
  assert.deepEqual(at.ways, [{ x: 996, y: 544 }]);

  // The shoulder button brings the next weapon that has something left.
  const { ram } = wide;
  const wanted = neighbour(ram, u16(ram, CHOSEN), 1);
  assert.ok(ram[COUNTS + wanted] > 0);
  for (let f = 0; f < 60; f++) {
    wide.setButtons(0, mapButtons(wide, f < 3 ? buttonMask("Y") : 0));
    wide.runFrame();
  }
  assert.equal(u16(ram, CHOSEN), wanted);
});
