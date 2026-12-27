import assert from "node:assert/strict";
import { test } from "node:test";
import { buttonMask } from "../../../machine/src/genesis.ts";
import { gameFor } from "../../index.ts";
import { decodeArtMap, recallArtPicture } from "../../shared/artmap.ts";
import { u16 } from "../../shared/bytes.ts";
import { mapButtons } from "../buttons.ts";
import { levelName, observer, shop, watch } from "../panels.ts";
import { pair, play, rom, STARTS } from "./play.ts";

const PLAYER = 0x1b1e;

test("the cartridge is known, and another one with its serial gets no wide view", { skip: !rom }, () => {
  const { known, identity } = gameFor(rom!);
  assert.equal(known.game.id, "bubsy-2");
  assert.equal(identity.support, "supported");
  const other = rom!.slice();
  other[0xdfc8] ^= 1;
  assert.notEqual(known.game.identify(other).support, "supported");
  assert.equal(known.game.wideView!({ rom: other } as never).scene, "other layout");
});

test("the stick looks and fires only while Bubsy stands, and the shoulder gives the chord once", { skip: !rom }, () => {
  const ram = new Uint8Array(0x10000);
  const m = { ram, rom: rom! };
  const push = (rightX: number, rightY: number, held = ""): number => mapButtons(m, buttonMask(held), { x: 0, y: 0, rightX, rightY });
  const put = (at: number, v: number): void => {
    ram[at] = v >> 8;
    ram[at + 1] = v & 0xff;
  };
  put(0x3c8, 0x20);
  put(0x3ca, 0x22);
  assert.equal(push(0, -1), 0, "not outside a level");
  put(0x396, 8);
  assert.equal(push(0, -1), buttonMask("Up"));
  assert.equal(push(0, 1), buttonMask("Down"));
  assert.equal(push(1, 0), 0, "nothing in hand");
  put(0x41c, 1);
  put(0x434, 2);
  assert.equal(push(1, 0), buttonMask("C"));
  assert.equal(push(-1, 0), buttonMask("Left"), "he turns first");
  assert.equal(push(1, 0, "Right"), buttonMask("Right"), "a run is left alone");
  ram[PLAYER + 0x52] = 3;
  assert.equal(push(0, 1), 0, "in the air");
  const held = [1, 2, 3, 4, 5].map(() => push(0, 0, "X"));
  assert.deepEqual(held, [buttonMask("C+Down"), buttonMask("C+Down"), buttonMask("C+Down"), 0, 0]);
  put(0x396, 10);
  assert.equal(push(1, 0), buttonMask("A"));
  assert.equal(push(-1, 0), 0, "not backwards");
  assert.equal(push(0, 1), buttonMask("B"));
});

test("the shop's prices and the levels' names are the cartridge's", { skip: !rom }, () => {
  const ram = new Uint8Array(0x10000);
  ram[0x417] = 31;
  ram[0x43b] = 98;
  const { cards, offers } = shop(rom!, ram, 0);
  assert.equal(cards, 31);
  assert.deepEqual(
    offers.map((o) => [o.cost, o.can]),
    [
      [1, 31],
      [25, 1],
      [10, 3],
      [5, 1],
      [25, 1],
    ],
  );
  assert.equal(levelName(rom!, 8, 0), "King of De-Nile");
  assert.equal(levelName(rom!, 11, 5), "Mars Needs Bobcats");
});

test("the hall and the first level: the console's own part untouched, one size, and the map with what is there", { skip: !rom }, () => {
  const p = pair(rom!);
  const { ram } = p.wide;
  const page = observer(rom!, { get: async () => null, set: async () => {}, keys: async () => [] });
  const seen = watch(p.wide, {
    push: (kind, fields, data) => page.take(0, null, [{ frame: 0, kind, fields, data: Uint8Array.from(data ?? []) }]),
  });
  const lit = (): boolean => p.plain.renderer!.pixels.some((c) => (c & 0xffffff) !== 0);
  let [size, dark, hall, level, farthest, past] = ["", true, 0, 0, 0, 0];
  for (let f = 0; f < STARTS + 1100; f++) {
    p.step(play(f));
    seen.afterFrame();
    const now = p.renderer.outWidth + "x" + p.renderer.outHeight;
    if (f > 3 && size !== "" && now !== size) assert.ok(dark || !lit(), "the size changes in the dark, frame " + p.wide.frame);
    if (f > 3) size = now;
    dark = !lit();
    if (p.rules.scene !== "level" || dark) continue;
    assert.ok(p.renderer.mapDrawn, "the sides are drawn, frame " + p.wide.frame);
    if (u16(ram, 0x396) === 6) hall++;
    else level++;
    past += p.rules.extraCount;
    farthest = Math.max(farthest, u16(ram, 0x31f6));
  }
  assert.ok(hall > 300 && level > 1000 && farthest > 1000 && past > 1000, JSON.stringify({ hall, level, farthest, past }));
  page.take(1, ram, []);
  const { at, art } = page.views();
  const map = decodeArtMap(recallArtPicture(art)!)!;
  // The store of blocks under the level is not in the picture.
  assert.deepEqual([at!.name, map.width, map.height], ["King of De-Nile", 5120, 1664]);
  assert.ok(at!.orbs.length > 200 && at!.orbs.every((v, i) => i % 2 === 0 || v < map.height + 64));
  assert.equal(at!.spots.filter((s) => s.kind === "out").length, 1);
  assert.ok(at!.x > farthest - 1500 && at!.x < 5120);
});
