import assert from "node:assert/strict";
import { test } from "node:test";
import { buttonMask, Genesis } from "../../../machine/src/genesis.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { decodeArtMap } from "../../shared/artmap.ts";
import { u16 } from "../../shared/bytes.ts";
import { mapButtons } from "../buttons.ts";
import { spells, wanting } from "../companion/layout.ts";
import { PART, WORLD } from "../level.ts";
import { notes, place, watch } from "../panels.ts";
import { before, wideView } from "../wideview.ts";
import { LIT, play, rom } from "./play.ts";

test("the console's picture stands in the middle, and nearer an end of the part where it ends", () => {
  assert.equal(before(480, 320, 2560, 1000), 80);
  assert.equal(before(480, 320, 2560, 30), 30);
  assert.equal(before(480, 320, 2560, 2240), 160);
  assert.equal(before(270, 224, 256, 32), 39);
});

test("the words for the notes and the spells", () => {
  const n = { world: 0, have: 4, need: 5, toGo: 10, difficulty: 1, asks: [5, 7, 9, 11], blue: 2 };
  assert.equal(wanting(n), "10 more points for all 5");
  assert.equal(wanting({ ...n, have: 5, toGo: 0 }), "Enough. Go to the end");
  assert.equal(spells(7), "7 small spells, or 2 big");
  assert.equal(spells(1), "1 small spell");
});

test("from power-on into the first part", { skip: !rom }, async (t) => {
  const plain = new Genesis(rom!, { sound: true, render: true });
  const wide = new Genesis(rom!, { sound: true, render: drawWide });
  const rules = wideView(wide);
  const renderer = wideRenderer(wide)!;
  rules.viewWidth = 480;
  rules.viewHeight = 270;
  // The status display stays where the console has it, so that the whole middle compares.
  rules.panelsAtEdges = false;
  const pictures: Uint8Array[] = [];
  const watcher = watch(wide, { push: (kind, _fields, data) => void (kind === "art_map" && data && pictures.push(Uint8Array.from(data))) });
  let far = 0;
  const sizes = new Set<string>();
  for (let f = 0; f < 5000; f++) {
    rules.beforeFrame();
    // A bigger picture has no limit of sprites on a line; the plain one is given none either.
    plain.renderer!.spriteLimit = renderer.outWidth === 320 && renderer.outHeight === 224;
    for (const m of [plain, wide]) {
      m.setButtons(0, buttonMask(play(f)));
      m.runFrame();
    }
    watcher.afterFrame();
    assert.equal(Buffer.compare(plain.ram, wide.ram), 0, "work RAM, frame " + f);
    assert.equal(Buffer.compare(plain.vdp.vram, wide.vdp.vram), 0, "video RAM, frame " + f);
    const p = plain.renderer!;
    for (let y = 0; y < p.outHeight; y++) {
      const line = p.pixels.subarray(y * p.outWidth, (y + 1) * p.outWidth);
      const at = (y + renderer.top) * renderer.outWidth + renderer.left;
      const x = line.findIndex((c, i) => c !== renderer.pixels[at + i]);
      if (x >= 0) assert.fail(`the console's picture differs at ${x}, ${y}, frame ${f}`);
    }
    if (f > LIT) sizes.add(`${renderer.outWidth} x ${renderer.outHeight}`);
    far = Math.max(far, renderer.map?.extraCount ?? 0);
  }
  await t.test("the picture keeps its size, with things outside the console's part", () => {
    assert.deepEqual([...sizes], ["480 x 270"]);
    assert.ok(far > 0);
  });
  await t.test("the page: the first part, its door, five notes to win on Normal", () => {
    const at = place(rom!, wide.ram)!;
    assert.deepEqual([at.world, at.part, at.parts, at.notes.need, at.notes.blue], [0, 0, 5, 5, 2]);
    assert.deepEqual(
      at.spots.map((s) => `${s.kind} ${s.to}`),
      ["part 2"],
    );
    const last = decodeArtMap(pictures.at(-1)!)!;
    assert.deepEqual([last.width, last.height], [2560, 256]);
  });
});

test("the game lets the player pass when the page says there are enough", { skip: !rom }, () => {
  const m = new Genesis(rom!, { sound: true });
  for (let f = 0; f < LIT; f++) {
    m.setButtons(0, buttonMask(play(f)));
    m.runFrame();
  }
  const stand = m.snapshot();
  for (const [score, enough] of [
    [9999, false],
    [10000, true],
  ] as const) {
    m.restore(stand);
    m.ram.set([0, 0, score >> 8, score & 0xff], 0x856);
    const n = notes(rom!, m.ram);
    assert.equal(n.have >= n.need, enough);
    // The door at the end of the world has been gone through.
    m.ram[0x798] = 1;
    m.ram[0x796] = 0;
    m.ram[0x79a] = 1;
    m.setButtons(0, 0);
    for (let f = 0; f < 2400; f++) m.runFrame();
    assert.deepEqual([m.ram[WORLD], m.ram[PART]], [enough ? 1 : 0, 0]);
  }
});

test("the extra button jumps, and comes down with Down held", { skip: !rom }, () => {
  const m = new Genesis(rom!, { sound: true });
  const does: number[] = [];
  for (let f = 0; f < LIT + 320; f++) {
    const mask = f < LIT + 60 ? play(f) : f < LIT + 200 ? "" : "X";
    m.setButtons(0, mapButtons(m, buttonMask(mask)));
    m.runFrame();
    if (f >= LIT + 200 && does.at(-1) !== u16(m.ram, 0x848)) does.push(u16(m.ram, 0x848));
  }
  assert.ok(does.includes(3) && does.includes(9), "rises, then falls on what is below: " + does.join(" "));
});
