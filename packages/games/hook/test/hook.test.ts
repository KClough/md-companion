import assert from "node:assert/strict";
import { test } from "node:test";
import { buttonMask, Genesis } from "../../../machine/src/genesis.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { fold } from "../../shared/foldedmap.ts";
import { decodeArtMap } from "../../shared/artmap.ts";
import { FLYING, mapButtons } from "../buttons.ts";
import { reach } from "../companion/layout.ts";
import { PLAYER_X } from "../level.ts";
import { carries, place, watch } from "../panels.ts";
import { before, wideView } from "../wideview.ts";
import { IN_LEVEL, play, rom } from "./play.ts";

test("the console's picture stands in the middle, and nearer an end of the room where the room ends", () => {
  assert.equal(before(480, 256, 0, 4096, 1000), 112);
  assert.equal(before(480, 256, 0, 4096, 30), 30);
  assert.equal(before(480, 256, 0, 4096, 3840), 224);
  assert.equal(before(480, 256, 768, 1024, 768), 112);
});

test("the frame round what flying reaches goes on in the next piece of a folded level", () => {
  const f = fold(4096, 768, 1200, 650);
  assert.ok(f.pieces > 1);
  const at = { level: 1, part: "", key: "", x: f.width - 10, y: 300, frames: 60, across: 100, down: 100, spots: [] };
  assert.deepEqual(
    reach(at, f, 4096, 768).map((b) => b.width),
    [110, 90],
  );
});

test("from power-on into the first level", { skip: !rom }, async (t) => {
  const plain = new Genesis(rom!, { sound: true, render: true });
  const wide = new Genesis(rom!, { sound: true, render: drawWide });
  const rules = wideView(wide);
  const renderer = wideRenderer(wide)!;
  rules.viewWidth = 480;
  rules.viewHeight = 270;
  // The status bar stays where the console has it, so that the whole middle compares.
  rules.panelsAtEdges = false;
  const pictures: Uint8Array[] = [];
  const watcher = watch(wide, { push: (kind, _fields, data) => void (kind === "art_map" && data && pictures.push(Uint8Array.from(data))) });
  let far = 0;
  const sizes = new Set<string>();
  for (let f = 0; f < IN_LEVEL + 1300; f++) {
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
    const lit = wide.vdp.cram.some((c) => c !== 0);
    if (f > IN_LEVEL && lit) sizes.add(`${renderer.outWidth} x ${renderer.outHeight}, ${renderer.mapDrawn}`);
    far = Math.max(far, renderer.map?.extraCount ?? 0);
  }
  await t.test("the picture keeps its size, with things outside the console's part", () => {
    assert.deepEqual([...sizes], ["480 x 270, true"]);
    assert.ok(far > 0);
  });
  await t.test("the map: the first level whole, its end and what lies about", () => {
    const at = place(rom!, wide.ram)!;
    assert.equal(at.level, 1);
    assert.deepEqual([...new Set(at.spots.map((s) => s.kind))].sort(), ["bell", "end", "lives", "points", "power"]);
    const last = decodeArtMap(pictures.at(-1)!)!;
    assert.deepEqual([last.width, last.height], [4096, 768]);
  });
});

test("C takes off in one press, and the flight goes as far as the page says", { skip: !rom }, () => {
  const m = new Genesis(rom!, { sound: true });
  const run = (frames: number, buttons: string): void => {
    for (let i = 0; i < frames; i++) {
      m.setButtons(0, mapButtons(m, buttonMask(buttons)));
      m.runFrame();
    }
  };
  for (let f = 0; f < IN_LEVEL + 30; f++) run(1, play(f));
  // As after a stay with Tinker Bell: made up.
  const word = (at: number): number => (m.ram[at] << 8) | m.ram[at + 1];
  m.ram[FLYING + 1] = 100;
  run(12, "C");
  assert.equal(m.ram[0x8aa3], 6, "flies");
  run(1, "C+Up+Right+X");
  const at = place(rom!, m.ram)!;
  const x = word(PLAYER_X);
  // The sword that comes with the run stops the flight, and its count, for a moment.
  for (let f = 0; f < 160 && word(FLYING) > 0; f++) run(1, "C+Up+Right+X");
  assert.equal(word(FLYING), 0);
  assert.ok(Math.abs(word(PLAYER_X) - x - at.across) <= 2, `${word(PLAYER_X) - x} and not ${at.across}`);
  assert.ok(carries(100, 0x100) > 180);
});
