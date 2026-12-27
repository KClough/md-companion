// The floor map (floormap.ts) against the game's own table of doors and its menu map, and jumps onto and
// off things in the room (panels.ts), on real cartridges and saved positions kept outside the repository.

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { Genesis, buttonMask, type MachineState } from "../../../machine/src/genesis.ts";
import { sha1Hex } from "../../../machine/src/hash.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { s16, u16, u32 } from "../../shared/bytes.ts";
import { localPath } from "../../shared/localdata.ts";
import { openCompanion } from "../companion.ts";
import { mapKey } from "../companion/mappanel.ts";
import { STORY, VISITED, floorMap, readFloors } from "../floormap.ts";
import type { FloorMapView } from "../floormap.ts";
import { SHA1_EU, SHA1_JP, SHA1_KR, SHA1_US } from "../module.ts";
import { GRID_COLS, readJump, roomMap } from "../panels.ts";

const copies = findGames().find((g) => g.known.game.id === "light-crusader")?.copies ?? [];
const roms = new Map(copies.map((c) => cartridgeImage(new Uint8Array(readFileSync(c.path)))).map((rom) => [sha1Hex(rom), rom]));
const all = [SHA1_US, SHA1_EU, SHA1_JP, SHA1_KR];
const state = (name: string) => localPath("states/light-crusader/" + name + ".state");
const missing = (...names: string[]) =>
  roms.has(SHA1_US) && names.every((n) => existsSync(state(n))) ? false : "ROM or saved state missing";

function start(name: string) {
  const m = new Genesis(roms.get(SHA1_US)!, { render: false, battery: true, version: 0xa0 });
  m.restore(decodeState(new Uint8Array(readFileSync(state(name)))) as MachineState);
  const hold = (pad: string, frames: number) => {
    for (let i = 0; i < frames; i++) {
      m.setButtons(0, pad ? buttonMask(pad) : 0);
      m.runFrame();
    }
  };
  return { m, hold };
}

/** The pairs of rooms the game's doors join on a floor, from its own tables (US $007180, found by the code before them). */
function joins(rom: Uint8Array): Set<string>[] {
  let table = -1;
  for (let at = 0x6000; at < 0x8000; at += 2) if (u32(rom, at) === 0x41fa0014 && u32(rom, at + 4) === 0xb0586408) table = at + 0x16;
  return Array.from({ length: 7 }, (_, floor) => {
    const rooms = u32(rom, table + 2 + floor * 4);
    const roomOf = new Map<number, number>();
    for (let room = 0; room < u16(rom, rooms - 2); room++) {
      let p = rooms + room * 4 + 2;
      for (p += u16(rom, p); u16(rom, p) !== 0xffff; p += u16(rom, p) & 0x8000 ? 8 : 6)
        if ((u16(rom, p) & 0xf000) === 0xc000) roomOf.set(u16(rom, p + 2) & 0xfff, room);
    }
    const list = rooms - 4 + s16(rom, rooms - 4);
    const out = new Set<string>();
    for (let i = 0; i < u16(rom, list); i++) {
      const pair = [2, 4].map((o) => roomOf.get(u16(rom, list + i * 4 + o)) ?? -1);
      out.add(pair.sort((a, b) => a - b).join("-"));
    }
    return out;
  });
}

test("every way on the floor map is a pair of doors in the game, on all four releases", {
  skip: all.every((s) => roms.has(s)) ? false : "a ROM is missing",
}, () => {
  for (const sha of all) {
    const rom = roms.get(sha)!;
    const floors = readFloors(rom)!;
    assert.equal(floors.length, 7);
    const real = joins(rom);
    const ram = new Uint8Array(0x10000).fill(0xff, VISITED, VISITED + 64);
    ram[STORY] = 0xff;
    const ways = new Set<string>();
    for (let f = 0; f < 7; f++) {
      const map = floorMap(floors, ram, f << 8, 64, 64)!;
      const cell = (x: number, y: number) => (x < 0 || y < 0 ? 0 : map.cells[y * 16 + x]);
      map.ways.forEach((w, i) => {
        const x = i & 15,
          y = i >> 4;
        for (const [bit, other] of [
          [1, cell(x - 1, y)],
          [2, cell(x, y - 1)],
        ]) {
          if (!(w & bit)) continue;
          const pair = [other - 1, cell(x, y) - 1].sort((a, b) => a - b).join("-");
          assert.ok(real[f].has(pair), `${sha.slice(0, 6)} floor ${f}: ${pair}`);
          ways.add(f + ":" + pair);
        }
      });
      for (const m of map.marks) assert.ok(cell(Math.floor(m.x), Math.floor(m.y)), "a mark stands in a room");
    }
    assert.equal(ways.size, 327);
  }
  assert.equal(readFloors(null), null);
  assert.equal(readFloors(new Uint8Array(0x200000)), null);
});

