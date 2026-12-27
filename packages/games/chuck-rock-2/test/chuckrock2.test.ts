import assert from "node:assert/strict";
import { test } from "node:test";
import { gameFor } from "../../index.ts";
import { decodeArtMap, encodeArtMap, recallArtPicture, rememberArtPicture } from "../../shared/artmap.ts";
import { El, FakeEvent, installDom } from "../../shining-force-2/test/minidom.ts";
import { pagePanels } from "../companion/pagepanels.ts";
import { s16, word } from "../map.ts";
import { observer, watch } from "../panels.ts";
import { pair, play, rom } from "./play.ts";

const THINGS = 0x0cf0;
const LIST = 0x5a6e;

test("the cartridge is known, and another one with its serial gets no wide view", { skip: !rom }, () => {
  const { known, identity } = gameFor(rom!);
  assert.equal(known.game.id, "chuck-rock-2");
  assert.equal(identity.support, "supported");
  const other = rom!.slice();
  other[0x218a2] ^= 1;
  assert.notEqual(known.game.identify(other).support, "supported");
  assert.equal(known.game.wideView!({ rom: other } as never).scene, "other layout");
});

test("the dark cave's map is shown only after a tap, and the choice is kept", async () => {
  const held = new Map<string, Uint8Array>();
  const store = {
    get: async (k: string) => held.get(k) ?? null,
    set: async (k: string, v: Uint8Array) => void held.set(k, v),
    keys: async () => [...held.keys()],
  };
  const settled = (): Promise<void> => new Promise((done) => setImmediate(done));
  const page = observer(store);
  await settled();
  assert.equal(page.views().lit, false);
  page.act!({ lit: true });
  const next = observer(store);
  await settled();
  assert.equal(next.views().lit, true);
});

test("the page in the dark cave: a button first, the map after it, and the button again", () => {
  installDom();
  // A picture made by its size alone, as the map's band of rows is.
  Object.assign(globalThis, {
    ImageData: class {
      data: Uint8ClampedArray;
      constructor(width: number, height: number) {
        this.data = new Uint8ClampedArray(width * height * 4);
      }
    },
  });
  const art = "stage 4-2#test";
  rememberArtPicture(
    art,
    encodeArtMap({
      key: art,
      width: 2080,
      height: 1568,
      cellsX: 260,
      cellsY: 196,
      cram: new Uint16Array(64),
      tiles: new Uint8Array(64),
      tileCount: 1,
      grid: new Uint16Array(260 * 196),
      shadowHighlight: false,
    }),
  );
  const at = { world: 4, stage: 2, x: 200, y: 100, screenX: 40, screenY: 0, dark: true };
  const root = new El("div") as unknown as HTMLElement;
  const asked: unknown[] = [];
  const tools = { act: (a: unknown) => asked.push(a), redraw: () => {} } as never;
  const size = { width: 640, height: 480, mm: 6, theme: "clean" } as never;
  const draw = (lit: boolean, dark = true): void =>
    pagePanels.panels[0].draw(root, { at: { ...at, dark }, art, stored: false, lit }, size, tools);
  const has = (tag: string): boolean => root.querySelector(tag) !== null;
  draw(false);
  assert.deepEqual([has("canvas"), has("button")], [false, true]);
  (root.querySelector("button") as unknown as El).dispatchEvent(new FakeEvent("click") as never);
  assert.deepEqual(asked, [{ lit: true }]);
  draw(true);
  assert.deepEqual([has("canvas"), has("button")], [true, true]);
  draw(false);
  assert.deepEqual([has("canvas"), has("button")], [false, true]);
  draw(false, false);
  assert.deepEqual([has("canvas"), has("button")], [true, false]);
});

test("the first stage: the console's own part untouched, one size, what waits stands where the game starts it, and the map is drawn", {
  skip: !rom,
}, () => {
  const p = pair(rom!);
  const { ram } = p.wide;
  const page = observer({ get: async () => null, set: async () => {}, keys: async () => [] });
  const seen = watch(p.wide, {
    push: (kind, fields, data) => page.take(0, null, [{ frame: 0, kind, fields, data: Uint8Array.from(data ?? []) }]),
  });
  const lit = (): boolean => p.plain.renderer!.pixels.some((c) => (c & 0xffffff) !== 0);
  let [size, dark, drawn, started, moved, camera] = ["", true, 0, 0, 0, 0];
  let waiting = new Set<number>();
  const step = (buttons: string): void => {
    p.step(buttons);
    seen.afterFrame();
    const now = p.renderer.outWidth + "x" + p.renderer.outHeight;
    if (p.wide.frame > 3 && now !== size) assert.ok(size === "" || (dark && !lit()), "it grows in the dark, frame " + p.wide.frame);
    if (p.wide.frame > 3) size = now;
    dark = !lit();
    if (p.rules.scene !== "stage") return;
    assert.ok(p.renderer.mapDrawn, "the sides are drawn, frame " + p.wide.frame);
    drawn++;
    camera = Math.max(camera, word(ram, 0xb2c));
    // Something the stage's list held in the last picture and that has now been started.
    for (let at = THINGS, i = 0; i < 24; i++, at += 0xd6) {
      const from = word(ram, at + 0x68);
      if (word(ram, at) === 0 || !waiting.has(from) || ram[from + 6] === 0) continue;
      started++;
      const x = s16(word(ram, at + 4)) + (word(ram, 0xb2c) & 0xfff0) - word(ram, from);
      const y = s16(word(ram, at + 8)) + (word(ram, 0xb2a) & 0xfff0) - word(ram, from + 2);
      if (Math.abs(x) > 4 || Math.abs(y) > 8) moved++;
    }
    waiting = new Set();
    for (let at = LIST; word(ram, at) !== 0xffff && at < 0x5cc6; at += 8) if (ram[at + 6] === 0) waiting.add(at);
  };
  for (let f = 0; f < 3200; f++) step(play(f));
  assert.equal(size, "480x270");
  page.take(1, ram, []);
  const { at, art } = page.views();
  assert.deepEqual([at?.world, at?.stage], [1, 1]);
  assert.ok(at!.x > at!.screenX + 40 && at!.x < at!.screenX + 280 && at!.y > at!.screenY && at!.y < at!.screenY + 224, JSON.stringify(at));
  const map = decodeArtMap(recallArtPicture(art)!)!;
  assert.deepEqual([map.width, map.height], [3824, 448]);
  const saved = p.plain.snapshot();
  for (let f = 3200; f < 4200; f++) step(play(f));
  p.load(saved);
  waiting.clear();
  for (let f = 0; f < 60; f++) step("Right");
  assert.ok(drawn > 3000 && camera > 900, drawn + " pictures, as far as " + camera);
  assert.ok(started > 10, started + " creatures started");
  assert.equal(moved, 0, moved + " of " + started + " started elsewhere");
});
