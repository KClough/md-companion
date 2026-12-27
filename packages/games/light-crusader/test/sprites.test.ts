// The room's objects in the wide view's margins (sprites.ts) and a great enemy's own plane (wideview.ts),
// from saved states kept outside the repository. The tower and boss positions were played to by buttons.

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { Genesis, buttonMask, type MachineState } from "../../../machine/src/genesis.ts";
import { resolveConsole, versionRegister } from "../../../machine/src/game.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { sha1Hex } from "../../../machine/src/hash.ts";
import { s16, u16 } from "../../shared/bytes.ts";
import { localPath } from "../../shared/localdata.ts";
import { SHA1_EU, SHA1_JP, SHA1_KR, SHA1_US, region } from "../module.ts";
import { build, builderAt, drawn, placeOf } from "../sprites.ts";
import { RoomView } from "../wideview.ts";

const copies = findGames().find((g) => g.known.game.id === "light-crusader")?.copies ?? [];
const roms = new Map(copies.map((c) => cartridgeImage(new Uint8Array(readFileSync(c.path)))).map((rom) => [sha1Hex(rom), rom]));
const state = (name: string) => localPath("states/light-crusader/" + name + ".state");
const position = (name: string, sha: string) => (roms.has(sha) && existsSync(state(name)) ? false : "ROM or saved state missing");

function start(name: string, sha: string) {
  const rom = roms.get(sha)!;
  const m = new Genesis(rom, { render: drawWide, battery: true, version: versionRegister(resolveConsole(region(rom), "", undefined)) });
  m.restore(decodeState(new Uint8Array(readFileSync(state(name)))) as MachineState);
  const view = new RoomView(m);
  view.viewWidth = 480;
  view.viewHeight = 270;
  const step = (pad = "") => {
    view.beforeFrame();
    m.setButtons(0, pad ? buttonMask(pad) : 0);
    m.runFrame();
  };
  return { m, view, step, picture: wideRenderer(m)! };
}

test("the routine that draws the room is found once in all four releases", {
  skip: [SHA1_US, SHA1_EU, SHA1_JP, SHA1_KR].every((s) => roms.has(s)) ? false : "a ROM is missing",
}, () => {
  assert.deepEqual(
    [SHA1_US, SHA1_EU, SHA1_JP, SHA1_KR].map((s) => builderAt(roms.get(s)!)),
    [0x17a4, 0x1786, 0x176a, 0x178c],
  );
});

for (const [name, sha, pads, far] of [
  ["us-throne", SHA1_US, ["Down", "Down+Left"], true],
  ["eu-throne", SHA1_EU, ["Down", "Down+Left"], true],
  ["us-b1-fight", SHA1_US, ["Right", "B"], false],
  ["us-b1-tower", SHA1_US, ["Down+Left", "Up+Right+C"], false],
  ["us-b1-boss", SHA1_US, ["", "Down+Left"], true],
] as const) {
  test("everyone in the room is built as the game builds them, and drawn past its edge: " + name, { skip: position(name, sha) }, () => {
    const { m, view, step } = start(name, sha);
    let same = 0,
      past = 0;
    view.objects.onObject = (at, from, to) => {
      const { ram } = m;
      if (!(u16(ram, at + 6) & 0x8000)) return;
      const pieces = build(m.rom, ram, at);
      if (!drawn(placeOf(ram, at))) {
        assert.equal(to, from);
        past += pieces.length;
      } else if (to > from && pieces.length) {
        assert.equal(pieces.length, (to - from) / 8);
        pieces.forEach((p, i) => {
          const e = from + i * 8;
          const kept = p.tiles === undefined ? 0xffff : 0xf800; // the tile is the game's to choose when it sends it
          assert.equal(s16(ram, e), p.y);
          assert.equal(u16(ram, e + 6), p.x & 0x1ff || 1);
          assert.equal(ram[e + 2], p.size);
          assert.equal(u16(ram, e + 4) & kept, p.attr & kept);
          same++;
        });
      }
    };
    for (let i = 0; i < 120; i++) {
      step(pads[i < 60 ? 0 : 1]);
      if (i < 3) continue;
      assert.equal(view.scene, "room", "frame " + i);
      assert.ok(view.extraCount > 0 && view.spriteSet[79] === 1, "frame " + i);
    }
    assert.ok(same > 200, String(same));
    assert.equal(past > 0, far, String(past));
  });
}