test("the map holds only rooms seen, and David where the game's own menu map puts him", { skip: missing("us-b1-tower") }, () => {
  const { m, hold } = start("us-b1-tower");
  hold("", 4);
  const map = openCompanion({ rom: m.rom, kept: {}, keep() {} }).observe(m.ram).floorMap as FloorMapView;
  const seen = new Set(map.cells.filter(Boolean).map((c) => c - 1));
  assert.deepEqual(
    [...seen].sort((a, b) => a - b),
    [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  );
  for (const r of seen) assert.ok(m.ram[VISITED + 8 + (r >> 3)] & (1 << (r & 7)));
  assert.equal(map.here!.room, 10);
  assert.deepEqual(map.marks, [{ kind: "up", x: 9.5, y: 10.5 }]);
  assert.equal(mapKey(map), "White: David · Blue: a way not taken yet · Arrow: stairs");
  // Pause: the menu's marker is an 8 by 8 sprite, its middle at 8 (x - y) + 128, 8 (x + y) of the screen.
  const x = 8 * (map.here!.x - map.here!.y) + 128,
    y = 8 * (map.here!.x + map.here!.y);
  hold("Start", 6);
  hold("", 90);
  let found = false;
  for (let i = 0; i < 40 && !found; i++) {
    hold("", 1);
    const { vram } = m.vdp;
    for (let s = 0; s < 80; s++) {
      const at = 0xf800 + s * 8;
      if (Math.abs(u16(vram, at + 6) - 128 + 4 - x) <= 1 && Math.abs(u16(vram, at) - 128 + 4 - y) <= 1) found = true;
    }
  }
  assert.ok(found, `no marker at ${x}, ${y}`);
});

test("a jump beside, onto and off a chest or a tower lands when and where the panel says", {
  skip: missing("us-b1-tower", "us-b1-chest"),
}, () => {
  for (const [name, pad, floor] of [
    ["us-b1-tower", "Down+Right", 32],
    ["us-b1-tower", "Down+Left", 164],
    ["us-b1-tower", "", 144],
    ["us-b1-chest", "Up+Right", 52],
    ["us-b1-chest", "", 32],
    ["us-b1-chest", "Up+Left", 32],
  ] as const) {
    const { m, hold } = start(name);
    hold(pad, 4);
    const said: [number, number][] = [];
    for (let i = 1; i <= 120; i++) {
      hold(i <= 6 ? (pad ? pad + "+C" : "C") : pad, 1);
      const j = readJump(m.ram);
      if (j.airborne) said.push([i + j.landingFrames, j.landingFloor]);
      else if (said.length > 4) {
        assert.equal(j.floorUnder, floor, name + " " + pad);
        for (const [when, on] of said.slice(2)) {
          assert.ok(Math.abs(when - i) <= 1, `${name} ${pad}: said ${when}, was ${i}`);
          assert.equal(on, floor);
        }
        break;
      }
      assert.ok(i < 120, "lands");
    }
  }
});

test("a platform David can walk beneath counts as floor until he can jump onto it", { skip: missing("us-b1-tower") }, () => {
  const { m, hold } = start("us-b1-tower");
  // A platform round the tower that floats up and down a little under 120, over the room's floor at 32.
  const cell = 10 * GRID_COLS + 6;
  assert.ok(Math.abs(roomMap(m.ram)[cell] - 120) <= 2, "seen from the tower's top, at 144");
  hold("Down+Right", 4);
  hold("Down+Right+C", 6);
  hold("Down+Right", 100);
  assert.equal(readJump(m.ram).floorUnder, 32);
  assert.equal(roomMap(m.ram)[cell], 32, "seen from the floor");
});
