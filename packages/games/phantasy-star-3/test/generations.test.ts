// The battle's figures, the family and the worlds: from the cartridge and saved positions (skipped where
// there are none). The party's made-up cases are named so.

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { findGames } from "../../library.ts";
import { localPath } from "../../shared/localdata.ts";
import { battleView, odds } from "../battle.ts";
import { askedFrom, familyHtml, fightHtml, NOTHING_ASKED, worldsHtml } from "../companion/storypanels.ts";
import { familyView, worldOf, worldsView } from "../generations.ts";
import { game } from "../module.ts";

const found = findGames().find((g) => g.known.game === game);
const rom = found?.path && existsSync(found.path) ? new Uint8Array(readFileSync(found.path)) : null;
const position = (name: string) => localPath(`states/phantasy-star-3/${name}.state`);
const ramOf = (name: string) => (decodeState(new Uint8Array(readFileSync(position(name)))) as MachineState).ram.slice();
const skip = !rom
  ? "no cartridge"
  : !existsSync(position("battle-knife-held")) || !existsSync(position("open-field-near-start"))
    ? "no saved positions"
    : false;

test("a battle: what Rhys's knife takes, what a Chirper takes, and the odds", { skip }, () => {
  const v = battleView(ramOf("battle-knife-held"), rom)!;
  assert.deepEqual([v.foes[0]!.name, v.foes[0]!.hpMax, v.foes[0]!.casts], ["Chirper", 10, "Gra 1 in 9: 2 to all"]);
  // (8 of his own + 30) x 8 / (2 + 30) is 9, and up to 63/256 more: not sure to fell one of 10.
  assert.deepEqual(v.fighters[0]!.deals[0], { text: "9-11", tone: 0 });
  assert.match(fightHtml(v), /Your blow/);
  assert.deepEqual([odds(256), odds(128), odds(78), odds(52)], ["always", "1 in 2", "1 in 3", "1 in 5"]);
});

test("the technique list (made up: a step, a caster and strengths set by hand)", { skip }, () => {
  const ram = ramOf("battle-knife-held");
  ram[0xc0be] = 2;
  ram.fill(3, 0xdf20, 0xdf40);
  ram.set([0, 0xcc], 0xd284);
  ram[0xd29a] = 0;
  const v = battleView(ram, rom)!;
  // Strength 5: Foi 25 and up to 127/256 more, which fells a Chirper.
  assert.deepEqual(v.list!.rows[0]!.cells[0], { text: "25-37", tone: 1 });
  assert.match(fightHtml(v), /Melee/);
});

test("the marriages: each child's first figures, and nothing of them before a tap", { skip }, () => {
  const ram = ramOf("open-field-near-start");
  const v = familyView(ram, rom)!;
  const [ayn, nial] = v.choice!.sides;
  // Ayn's as the game wrote them after a wedding reached by setting its flag.
  assert.deepEqual(
    ayn!.figures.slice(0, 5).map(([, n]) => n),
    ["60", "38", "98", "119", "39"],
  );
  assert.deepEqual([ayn!.child, nial!.child, nial!.figures[5]![1]], ["Ayn", "Nial", "none"]);
  assert.doesNotMatch(familyHtml(v, NOTHING_ASKED), /Ayn|Maia|Lena/);
  assert.match(familyHtml(v, { ...NOTHING_ASKED, brings: true }), /Maia: Ayn/);
  ram[0xd01f] = 6;
  assert.deepEqual(
    familyView(ram, rom)!.line.map((x) => x.hero + x.bride),
    ["RhysLena", "NialAlair", "Aron"],
  );
  assert.equal(familyView(new Uint8Array(0x10000), rom), null, "no family before a game is loaded");
});

test("the worlds: a door opens with its own flag, and a town knows its world", { skip }, () => {
  const ram = ramOf("open-field-near-start");
  const open = (r: Uint8Array) =>
    worldsView(r, rom, 0)!
      .tunnels.filter((t) => t.open)
      .map((t) => `${t.a}${t.b}`);
  assert.deepEqual(open(ram), ["16"]);
  ram[0xbca0 + 3] = 0xff;
  ram[0xbca0 + 0x56] = 0xff;
  assert.deepEqual(open(ram), ["01", "16", "62"]);
  assert.deepEqual([worldOf(rom!, 0x76), worldOf(rom!, 0x64), worldOf(rom!, 0x1dc)], [0, 1, 4]);
  assert.doesNotMatch(worldsHtml(worldsView(ram, rom, 0)!, NOTHING_ASKED, 0, false), /Ruby/);
  assert.equal(askedFrom({ gates: true, brings: "x" }).gates, true);
  assert.equal(askedFrom({ gates: true, brings: "x" }).brings, false);
});
