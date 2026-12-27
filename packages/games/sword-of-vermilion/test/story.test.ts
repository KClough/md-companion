// The story, the chests and gates, and a fight's figures against the running game. Cases made by filling
// memory by hand say so; nothing here is play.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { readCartridge } from "../../../machine/src/cartridge.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { localPath } from "../../shared/localdata.ts";
import { u16 } from "../../shared/bytes.ts";
import { TOWNS, TOWNS_SEEN, caveSigns, chestsLeft, readAtlas } from "../atlas.ts";
import { compareView, fightView } from "../compare.ts";
import { GUIDE_FILE, openCompanion } from "../companion.ts";
import { game } from "../module.ts";
import { packLand, unpackLand } from "../panels.ts";
import { storyView } from "../story.ts";
import { WORLD_H, WORLD_W, readWorld } from "../world.ts";

const found = findGames().find((g) => g.known.game === game);
const rom = found ? cartridgeImage(new Uint8Array(readFileSync(found.path))) : null;
const state = (name: string) => join(localPath("states/sword-of-vermilion"), name + ".state");
const needs = (...names: string[]) => ({ skip: (!rom || names.some((n) => !existsSync(state(n)))) && "no ROM or states" });
function start(name: string): Genesis {
  const m = new Genesis(rom!, { render: false, sound: false, battery: true, cartridge: readCartridge(rom!, game.cartridge) });
  m.restore(decodeState(new Uint8Array(readFileSync(state(name)))) as never);
  return m;
}
const put = (ram: Uint8Array, at: number, ...words: number[]) => {
  words.forEach((w, i) => {
    ram[at + i * 2] = w >> 8;
    ram[at + i * 2 + 1] = w & 0xff;
  });
};
const press = (m: Genesis, key: string, frames = 60) => {
  for (let i = 0; i < frames; i++) {
    m.setButtons(0, key && i < 4 ? buttonMask(key) : 0);
    m.runFrame();
  }
};

test("the story: the bytes the game sets lead from the first house to the throne, and no later town skips a ring", () => {
  const ram = new Uint8Array(0x10000);
  assert.match(storyView(ram).aim, /father/);
  assert.deepEqual(storyView(ram).rings, []);
  ram[0xc720] = 0xff;
  assert.equal(storyView(ram).at?.name, "Peak Cave");
  // Keltwick and Anselm seen long before their time: the ring of Peak Cave still comes first.
  ram[TOWNS_SEEN + 5] = 0xff;
  ram[0xc7a7] = 0xff;
  assert.equal(storyView(ram).at?.name, "Peak Cave");
  // A ring held says that what led to it is done.
  for (const at of [0xc818, 0xc725]) ram[at] = 0xff;
  assert.equal(storyView(ram).at?.name, "Watling");
  for (const at of [0xc72d, 0xc731, 0xc73b, 0xc749]) ram[at] = 0xff;
  assert.equal(storyView(ram).at?.name, "Excalabria");
  for (const at of [0xc748, 0xc76b, 0xc754, 0xc773, 0xc784]) ram[at] = 0xff;
  assert.match(storyView(ram).how.join(" "), /Luther.*Thar.*poisoner/);
  ram[0xc81f] = 0xff;
  assert.doesNotMatch(storyView(ram).how.join(" "), /Luther/);
  for (const at of [0xc81d, 0xc81e, 0xc758]) ram[at] = 0xff;
  assert.match(storyView(ram).aim, /throne/);
  ram[0xc77e] = 0xff;
  assert.equal(storyView(ram).done, storyView(ram).steps);
  // Poisoned at the dinner: the cure goes before all, and the plant in the bag is told to be used.
  ram[0xc76c] = 0xff;
  put(ram, 0xc642, 1);
  assert.equal(storyView(ram).at?.name, "Whisby Cave");
  put(ram, 0xc442, 1, 0x010c);
  assert.match(storyView(ram).aim, /Use the Digot Plant/);
});

test("the land packs and unpacks, and every town stands on its gate", { skip: !rom && "no ROM" }, () => {
  const rows = Array.from({ length: WORLD_H }, (_, r) => (r % 3 ? " ".repeat(WORLD_W) : "T.".repeat(WORLD_W / 2)));
  assert.deepEqual(unpackLand(packLand(rows)), rows);
  const world = readWorld(rom!);
  for (const t of TOWNS) assert.equal(world.overworld[t.y * WORLD_W + t.x]! & 0xf0, 0x80, t.name);
});

test("the cave's chests: what stands on open floor, and one taken by presses is gone", needs("peak-chest-open"), () => {
  const world = readWorld(rom!);
  const atlas = readAtlas(rom!, world);
  for (const c of atlas.chests) if (c.room !== null) assert.equal(world.caves[c.room]![c.y * 16 + c.x], 0, c.name);
  for (const d of atlas.doors) assert.equal(world.caves[d.room]![d.y * 16 + d.x], 6, d.key);
  const m = start("peak-chest-open");
  const names = () => chestsLeft(m.ram, atlas, 0).map((c) => c.name);
  assert.ok(names().includes("Map of this floor"));
  // The hero stands where the list says, facing as it says.
  const map = atlas.chests.find((c) => c.room === 0 && c.name === "Map of this floor")!;
  assert.deepEqual([map.x, map.y, map.side], [u16(m.ram, 0xc662), u16(m.ram, 0xc664), "west"]);
  assert.equal(u16(m.ram, 0xc60c), 2);
  for (const key of ["C", "Down", "Down", "Down", "Right", "C"]) press(m, key, 44);
  press(m, "", 200);
  assert.equal(m.ram[0xc8b0], 0xff, "taken");
  assert.ok(!caveSigns(m.ram, atlas, world.caves[0]!, 0).some((s) => s.words.startsWith("Map")));
});

