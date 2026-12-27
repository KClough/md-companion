import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { buttonMask, Genesis } from "../../../machine/src/genesis.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { decodeArtMap } from "../../shared/artmap.ts";
import { labels } from "../companion/labels.ts";
import { game } from "../module.ts";
import { watch } from "../panels.ts";
import { feared, inPlay, place, sameCode } from "../stage.ts";
import { before, wideView } from "../wideview.ts";

const found = findGames().find((g) => g.known.game.id === game.id && g.identity.support === "supported");
const rom = (found?.copies ?? []).map((c) => cartridgeImage(new Uint8Array(readFileSync(c.path)))).find(sameCode);

test("the picture leans away from an end of the stage, and names on the map do not cover each other", () => {
  assert.equal(before(320, 160, 1152, 400), 80);
  assert.equal(before(320, 160, 1152, -96), 0);
  assert.equal(before(320, 160, 1152, 832), 160);
  const mark = { x: 100, y: 100, text: "Key", width: 60, colour: "" };
  const [a, b] = labels([mark, { ...mark, text: "Life" }], 20, 400, 400, null);
  assert.ok(Math.abs(a.y - b.y) >= 19);
  assert.equal(labels([{ ...mark, x: 5 }], 20, 400, 400, null)[0].x, 33);
});

test("another cartridge keeps the console's picture", () => {
  assert.equal(game.wideView!({ rom: new Uint8Array(0x100000) } as never).scene, "other layout");
});

test("what to do next: Van Helsing, the weapon he shows, the exit; with the key and the book before him in one stage", {
  skip: !rom,
}, () => {
  const ram = new Uint8Array(0x10000);
  const put = (at: number, ...words: number[]) => words.forEach((w, i) => void ram.set([w >> 8, w & 255], at + i * 2));
  // The axes, there once he was found.
  put(0x308c, 1120, 800, 5, 0);
  put(0x9a6, 5);
  assert.deepEqual([place(rom!, ram)!.task, place(rom!, ram)!.things, feared(rom!, ram)], ["Find Van Helsing", [], 0]);
  put(0xaa0, 1);
  assert.deepEqual([place(rom!, ram)!.task, feared(rom!, ram)], ["Pick up the axes", 5]);
  put(0xa96, 5);
  assert.equal(place(rom!, ram)!.task, "Go to the exit");
  ram.fill(0);
  put(0x9aa, 12);
  put(0x308c, 1056, 864, 9, 1, 720, 736, 10, 1);
  assert.equal(place(rom!, ram)!.task, "Fetch the key");
  put(0xa92, 1);
  assert.equal(place(rom!, ram)!.task, "Take the key to the locked door");
  ram[0xd78 + 33 * 128 + 30] = 113;
  assert.equal(place(rom!, ram)!.task, "Fetch the book");
});

/** Through the titles and the book to the first stage, then right and back, with a jump and a blow now and then, and one pause. */
function play(f: number): string {
  if (f < 1386) return f % 126 >= 120 ? "Start" : "";
  const g = f - 1386;
  if (g < 120) return "";
  if ((g >= 700 && g < 706) || (g >= 800 && g < 806)) return "Start";
  return (g % 1000 > 800 ? "Left" : "Right") + (g % 90 < 24 ? "+B" : "") + (g % 50 < 6 ? "+A" : "");
}

test("from power-on into the first stage: the game and the console's picture untouched, one size, creatures in the sides, the map", {
  skip: !rom,
}, () => {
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
  let undrawn = 0;
  const changes: number[] = [];
  let opens = 0;
  let size = "";
  let dark = true;
  for (let f = 0; f < 3600; f++) {
    rules.beforeFrame();
    // A bigger picture has no limit of sprites on a line; the plain one is given none either.
    plain.renderer!.spriteLimit = renderer.outWidth === 320 && renderer.outHeight === 224;
    for (const m of [plain, wide]) {
      m.setButtons(0, buttonMask(play(f)));
      m.runFrame();
    }
    watcher.afterFrame();
    assert.equal(Buffer.compare(plain.ram, wide.ram), 0, "work RAM, frame " + f);
    const p = plain.renderer!;
    let lit = false;
    for (let y = 0; y < p.outHeight; y++) {
      const line = p.pixels.subarray(y * p.outWidth, (y + 1) * p.outWidth);
      const at = (y + renderer.top) * renderer.outWidth + renderer.left;
      const x = line.findIndex((c, i) => c !== renderer.pixels[at + i]);
      if (x >= 0) assert.fail(`the console's picture differs at ${x}, ${y}, frame ${f}`);
      lit ||= line.some((c) => (c & 0xffffff) !== 0);
    }
    const now = `${renderer.outWidth} x ${renderer.outHeight}`;
    if (now !== size && lit && !dark) changes.push(f);
    if (!opens && f > 1200 && inPlay(wide.ram)) opens = f;
    size = now;
    dark = !lit;
    if (f < 1700) continue;
    if (!renderer.mapDrawn) undrawn++;
    far = Math.max(far, rules.extraCount);
  }
  assert.equal(size, "480 x 270");
  assert.deepEqual(changes, [opens + 1], "it changes size in the dark, and once as the book has opened into the stage");
  assert.equal(undrawn, 0, "the sides are drawn in every frame of the stage");
  assert.ok(far > 10, far + " pieces beside the picture");
  const last = decodeArtMap(pictures.at(-1)!)!;
  assert.deepEqual([pictures.length, last.width, last.height], [1, 1152, 352]);
});
