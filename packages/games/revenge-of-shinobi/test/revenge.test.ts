import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { gameFor } from "../../index.ts";
import { decodeArtMap, recallArtPicture } from "../../shared/artmap.ts";
import { colour, numbers } from "../companion/pagepanels.ts";
import { word } from "../map.ts";
import { sameCode } from "../sprites.ts";
import { doors, inView, LEAD_KEY, observer, watch } from "../panels.ts";
import { before } from "../wideview.ts";
import { copies, pair, play, rom } from "./play.ts";

test("the cartridge is known, and one with other code gets no wide view", { skip: !rom }, () => {
  const { known, identity } = gameFor(rom!);
  assert.equal(known.game.id, "revenge-of-shinobi");
  assert.equal(identity.support, "supported");
  const other = rom!.slice();
  other[0x7ae0] ^= 1;
  assert.equal(known.game.wideView!({ rom: other } as never).scene, "other layout");
  assert.deepEqual(doors(other), []);
});

test("each checked revision has the code the widescreen follows", { skip: !rom }, () => {
  for (const c of copies) assert.ok(sameCode(new Uint8Array(readFileSync(c.path))), c.version);
});

test("the console's picture stands in the middle, nearer an end of the stage at that end", () => {
  assert.equal(before(160, 3072, 1000), 80);
  // One pixel is left on the short side: the status bar's two parts need both sides.
  assert.equal(before(160, 3072, 0), 1);
  assert.equal(before(160, 3072, 2752), 159);
  // A room smaller than the picture stands in its middle.
  assert.equal(before(214, 512, 0), 11);
});

test("the last maze's doors: where they are, where they lead, and one way out", { skip: !rom }, () => {
  const all = doors(rom!);
  assert.equal(all.length, 28);
  for (const d of all)
    for (const [x, y] of [
      [d.x, d.y],
      [d.toX, d.toY],
    ])
      assert.ok(x > 0 && x < 2560 && y > 0 && y < 1536);
  assert.equal(all.filter((d) => d.out).length, 1);
  const place = { stage: 22, x: 232, y: 208, screenX: 700, screenY: 48 };
  assert.deepEqual(
    inView(all, place).map((d) => [d.toX, d.toY]),
    [
      [2392, 496],
      [328, 1120],
    ],
  );
  // Numbers only where two doors above each other have room for theirs.
  assert.equal(numbers(all, 0.2, 16).length, 0);
  assert.equal(numbers(all, 0.4, 16).length, 56);
});

test("where the doors lead stays hidden until the player asks, and the choice is kept", { skip: !rom }, async () => {
  const held = new Map<string, Uint8Array>();
  const store = {
    get: async (k: string) => held.get(k) ?? null,
    set: async (k: string, v: Uint8Array) => void held.set(k, v),
    keys: async () => [],
  };
  const settled = (): Promise<void> => new Promise((done) => setImmediate(done));
  const page = observer(rom!, store);
  await settled();
  assert.equal(page.views().lead, false);
  // Nothing tells the way out from the others.
  assert.equal(new Set(doors(rom!).map((d) => colour(d, false))).size, 1);
  page.act!({ lead: true });
  assert.equal(page.views().lead, true);
  assert.deepEqual([...held.get(LEAD_KEY)!], [1]);
  const next = observer(rom!, store);
  await settled();
  assert.equal(next.views().lead, true);
  next.act!({ lead: false });
  assert.equal(next.views().lead, false);
  assert.deepEqual([...held.get(LEAD_KEY)!], [0]);
});

test("the first stage: the console's own part untouched, the sides show what comes into the picture, and the map is drawn", {
  skip: !rom,
}, () => {
  const p = pair(rom!);
  const { vram, vsram, reg } = p.wide.vdp;
  const store = { get: async () => null, set: async () => {}, keys: async () => [] };
  const page = observer(rom!, store);
  const seen = watch(p.wide, {
    push: (kind, fields, data) => page.take(0, null, [{ frame: 0, kind, fields, data: Uint8Array.from(data ?? []) }]),
  });
  const lit = (): boolean => p.plain.renderer!.pixels.some((c) => (c & 0xffffff) !== 0);
  const shown = new Map<string, number>();
  let width = 0;
  let dark = true;
  let met = 0;
  let wrong = 0;
  let beside = 0;
  for (let f = 0; f < 3700; f++) {
    p.step(play(f));
    seen.afterFrame();
    if (f > 2 && p.renderer.outWidth !== width) {
      assert.ok(width === 0 || (dark && !lit()), "it grows in the dark, frame " + f);
      width = p.renderer.outWidth;
    }
    dark = !lit();
    if (!p.renderer.mapDrawn) continue;
    beside += p.rules.extraCount;
    if (f % 2) continue;
    // The ground's cells beside the picture, by their place in the stage, against the chip's when they come in.
    const h = word(vram, ((reg[13] & 63) << 10) + 96 * 4);
    const first = (((-h + 256) & 511) - 256) >> 3;
    const column = first + p.rules.columnsPast;
    for (let row = 4; row < 28; row++) {
      const y = (vsram[0] >> 3) + row;
      for (const side of [-6, 45]) shown.set(column + side + "," + y, p.rules.tile(0, first + side, y));
      for (const inside of [2, 37]) {
        const was = shown.get(column + inside + "," + y);
        if (was === undefined) continue;
        met++;
        if (was !== word(vram, ((reg[2] & 0x38) << 10) + (y & 31) * 128 + ((first + inside) & 63) * 2)) wrong++;
      }
    }
  }
  assert.equal(width, 480);
  assert.ok(met > 2000, met + " cells came into the picture");
  assert.ok(beside > 500, beside + " pieces the game left out stood beside the picture");
  assert.equal(wrong, 0, wrong + " of " + met + " were not what the side had shown");
  page.take(1, p.wide.ram, []);
  const view = page.views();
  assert.equal(view.at?.stage, 0);
  assert.notEqual(view.art, "");
  const map = decodeArtMap(recallArtPicture(view.art)!)!;
  assert.deepEqual([map.width, map.height], [3072, 256]);
  assert.deepEqual(view.doors, []);
});