test("a fight: the foes' HP, what a hit takes and what a spell does are the game's own", needs("fight-last-blow"), () => {
  const atlas = readAtlas(rom!, readWorld(rom!));
  const m = start("fight-last-blow");
  const first = fightView(m.ram, rom, atlas)!;
  assert.equal(first.now, true);
  const all = first.standing.length;
  const lost = new Set<number>();
  for (let f = 0, hp = u16(m.ram, 0xc62c); f < 200; f++) {
    m.setButtons(0, 0);
    m.runFrame();
    const now = u16(m.ram, 0xc62c);
    if (now < hp && now > 0) lost.add(hp - now);
    hp = now;
  }
  assert.deepEqual([...lost], [first.foe!.takes]);
  assert.ok(fightView(m.ram, rom, atlas)!.standing.length < all);
  // Made up: a Volti book against a foe that resists it, and one that does not.
  for (const resists of [2, 4]) {
    const f = start("fight-last-blow");
    put(f.ram, 0xc638, 100);
    put(f.ram, 0xc462, 1, 0x8202);
    put(f.ram, 0xc4d6, 0x202);
    put(f.ram, 0xc630, 200, 200);
    put(f.ram, 0xc62c, 9000, 9000);
    const kind = atlas.foes.findIndex((foe) => foe.resists === (resists === 2 ? 2 : 6));
    put(f.ram, 0xc68a, kind);
    const told = fightView(f.ram, rom, atlas)!.spells[0]!;
    assert.equal(told.resisted, resists === 4);
    const seen = new Set<number>();
    const foes: number[] = [];
    for (let i = 0, a = u16(f.ram, 0xcc16); i < 8; i++) {
      foes.push(a);
      for (let k = 0; k < 3; k++) a = (a + f.ram[a + 1]!) & 0xffff;
    }
    for (const a of foes) {
      f.ram[a + 0x25] = atlas.foes[kind]!.resists;
      put(f.ram, a + 0x28, 30000);
    }
    for (let t = 0; t < 200; t++) {
      const before = foes.map((a) => u16(f.ram, a + 0x28));
      f.setButtons(0, t > 5 && t < 10 ? buttonMask("A") : 0);
      f.runFrame();
      foes.forEach((a, i) => {
        if (before[i]! <= 30000) seen.add(before[i]! - u16(f.ram, a + 0x28));
      });
    }
    assert.ok(seen.has(told.damage), `${told.damage} of ${[...seen].join()}`);
  }
});

test("made up: Malaga's item shop warns, and the keeper does take every sword and every kim", needs("item-shop"), () => {
  const m = start("item-shop");
  put(m.ram, 0xc40c, 7);
  m.ram[0xc621] = 0x05;
  put(m.ram, 0xc482, 2, 0x8400, 0x0405);
  put(m.ram, 0xc4d0, 0x400);
  const words: string[] = [];
  for (const key of ["C", "C", "", "", "", "C", "C", "", "C"]) {
    press(m, key);
    const v = compareView(m.ram, rom);
    if (v) words.push(v.verdict);
  }
  assert.ok(words.length && words.every((w) => /every sword and every kim/.test(w)));
  assert.equal(m.ram[0xc755], 0xff);
  assert.deepEqual([...m.ram.subarray(0xc621, 0xc624)], [0, 0, 0]);
  assert.equal(u16(m.ram, 0xc482), 1);
  assert.equal(compareView(m.ram, rom), null);
});

test("what the player asks to be told is off at first, comes with a tap and is kept", needs("outside-wyclif", "cave-room-0"), () => {
  const kept: Record<string, unknown> = {};
  const open = () => openCompanion({ rom, kept, keep: (n, v) => (kept[n] = v) });
  const m = start("cave-room-0");
  const logic = open();
  const quiet = logic.observe(m.ram);
  assert.deepEqual(quiet.guide, { how: false, signs: false, towns: false });
  assert.equal(quiet.map.signs, undefined);
  assert.equal(quiet.land?.goal, null);
  logic.act!({ guide: { signs: true, how: true } });
  assert.deepEqual(kept[GUIDE_FILE], { how: true, signs: true, towns: false });
  const told = open().observe(m.ram);
  assert.ok(told.map.signs!.some((s) => s.kind === "out") && told.map.signs!.some((s) => s.words.startsWith("Map")));
  assert.equal(told.land?.goal?.name, "Peak Cave");
  // In a cave his place on the land is the last step before its mouth.
  assert.deepEqual(told.land?.hero && [told.land.hero.x, told.land.hero.y], [7, 124]);
});
