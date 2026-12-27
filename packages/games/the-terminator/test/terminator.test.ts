import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { buttonMask, Genesis } from "../../../machine/src/genesis.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { gameFor } from "../../index.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { decodeArtMap, recallArtPicture } from "../../shared/artmap.ts";
import { mapButtons } from "../buttons.ts";
import { marks } from "../companion/pagepanels.ts";
import { game } from "../module.ts";
import { observer, watch } from "../panels.ts";
import { place } from "../stage.ts";
import { before, wideView } from "../wideview.ts";

const found = findGames().find((g) => g.known.game.id === game.id && g.identity.support === "supported");
const rom = found && cartridgeImage(new Uint8Array(readFileSync(found.path)));
const store = { get: async () => null, set: async () => {}, keys: async () => [] };

test("the cartridge is known; one with other code keeps the console's picture and has no second fire button", { skip: !rom }, () => {
  const { known, identity } = gameFor(rom!);
  assert.equal(known.game.id, "the-terminator");
  assert.equal(identity.support, "supported");
  const other = rom!.slice();
  other[0xfa186] ^= 1;
  assert.equal(game.wideView!({ rom: other } as never).scene, "other layout");
  assert.equal(mapButtons({ rom: other } as never, buttonMask("X+C")), buttonMask("C"));
});

test("the picture stays inside the stage, and a stage smaller than it stands in the middle", () => {
  assert.equal(before(320, 160, 3584, 1000), 80);
  assert.equal(before(320, 160, 3584, 0), 0);
  assert.equal(before(320, 160, 3584, 3264), 160);
  assert.equal(before(320, 160, 400, 0), 40);
});

test("the goal is the generator until it is blown up, then the lab, and is marked only when asked for", () => {
  const ram = new Uint8Array(0x10000);
  assert.equal(place(ram)!.goal.what, "Blow up the generator");
  ram[0xff29] = 0xff;
  const at = place(ram)!;
  assert.equal(at.goal.what, "Go to the lab");
  assert.deepEqual([marks(at, false).length, marks(at, true).map((m) => m.text)], [1, ["Gun", "Grenades", "Grenades", "Goal", ""]]);
  // The other stages lay out neither.
  ram[0xfe2c] = 1;
  assert.deepEqual(place(ram)!.supplies, []);
});

/** Past the story to the first stage, then right, shooting and jumping, now and then back, and one pause. */
function play(f: number, start: number): string {
  if (!start) return f > 200 && f % 100 < 6 ? "Start" : "";
  const g = f - start;
  if ((g >= 700 && g < 706) || (g >= 900 && g < 906)) return "Start";
  if (g < 60 || (g > 690 && g < 960)) return "";
  return (g % 900 > 780 ? "Left" : "Right") + (g % 90 < 24 ? "+C" : "") + (g % 30 < 5 ? "+X" : "");
}

test("the first stage: the game and the console's own part untouched, one size, people in the sides, the map", { skip: !rom }, () => {
  // The European console.
  const plain = new Genesis(rom!, { version: 0xe0, sound: true, render: true });
  const wide = new Genesis(rom!, { version: 0xe0, sound: true, render: drawWide });
  const rules = wideView(wide);
  const renderer = wideRenderer(wide)!;
  rules.viewWidth = 480;
  rules.viewHeight = 270;
  // The status display stays where the console has it, so that the whole middle compares.
  rules.panelsAtEdges = false;
  const page = observer(store);
  const seen = watch(wide, {
    push: (kind, fields, data) => page.take(0, null, [{ frame: 0, kind, fields, data: Uint8Array.from(data ?? []) }]),
  });
  let start = 0;
  let width = 0;
  let dark = true;
  let beside = 0;
  let art = "";
  let frames = 0;
  for (let f = 0; f < 2600; f++) {
    if (!start && f > 600 && rules.scene === "stage") start = f;
    const mask = buttonMask(play(f, start));
    rules.beforeFrame();
    // A bigger picture has no limit of sprites on a line; the plain one is given none either.
    plain.renderer!.spriteLimit = renderer.outWidth === 320;
    for (const m of [plain, wide]) {
      m.setButtons(0, mapButtons(m, mask));
      m.runFrame();
    }
    assert.equal(Buffer.compare(plain.ram, wide.ram), 0, "work RAM, frame " + f);
    const p = plain.renderer!;
    let lit = false;
    for (let y = 0; y < p.outHeight; y++)
      for (let x = 0; x < p.outWidth; x++) {
        const pixel = p.pixels[y * p.outWidth + x];
        lit ||= (pixel & 0xffffff) !== 0;
        if (pixel !== renderer.pixels[(y + renderer.top) * renderer.outWidth + renderer.left + x])
          assert.fail("the console's picture differs at " + [f, x, y]);
      }
    if (f > 2 && renderer.outWidth !== width) {
      assert.ok(width === 0 || dark || !lit, "it changes size in the dark, frame " + f);
      width = renderer.outWidth;
    }
    dark = !lit;
    seen.afterFrame();
    page.take(f, wide.ram, []);
    art ||= page.views().art;
    if (renderer.outWidth !== 480) continue;
    frames++;
    beside += rules.extraCount;
  }
  assert.ok(frames > 1500, frames + " frames of the stage");
  assert.ok(beside > 1000, beside + " pieces the game left out stood round the picture");
  assert.ok(wide.ram[0xff20] > 0, "grenades were picked up");
  const map = decodeArtMap(recallArtPicture(art)!)!;
  assert.deepEqual([map.width, map.height], [3584, 512]);
});
