import assert from "node:assert/strict";
import { test } from "node:test";
import { decodeArtMap, recallArtPicture } from "../../shared/artmap.ts";
import { u16 } from "../../shared/bytes.ts";
import { bounds } from "../wideview.ts";
import { watch } from "../map.ts";
import { pagePanels } from "../status.ts";
import { inRoom, releases, run } from "./twin.ts";

const release = releases()[0];

test("the first room: the map has the room's size and Mickey is where the game has him", { skip: !release }, async () => {
  const m = inRoom(release, 1);
  const page = await pagePanels.observe!({ store: { get: async () => null, set: async () => {}, keys: async () => [] } } as never);
  const seen = watch(m, {
    push: (kind, fields, data) => page.take(0, null, [{ frame: 0, kind, fields, data: Uint8Array.from(data ?? []) }]),
  });
  const look = () => {
    page.take(m.frame, m.ram, []);
    return page.views();
  };
  const step = (frames: number, buttons = ""): void => {
    for (let i = 0; i < frames; i++) {
      run(m, 1, buttons);
      seen.afterFrame();
    }
  };
  step(120);
  const first = look();
  assert.ok(first.at && first.art, JSON.stringify(first));
  const [minX, maxX, minY, maxY] = bounds(m.ram, 0);
  const map = decodeArtMap(recallArtPicture(first.art)!)!;
  assert.deepEqual([map.width, map.height], [maxX + 320 - minX, maxY + 224 - minY]);
  step(150, "Right");
  const { at, art } = look();
  assert.equal(art, first.art, "one picture for the room");
  assert.equal(at!.x, u16(m.ram, 0xdc10) - minX);
  assert.ok(at!.x > first.at!.x, "the dot moves");
  assert.ok(at!.x > at!.screenX && at!.x < at!.screenX + 320 && at!.y > at!.screenY && at!.y < at!.screenY + 192, JSON.stringify(at));
});
