import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { decodeArtMap, recallArtPicture } from "../../shared/artmap.ts";
import { u16 } from "../../shared/bytes.ts";
import { observer, watch } from "../map.ts";
import { wideView } from "../wideview.ts";
import { box } from "../bot/play.ts";

const file = findGames().find((g) => g.known.game.id === "x-men-2" && g.identity.support === "supported")?.path;

test("Siberia: the map shows the whole part, and pieces enter the wide picture with the predicted art", {
  skip: !file,
  timeout: 90000,
}, async (t) => {
  const rom = cartridgeImage(new Uint8Array(readFileSync(file!)));
  const m = new Genesis(rom, { sound: true, render: drawWide });
  const view = wideView(m);
  view.viewWidth = 560;
  view.viewHeight = 280;
  const panels = await observer({ get: async () => null, set: async () => {}, keys: async () => [] }, rom);
  const tracker = watch(m, {
    push(kind, fields, data) {
      panels.take(m.frame, null, [{ frame: m.frame, kind, fields, data: Uint8Array.from(data ?? []) }]);
    },
  });
  for (let i = 0; i < 200; i++) m.runFrame();
  function observe() {
    tracker.afterFrame();
    panels.take(m.frame, m.ram, []);
    return panels.views().at!;
  }
  const start = observe();
  const predicted = new Map<string, Uint8Array>();
  const matched = new Set<string>();
  const { vram, reg } = m.vdp;
  function tiles(size: number, attr: number) {
    const from = (attr & 2047) * 32;
    return vram.slice(from, from + ((size & 3) + 1) * ((size >> 2) + 1) * 32);
  }
  // The opening stretch of route step 2, attacking for two frames in 32.
  for (let f = 0; f < 430; f++) {
    m.setButtons(0, buttonMask(f % 32 < 2 ? "Right+B" : "Right"));
    view.beforeFrame();
    m.runFrame();
    observe();
    if (!wideRenderer(m)!.mapDrawn) continue;
    const key = (x: number, y: number, size: number, attr: number) => [x + view.originX[1], y + view.originY[1], size, attr & 65535].join();
    for (let k = 0; k < view.extraCount * 4; k += 4) {
      const [x, y, size, attr] = view.extraEntry.subarray(k, k + 4);
      assert.ok(x >= 320 || x + ((size >> 2) + 1) * 8 <= 0);
      if (x >= 320 && x < 440) predicted.set(key(x, y, size, attr), tiles(size, attr));
    }
    const table = (reg[5] & 126) << 9;
    let index = 0;
    for (let i = 0; i < 80; i++) {
      const p = table + index * 8;
      const x = (u16(vram, p + 6) & 511) - 128;
      const y = (u16(vram, p) & 511) - 128;
      const size = vram[p + 2],
        attr = u16(vram, p + 4);
      const id = key(x, y, size, attr);
      const expected = predicted.get(id);
      if (x >= 0 && x < 320 && y >= 0 && y < 224 && expected) {
        assert.deepEqual(tiles(size, attr), expected, id);
        if (expected.some(Boolean)) matched.add(id);
      }
      index = vram[p + 3] & 127;
      if (!index) break;
    }
  }
  t.diagnostic(matched.size + " distinct pieces checked against the chip");
  assert.ok(matched.size > 0, "a piece in the right margin must enter the console picture");
  // The map: the whole part, in its real colours, with what lies about in it and the hero where the game has them.
  const { at, art, marks } = panels.views();
  const map = decodeArtMap(recallArtPicture(art)!)!;
  assert.deepEqual([map.width, map.height], [8320, 832]);
  assert.equal(at!.stage, "Siberia");
  assert.equal(at!.x, (box(m.ram).left + box(m.ram).right) >> 1);
  assert.ok(at!.x > start.x);
  assert.deepEqual(
    marks.filter((k) => k.kind === "way").map((k) => k.x),
    [8304],
  );
  assert.equal(marks.filter((k) => k.kind === "health").length, 6);
  assert.equal(panels.views().shown.marks, false, "the marks wait for a tap");
});
