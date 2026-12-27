import assert from "node:assert/strict";
import { test } from "node:test";
import { buttonMask, Genesis } from "../../../machine/src/genesis.ts";
import { decodeArtMap, recallArtPicture } from "../../shared/artmap.ts";
import { word } from "../map.ts";
import { observer, watch } from "../panels.ts";
import { play, rom } from "./play.ts";

test("first stage, scripted presses: the map is the stage's size and Chuck is marked where the game draws him", { skip: !rom }, () => {
  const g = new Genesis(rom!, { version: 0xe0, sound: true });
  const page = observer({ get: async () => null, set: async () => {}, keys: async () => [] });
  const seen = watch(g, {
    push: (kind, fields, data) => page.take(0, null, [{ frame: 0, kind, fields, data: Uint8Array.from(data ?? []) }]),
  });
  for (let f = 0; f < 1200; f++) {
    g.setButtons(0, buttonMask(play(f)));
    g.runFrame();
    seen.afterFrame();
  }
  page.take(1, g.ram, []);
  const { at, art } = page.views();
  assert.ok(at && art, JSON.stringify({ at, art }));
  const map = decodeArtMap(recallArtPicture(art)!)!;
  assert.equal(map.height, 576);
  assert.ok(map.width > 1000 && map.width <= 5344, String(map.width));
  // Chuck's two pieces are the chip's entries 11 and 12, 32 pixels wide, one over the other.
  const table = (g.vdp.reg[5] & 0x7e) << 9;
  const left = (word(g.vdp.vram, table + 11 * 8 + 6) & 511) - 128;
  const top = (word(g.vdp.vram, table + 11 * 8) & 511) - 128;
  const [x, y] = [at.x - at.screenX, at.y - at.screenY];
  assert.ok(x >= left && x <= left + 32 && y >= top && y <= top + 64, JSON.stringify({ x, y, left, top, at }));
});
