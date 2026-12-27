import assert from "node:assert/strict";
import { test } from "node:test";
import { buttonMask, Genesis } from "../../../machine/src/genesis.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { decodeArtMap } from "../../shared/artmap.ts";
import { fold, foldedSize, foldPoint } from "../../shared/foldedmap.ts";
import { mapButtons } from "../buttons.ts";
import { count } from "../companion/layout.ts";
import { PLAYER_X } from "../level.ts";
import { place, watch } from "../panels.ts";
import { before, wideView } from "../wideview.ts";
import { play, rom } from "./play.ts";

test("the console's picture stands in the middle, and nearer an end of the level where the level ends", () => {
  assert.equal(before(480, 320, 4096, 1000), 80);
  assert.equal(before(480, 320, 4096, 30), 30);
  assert.equal(before(480, 320, 4096, 3776), 160);
  assert.equal(before(270, 224, 256, 32), 39);
});

test("a long level goes on in the next row and a tall one in the next column", () => {
  const long = fold(8192, 512, 1280, 780);
  assert.ok(long.pieces >= 3 && !long.columns);
  assert.deepEqual(foldPoint(long, long.width + 10, 50), { x: 10, y: long.height + long.gap + 50 });
  const tall = fold(1024, 4096, 1280, 780);
  assert.ok(tall.pieces >= 2 && tall.columns);
  assert.ok(foldedSize(tall)[1] < 4096);
  assert.equal(fold(2048, 2048, 1280, 780).pieces, 1);
});

test("from power-on into the first level", { skip: !rom }, async (t) => {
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
  let atDoors: ReturnType<typeof place> = null;
  for (let f = 0; f < 3400; f++) {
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
    if (f > 1300 && lit) sizes.add(`${renderer.outWidth} x ${renderer.outHeight}, ${renderer.mapDrawn}`);
    far = Math.max(far, renderer.map?.extraCount ?? 0);
    if (f === 1280) atDoors = place(rom!, wide.ram);
  }
  await t.test("the picture keeps its size, with things outside the console's part", () => {
    assert.deepEqual([...sizes], ["480 x 270, true"]);
    assert.ok(far > 0);
  });
  await t.test("the doors of the factory: the first two are open, the rest shut", () => {
    assert.equal(atDoors!.doors.length, 14);
    assert.deepEqual(
      atDoors!.doors.filter((d) => d.is !== "shut").map((d) => `${d.mark} ${d.name} ${d.is}`),
      ["1 Sports open", "2 Teddy bears open"],
    );
  });
  await t.test("the first level: its picture, two penguins and the exit that waits for them", () => {
    const at = place(rom!, wide.ram)!;
    assert.equal(at.level, 1);
    assert.equal(count(at), "2 penguins to free");
    assert.deepEqual(at.spots.map((s) => s.kind).sort(), ["on", "out", "penguin", "penguin"]);
    assert.equal(at.spots.find((s) => s.kind === "on")!.waits, true);
    const last = decodeArtMap(pictures.at(-1)!)!;
    assert.deepEqual([last.width, last.height], [4096, 256]);
  });
});

test("the right stick looks round and X stretches, only where the game takes them so", { skip: !rom }, () => {
  const m = new Genesis(rom!, { sound: false });
  const run = (frames: number, buttons: string, stick = { x: 0, y: 0, rightX: 0, rightY: 0 }): void => {
    for (let i = 0; i < frames; i++) {
      m.setButtons(0, mapButtons(m, buttonMask(buttons), stick));
      m.runFrame();
    }
  };
  for (let f = 0; f < 1290; f++) run(1, play(f));
  run(80, "Right");
  run(90, "");
  const x = (m.ram[PLAYER_X] << 8) | m.ram[PLAYER_X + 1];
  const camera = (m.ram[0x8f6a] << 8) | m.ram[0x8f6b];
  run(60, "", { x: 0, y: 0, rightX: 1, rightY: 0 });
  assert.ok(((m.ram[0x8f6a] << 8) | m.ram[0x8f6b]) > camera + 30, "the picture has moved to the right");
  assert.equal((m.ram[PLAYER_X] << 8) | m.ram[PLAYER_X + 1], x, "and the player has not");
  run(200, "");
  run(40, "X");
  assert.ok(((m.ram[0xb434] << 8) | m.ram[0xb435]) > 20, "stretched");
  assert.equal(mapButtons(m, buttonMask("Right"), { x: 1, y: 0, rightX: 0, rightY: 1 }), buttonMask("Right"));
});