for (const [name, sha] of [
  ["us-throne", SHA1_US],
  ["eu-throne", SHA1_EU],
] as const) {
  for (const [way, pad] of [
    ["through the west door", (i: number) => (i < 144 ? "Down+Left" : "Up+Left")],
    ["to the menu", () => "Start"],
  ] as const) {
    test(`the room stays wide until it has faded out, ${way}: ${name}`, { skip: position(name, sha) }, () => {
      const { m, step, picture } = start(name, sha);
      const plain = start(name, sha);
      // The wide view draws every sprite of a line, past the console's limit.
      plain.picture.spriteLimit = false;
      let fading = 0;
      for (let i = 0; i < 500; i++) {
        step(pad(i));
        // The plain machine: the same buttons without the wide view.
        plain.m.setButtons(0, buttonMask(pad(i)));
        plain.m.runFrame();
        assert.deepEqual(m.ram, plain.m.ram, "frame " + i);
        if (!plain.picture.pixels.some((c) => c & 0xffffff)) break;
        if (i < 3) continue;
        assert.ok(picture.mapDrawn, "frame " + i);
        if (u16(m.ram, 0xea06) !== 0x12) fading++;
        for (let y = 32; y < plain.picture.outHeight; y += 5) {
          const wide = (y + picture.top) * picture.outWidth + picture.left;
          assert.deepEqual(
            picture.pixels.slice(wide, wide + 320),
            plain.picture.pixels.slice(y * 320, (y + 1) * 320),
            `frame ${i} line ${y}`,
          );
        }
      }
      assert.ok(fading >= 15 && fading < 30, String(fading));
    });
  }
}

test("the people behind the moved status strip are whole, as the game's own list less its two masks draws them", {
  skip: position("us-throne", SHA1_US),
}, () => {
  const { m, view, step, picture } = start("us-throne", SHA1_US);
  for (let i = 0; i < 40; i++) step("Down");
  assert.equal(view.topPanel, 32);
  // Some of them reach up into the strip's lines, where the masks would cut them off.
  const e = view.extraEntry;
  assert.ok(Array.from({ length: view.extraCount }, (_, i) => e[i * 4 + 1]).some((y) => y > 0 && y < 32));
  const before = m.snapshot();
  step();
  const all = picture.pixels.slice();
  m.restore(before);
  view.objects.show = () => {
    view.objects.extraCount = 0;
    return false;
  };
  step();
  assert.equal(view.extraCount, 0);
  for (let y = 32; y < picture.outHeight; y++) {
    const line = (from: Uint32Array) => from.subarray(y * picture.outWidth, (y + 1) * picture.outWidth);
    assert.deepEqual(line(picture.pixels), line(all), "line " + y);
  }
});

test("a great enemy keeps the wide view, its picture beside the console's", { skip: position("us-b1-boss", SHA1_US) }, () => {
  const { m, view, step } = start("us-b1-boss", SHA1_US);
  let beside = 0;
  for (let i = 0; i < 90; i++) {
    step();
    if (i < 3) continue;
    assert.equal(m.vdp.reg[11] & 7, 3);
    assert.equal(view.scene, "room");
    for (let y = 4; y < 28; y++)
      for (let x = -10; x < 0; x++) {
        const entry = view.tile(0, (view.originX[0] >> 3) + x, y);
        if (entry && m.vdp.vram.subarray((entry & 0x7ff) * 32, (entry & 0x7ff) * 32 + 32).some(Boolean)) beside++;
      }
  }
  assert.ok(beside > 0);
  assert.equal(view.tile(0, -1, 5), 0);
  assert.equal(view.tile(0, 64, 5), 0);
});
