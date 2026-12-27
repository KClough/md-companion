import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { test } from "node:test";
import { decodeArtMap, recallArtPicture, renderArtMapRgba } from "../../shared/artmap.ts";
import { encodePng } from "../../../machine/src/cli/png.ts";
import { observer, watch } from "../panels.ts";
import { buttonMask } from "../../../machine/src/genesis.ts";
import { play, power, rom } from "./play.ts";

const s16 = (v: number): number => (v << 16) >> 16;

test("the first stage: the map is the whole stage, and the player stands on it where the game has them", { skip: !rom }, () => {
  const m = power(60);
  const page = observer({ get: async () => null, set: async () => {}, keys: async () => [] });
  const seen = watch(m, {
    push: (kind, fields, data) => page.take(0, null, [{ frame: 0, kind, fields, data: Uint8Array.from(data ?? []) }]),
  });
  const run = (end: number): void => {
    while (m.frame < end) {
      m.setButtons(0, buttonMask(play(m.frame)));
      m.runFrame();
      seen.afterFrame();
    }
    page.take(m.frame, m.ram, []);
  };
  run(1000);
  const first = page.views().at!;
  run(1090);
  const { at, art } = page.views();
  const word = (a: number): number => (m.ram[a] << 8) | m.ram[a + 1];
  assert.deepEqual([at!.stage, at!.x, at!.y], [1, s16(word(0x152a)), s16(word(0x152e)) + 28]);
  assert.ok(at!.x > first.x && at!.x >= at!.screenX && at!.x < at!.screenX + 320, JSON.stringify([first, at]));
  const map = decodeArtMap(recallArtPicture(art)!)!;
  assert.deepEqual([map.width, map.height], [5120, 176]);
  // A still of the stretch round the player, the dot in red, to be looked at.
  const still = process.env.STILL;
  if (!still) return;
  const all = renderArtMapRgba(map);
  const width = 640;
  const rgba = new Uint8Array(width * map.height * 4);
  for (let y = 0; y < map.height; y++) rgba.set(all.subarray(y * map.width * 4, (y * map.width + width) * 4), y * width * 4);
  for (let y = at!.y - 3; y <= at!.y + 3; y++) for (let x = at!.x - 3; x <= at!.x + 3; x++) rgba.set([255, 0, 0, 255], (y * width + x) * 4);
  writeFileSync(still, encodePng({ width, height: map.height, rgba }));
  const screen = new Uint8Array(m.renderer!.pixels.buffer.slice(0));
  writeFileSync(
    still.replace(".png", "-screen.png"),
    encodePng({ width: m.renderer!.outWidth, height: m.renderer!.outHeight, rgba: screen }),
  );
});
