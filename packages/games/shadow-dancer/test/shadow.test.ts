import assert from "node:assert/strict";
import { test } from "node:test";
import { buttonMask } from "../../../machine/src/genesis.ts";
import { gameFor } from "../../index.ts";
import { decodeArtMap, recallArtPicture } from "../../shared/artmap.ts";
import { mapButtons } from "../buttons.ts";
import { lines } from "../companion/pagepanels.ts";
import { word } from "../map.ts";
import { observer, watch } from "../panels.ts";
import { before } from "../wideview.ts";
import { pair, play, rom } from "./play.ts";

const store = { get: async () => null, set: async () => {}, keys: async () => [] };

test("the cartridge is known, and one with other code keeps the console's picture and has no dog button", { skip: !rom }, () => {
  const { known, identity } = gameFor(rom!);
  assert.equal(known.game.id, "shadow-dancer");
  assert.equal(identity.support, "supported");
  const other = rom!.slice();
  other[0xb658] ^= 1;
  assert.equal(known.game.wideView!({ rom: other } as never).scene, "other layout");
  assert.equal(mapButtons({ rom: other } as never, buttonMask("X+B")), buttonMask("B"));
});

test("the console's picture stands in the middle, nearer an end of the stage at that end", () => {
  assert.equal(before(160, 1920, 800), 80);
  assert.equal(before(160, 1920, 0), 0);
  assert.equal(before(160, 1920, 1600), 160);
  // A room smaller than the picture stands in its middle.
  assert.equal(before(160, 400, 0), 40);
});

test("the first stage: the console's own part untouched, the sides show what comes into the picture, the hostages, and the dog on one press", {
  skip: !rom,
}, () => {
  const p = pair(rom!);
  const { vram, vsram } = p.wide.vdp;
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
  let hostages: string[] = [];
  let art = "";
  let sent = -1;
  let ready = -1;
  for (let f = 0; f < 3600; f++) {
    // One press of the dog's button soon after the start.
    let buttons = f >= 1516 && f < 1560 ? "" : play(f);
    if (f === 1516) buttons = "X";
    if (f >= 1516 && f < 1560) {
      const mask = mapButtons(p.wide, buttonMask(buttons));
      if (mask) sent = f;
      if (p.wide.ram[0x1397] === 9) ready = f;
      buttons = mask === buttonMask("B") ? "B" : "";
    }
    p.step(buttons);
    seen.afterFrame();
    if (f > 2 && p.renderer.outWidth !== width) {
      assert.ok(width === 0 || (dark && !lit()), "it changes size in the dark, frame " + f);
      width = p.renderer.outWidth;
    }
    dark = !lit();
    if (!p.renderer.mapDrawn) continue;
    beside += p.rules.extraCount;
    if (hostages.length === 0) {
      page.take(1, p.wide.ram, []);
      hostages = lines(page.views().at!).map((l) => l.text);
    }
    art ||= page.views().art;
    // The ground's cells beside the picture, by their place in the stage, against the chip's when they come in.
    // The game can be a frame late in sending a picture it has made: the chip's own scroll says which one is shown.
    const scroll = -word(vram, 0xf000 + 96 * 4);
    const near = p.rules.originX[0] - 160;
    const x = (near + ((scroll - near + 256) & 511) - 256 + 160) >> 3;
    const chip = (scroll & 511) >> 3;
    const top = (p.rules.originY[0] + ((vsram[0] - p.rules.scrollY[0] + 128) & 255) - 128) >> 3;
    for (let row = 1; row < 27; row++) {
      const y = top + row;
      for (const side of [-6, 45]) shown.set(x + side + "," + y, p.rules.tile(0, x + side, y));
      for (const inside of [2, 37]) {
        const was = shown.get(x + inside + "," + y);
        if (was === undefined) continue;
        met++;
        if (was !== word(vram, 0xc000 + (((vsram[0] >> 3) + row) & 31) * 128 + ((chip + inside) & 63) * 2)) wrong++;
      }
    }
  }
  assert.ok(met > 2000, met + " cells came into the picture");
  assert.equal(wrong, 0, wrong + " of " + met + " were not what the side had shown");
  assert.ok(beside > 500, beside + " pieces the game left out stood beside the picture");
  assert.ok(ready > 0 && sent > 1516 && sent < 1559, "one press held attack until the dog was ready, and let go: " + ready + ", " + sent);
  assert.deepEqual(hostages, ["1,000 points", "1,000 points", "Power up", "2,000 points", "1 UP, hidden"]);
  const map = decodeArtMap(recallArtPicture(art)!)!;
  assert.deepEqual([map.width, map.height], [1920, 224]);
});
