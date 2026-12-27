import assert from "node:assert/strict";
import { test } from "node:test";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { drawWide } from "../../../wideview/render.ts";
import { gameFor } from "../../index.ts";
import { decodeArtMap, recallArtPicture } from "../../shared/artmap.ts";
import { pagePanels, words } from "../companion/pagepanels.ts";
import { match, type Hand } from "../hands.ts";
import { word } from "../map.ts";
import { observer, TELL_KEY, watch } from "../panels.ts";
import { before, wideView } from "../wideview.ts";
import { gambler, pair, play, rom } from "./play.ts";

test("the cartridge is known, and one with other code gets no wide view", { skip: !rom }, () => {
  const { known, identity } = gameFor(rom!);
  assert.equal(known.game.id, "alex-kidd-enchanted-castle");
  assert.equal(identity.support, "supported");
  const other = rom!.slice();
  other[0x3943] ^= 1;
  assert.equal(known.game.wideView!({ rom: other } as never).scene, "other layout");
});

test("the console's picture stands in the middle, nearer an end of the stage at that end", () => {
  assert.equal(before(160, 1536, 600), 80);
  assert.equal(before(160, 1536, 0), 0);
  assert.equal(before(160, 1536, 1216), 160);
});

test("the winning hand stays hidden until the player asks, and the choice is kept", async () => {
  const held = new Map<string, Uint8Array>();
  const store = {
    get: async (k: string) => held.get(k) ?? null,
    set: async (k: string, v: Uint8Array) => void held.set(k, v),
    keys: async () => [],
  };
  const settled = (): Promise<void> => new Promise((done) => setImmediate(done));
  const page = observer(new Uint8Array(0x40000), store);
  await settled();
  assert.equal(page.views().tell, false);
  page.act!({ tell: true });
  assert.deepEqual([...held.get(TELL_KEY)!], [1]);
  const next = observer(new Uint8Array(0x40000), store);
  await settled();
  assert.equal(next.views().tell, true);
  const now = { other: "rock" as Hand, shown: false, house: true };
  assert.equal(words({ match: { ...now, other: null }, tell: false }).hand, "");
  assert.equal(words({ match: now, tell: true }).hand, "paper");
});

for (const early of [false, true])
  test("the first gambling house: the hand told while the player chooses is the hand shown" + (early ? ", after an early press too" : ""), {
    skip: !rom,
  }, () => {
    const m = new Genesis(rom!, { sound: true, render: drawWide });
    const wide = wideView(m);
    wide.viewWidth = 480;
    const press = gambler(m, early);
    const store = { get: async () => null, set: async () => {}, keys: async () => [] };
    const page = observer(rom!, store);
    let told: Hand | null = null;
    let changed = 0;
    let rounds = 0;
    let money = 0;
    for (let f = 0; f < 3600 && !(rounds && ((m.ram[0xc141] >> 2) & 31) === 2); f++) {
      wide.beforeFrame();
      m.setButtons(0, buttonMask(press()));
      m.runFrame();
      money = Math.max(money, m.ram[0xfe1f]);
      const now = match(rom!, m.ram);
      page.take(f, m.ram, []);
      const view = page.views();
      if (now) assert.equal(pagePanels.follow!(view), "hands");
      if (now?.other && !now.shown) {
        assert.equal(view.match?.other, null, "nothing is told before the player asks");
        // Until the music ends, the hand told never changes, but for an early press.
        if (told && told !== now.other) changed++;
        told = now.other;
      } else if (now?.shown && told) {
        assert.equal(now.other, told);
        rounds++;
        told = null;
      }
    }
    assert.ok(money > 0);
    // A draw and a win; with the early press one round, won.
    assert.equal(rounds, early ? 1 : 2);
    assert.equal(changed, early ? 1 : 0);
    // A lost match costs a life: the player stands outside with all three.
    assert.equal(m.ram[0xfe06], 3);
    assert.equal(m.renderer!.outWidth, 480, "back in the stage the picture is wide again");
  });

test("the first stage: the console's own part untouched, the sides show what comes into the picture, and the map is drawn", {
  skip: !rom,
}, () => {
  const p = pair(rom!);
  const { vram, reg } = p.wide.vdp;
  const store = { get: async () => null, set: async () => {}, keys: async () => [] };
  const page = observer(rom!, store);
  const seen = watch(p.wide, {
    push: (kind, fields, data) => page.take(0, null, [{ frame: 0, kind, fields, data: Uint8Array.from(data ?? []) }]),
  });
  const shown = new Map<string, number>();
  let width = 0;
  let met = 0;
  let wrong = 0;
  let beside = 0;
  for (let f = 0; f < 2750; f++) {
    p.step(play(f));
    seen.afterFrame();
    const off = (reg[1] & 0x40) === 0;
    if (f > 2 && p.renderer.outWidth !== width) {
      assert.ok(
        width === 0 || off || p.plain.renderer!.pixels.every((c) => c === p.plain.renderer!.pixels[0]),
        "it grows in the dark, frame " + f,
      );
      width = p.renderer.outWidth;
    }
    if (!p.renderer.mapDrawn || off) {
      shown.clear();
      continue;
    }
    beside += p.rules.extraCount;
    assert.ok(p.rules.differed <= 80, p.rules.differed + " cells differ, frame " + f);
    // The ground's cells beside the picture, by their place in the stage, against the chip's when they come in.
    const first = p.rules.originX[0] >> 3;
    const across = (p.rules.originX[0] - (-word(vram, 0xac00) & 511)) >> 3;
    for (let y = 1; y < 28; y++) {
      for (const side of [-8, 48]) shown.set(first + side + "," + y, p.rules.tile(0, first + side, y));
      for (const inside of [2, 37]) {
        const was = shown.get(first + inside + "," + y);
        if (was === undefined) continue;
        met++;
        if (was !== word(vram, 0xc000 + y * 128 + ((first + inside - across) & 63) * 2)) wrong++;
      }
    }
    if (f === 2415) page.take(1, p.wide.ram, []);
  }
  assert.ok(met > 2000, met + " cells came into the picture");
  assert.ok(beside > 200, beside + " pieces the game left out stood beside the picture");
  // A chest broken on the way is gone when it comes in.
  assert.ok(wrong * 100 < met, wrong + " of " + met + " were not what the side had shown");
  const view = page.views();
  assert.equal(view.at?.stage, 0);
  assert.notEqual(view.art, "");
  const map = decodeArtMap(recallArtPicture(view.art)!)!;
  assert.deepEqual([map.width, map.height], [1536, 448]);
});
