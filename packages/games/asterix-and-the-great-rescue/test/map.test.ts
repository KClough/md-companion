import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { buttonMask, Genesis } from "../../../machine/src/genesis.ts";
import { decodeArtMap, recallArtPicture } from "../../shared/artmap.ts";
import { u16 } from "../../shared/bytes.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { observer, watch } from "../map.ts";
import { game } from "../module.ts";

const copies = findGames()
  .filter((g) => g.known.game.id === game.id)
  .flatMap((g) => g.copies ?? []);
const path = copies.find((c) => c.identity.support === "supported" && c.identity.version !== "Europe (dump)")?.path;

test("first stage, scripted presses: the map is the room's size and the player is marked where the game draws them", {
  skip: !path,
}, () => {
  const g = new Genesis(cartridgeImage(new Uint8Array(readFileSync(path!))), { version: 0xa0, sound: true });
  const page = observer({ get: async () => null, set: async () => {}, keys: async () => [] });
  const seen = watch(g, {
    push: (kind, fields, data) => page.take(0, null, [{ frame: 0, kind, fields, data: Uint8Array.from(data ?? []) }]),
  });
  const run = (frames: number, buttons = "") => {
    g.setButtons(0, buttonMask(buttons));
    for (let i = 0; i < frames; i++) {
      g.runFrame();
      seen.afterFrame();
    }
  };
  run(240);
  for (let k = 0; k < 20; k++) {
    run(4, "Start");
    run(150);
    if (u16(g.ram, 0xabb8) && u16(g.ram, 0xabae)) break;
  }
  run(150);
  run(90, "Right");
  run(60);
  page.take(1, g.ram, []);
  const { at, art, status } = page.views();
  assert.ok(at && status && art, JSON.stringify({ at, art }));
  const map = decodeArtMap(recallArtPicture(art)!)!;
  assert.deepEqual([map.width, map.height], [1648, 224]);
  // The player's first piece is the chip's entry after the 17 of the display, 32 pixels wide.
  const table = (g.vdp.reg[5] & 0x7e) << 9;
  let n = 0;
  for (let i = 0; i < 17; i++) n = g.vdp.vram[table + n * 8 + 3] & 127;
  const left = (u16(g.vdp.vram, table + n * 8 + 6) & 511) - 128;
  const top = (u16(g.vdp.vram, table + n * 8) & 511) - 128;
  const [x, y] = [at.x - at.screenX, at.y - at.screenY];
  assert.ok(x >= left && x <= left + 32 && y >= top && y <= top + 56, JSON.stringify({ x, y, left, top, at }));
});
