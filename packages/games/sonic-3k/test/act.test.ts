// What the Map, Heroes and Emeralds pages read (act.ts, companion/land.ts): on invented memory, and with a local game
// file (skipped without it) Marble Garden 1 reached by buttons through the level select.

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { emeralds, field, guardians, land, place, self, spots } from "../act.ts";
import { file, selectActs } from "../bot/play.ts";
import { readLand } from "../companion/land.ts";
import { formWords } from "../companion/pagepanels.ts";
import { blockAt, LAYOUT, layoutCell, wideView } from "../wideview.ts";

const put = (ram: Uint8Array, at: number, ...bytes: number[]): void => ram.set(bytes, at);

test("emeralds: which form a second press gives, and what is still wanted", () => {
  const ram = new Uint8Array(0x10000);
  put(ram, 0xfe20, 0, 31);
  put(ram, 0xffb0, 5, 0, 1, 1, 1, 1, 1);
  assert.deepEqual(formWords(emeralds(ram), self(ram)), ["Super Sonic: 2 to go"]);
  put(ram, 0xffb0, 7, 0, 1, 1, 1, 1, 1, 1, 1);
  assert.equal(emeralds(ram).next, "Super");
  assert.equal(formWords(emeralds(ram), self(ram))[1], "You have 31: 19 more");
  // Sonic's fire dash takes the second press.
  ram[0xb02b] = 0x10;
  assert.match(formWords(emeralds(ram), self(ram))[2], /^Not with this shield/);
  // Given to the Hidden Palace, the seven give no form until they are super.
  put(ram, 0xffb0, 7, 3, 3, 3, 3, 2, 2, 2, 2, 0, 0xff);
  assert.equal(emeralds(ram).next, "");
  assert.equal(formWords(emeralds(ram), self(ram))[0], "Hyper Sonic: 4 Super to go");
  ram[0xffb1] = 7;
  assert.equal(emeralds(ram).next, "Hyper");
  // Tails alone has the one form only, and only from the super ones.
  put(ram, 0xff08, 0, 2);
  assert.equal(emeralds(ram).next, "Super");
});

test("a guardian: hits, and whether a blow counts; other things with the same byte are none", () => {
  const ram = new Uint8Array(0x10000);
  const at = 0xb000 + 10 * 0x4a;
  put(ram, at, 0, 0x07, 0x39, 0x60);
  put(ram, at + 0x28, 0x0f, 5);
  assert.deepEqual(guardians(ram), [{ hits: 5, open: true }]);
  // Just hit: what it can be touched with is kept beside.
  put(ram, at + 0x25, 0x0f, 0, 0, 0, 4);
  assert.deepEqual(guardians(ram), [{ hits: 4, open: false }]);
  put(ram, at, 0, 0x03, 0x43, 0x34);
  assert.deepEqual(guardians(ram), []);
});

test("the blue ball field: squares, the hero's square and the way he runs", () => {
  const ram = new Uint8Array(0x10000);
  assert.equal(field(ram), null);
  ram[0xf600] = 0x34;
  put(ram, 0xf100 + 33, 2);
  put(ram, 0xe422, 2, 0, 5, 0x80, 0x40);
  put(ram, 0xe438, 0, 9);
  const f = field(ram)!;
  assert.deepEqual([f.squares[33], f.x, f.y, f.way, f.blue], ["2", 2, 5.5, 1, 9]);
});

test("an act that goes round is read again from its top below its foot", () => {
  const ram = new Uint8Array(0x10000);
  put(ram, LAYOUT, 0, 2, 0, 2, 0, 2);
  put(ram, LAYOUT + 8, 0x82, 0);
  ram[0x8200] = 1;
  ram[0x81] = 7;
  put(ram, 0xeeaa, 0, 0xff);
  assert.equal(blockAt(ram, 0, 0, 32), null, "an act with a foot ends there");
  put(ram, 0xee18, 0xff, 0);
  assert.equal(blockAt(ram, 0, 0, 32), 7);
  assert.equal(blockAt(ram, 0, 0, -32), 7);
});

test("Marble Garden 1: its things, what is gone, and its land as the game lays it", { skip: !existsSync(file), timeout: 120000 }, () => {
  const rom = new Uint8Array(readFileSync(file));
  let seen = false;
  selectActs(rom, (name, m) => {
    // Angel Island 1 past its opening: the parts taken from the cartridge until then are what the game has loaded now.
    if (name === "vine") {
      const ram = m.ram.slice();
      const loaded = land(rom, ram, m.vdp.vram);
      assert.notEqual(ram[0xfe2a], 0);
      ram[0xfe2a] = 0;
      const packed = land(rom, ram, m.vdp.vram);
      const tiles = loaded.length - 0xc000 - 256;
      assert.deepEqual(packed.subarray(0, tiles), loaded.subarray(0, tiles));
      let other = 0;
      for (let at = tiles + 0x17c0; at < tiles + 0x5000; at += 32)
        if (packed.subarray(at, at + 32).some((b, i) => b !== loaded[at + i])) other++;
      assert.ok(other < 60, `${other} tiles differ: more than the moving ones`);
      // Left of the jungle the opening's land is not shown: the rock wall carries on.
      const { map } = wideView(m);
      for (let y = 112; y < 144; y++) for (let x = 560; x < 608; x++) assert.equal(map.tile(0, x, y), layoutCell(m.ram, 0, x + 64, y));
    }
    if (name !== "marble") return;
    seen = true;
    const ram = m.ram.slice();
    const count = (kind: string, of = spots(rom, ram, true)): number => of.filter((s) => s.kind === kind).length;
    assert.deepEqual(
      ["monitor", "post", "big", "breaks", "top", "end"].map((k) => count(k)),
      [30, 3, 8, 29, 5, 1],
    );
    assert.equal(count("big", spots(rom, ram, false)), 0, "big rings wait for the tap");
    // Its first monitor broken, big ring 0 had.
    const list = spots(rom, ram, false).find((s) => s.kind === "monitor")!;
    for (let n = 0; n < 0x300 && spots(rom, ram, false).some((s) => s.x === list.x && s.y === list.y); n++) {
      ram[0xeb00 + n] |= 1;
      if (spots(rom, ram, false).some((s) => s.x === list.x && s.y === list.y)) ram[0xeb00 + n] &= ~1;
    }
    assert.equal(count("monitor"), 29);
    ram[0xff95] |= 1;
    assert.equal(spots(rom, ram, true).filter((s) => s.kind === "big" && s.used).length, 1);
    assert.ok(place(rom, m.ram, false)!.rings.length > 800);
    const l = readLand(land(rom, m.ram, m.vdp.vram))!;
    assert.deepEqual([l.columns, l.rows, l.from, l.to], [96, 32, 0, 96]);
    for (let i = 0; i < 400; i++) {
      const [x, y] = [(i * 37) % (96 * 16), (i * 53) % (32 * 16)];
      const id = l.grid[(y >> 4) * l.columns + (x >> 4)];
      const block =
        (l.chunks[id * 128 + ((y >> 1) & 7) * 16 + ((x >> 1) & 7) * 2] << 8) |
        l.chunks[id * 128 + ((y >> 1) & 7) * 16 + ((x >> 1) & 7) * 2 + 1];
      assert.equal(block, blockAt(m.ram, 0, x, y));
    }
    assert.ok(layoutCell(m.ram, 0, 0, -1) >= 0);
  });
  assert.ok(seen);
});
