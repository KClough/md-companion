// Speedball 2: with a local game file (skipped without one), our sums against the cartridge's own code
// run on a processor of its own, and what the pages read from the running game, reached by buttons.

import assert from "node:assert/strict";
import { test } from "node:test";
import type { M68k } from "../../../machine/src/m68k.ts";
import { scratchCpu } from "../../shared/scratchcpu.ts";
import { ATT, DEF, MARKET_ROM, RAM, SQUAD_ROM, knownCartridge, readMarket, readSquad } from "../facts.ts";
import { gymCompare, marketCompare } from "../compare.ts";
import { Genesis } from "../../../machine/src/genesis.ts";
import { drawWide } from "../../../wideview/render.ts";
import { screenOf } from "../screen.ts";
import { wideView } from "../wideview.ts";
import { effects, gymLimit, pace, prices, slideWins, tackleTakes, throwReach, worth } from "../rules.ts";
import { TO_BUY, TO_MARKET, TO_MATCH, inGym, press, rom } from "./play.ts";

const skip = rom ? false : "no local game file";
const put = (b: Uint8Array, at: number, v: number, size: 1 | 2 | 4) => {
  for (let i = 0; i < size; i++) b[at + i] = v >>> (8 * (size - 1 - i));
};

/** Runs one of the game's routines to its return over a copy of work RAM. */
function call(ram: Uint8Array, at: number, set: (cpu: M68k) => void): { cpu: M68k; ram: Uint8Array } {
  const run = scratchCpu(rom!);
  run.bytes.set(ram);
  const { cpu } = run;
  set(cpu);
  cpu.r[15] = 0xfffff000;
  put(run.bytes, 0xf000, 0x1f0, 4);
  cpu.pc = at;
  for (let n = 0; (cpu.pc & 0xffffff) !== 0x1f0 && n < 200000; n++) cpu.step();
  assert.ok(run.ok() && (cpu.pc & 0xffffff) === 0x1f0, `the routine at ${at.toString(16)} came back`);
  return { cpu, ram: run.bytes };
}

test("the gym's limit, a man's worth, a tackle, a throw and a run come out as the game's own code has them", { skip }, () => {
  assert.ok(knownCartridge(rom));
  const ram = inGym().ram.slice();
  const price = prices(rom!);
  assert.deepEqual(price, [5, 10, 10, 15, 10, 10, 15, 15]);
  // Made-up figures, so that every line of the squad is different.
  let seed = 7;
  const roll = (n: number) => (seed = (seed * 1103515245 + 12345) >>> 0) % n;
  for (let i = 0; i < 12; i++) {
    const man = (rom![SQUAD_ROM + i * 4 + 2]! << 8) | rom![SQUAD_ROM + i * 4 + 3]!;
    const figures = (ram[man + 2]! << 8) | ram[man + 3]!;
    for (let k = 0; k < 8; k++) ram[figures + 3 + k] = 100 + 10 * roll(12);
  }
  for (const [mode, switches, place] of [
    [1, 0, 16],
    [0, 0, 16],
    [1, 1, 16],
    [1, 1, 3],
  ]) {
    ram[RAM.mode] = mode!;
    ram[RAM.switches] = switches!;
    ram[0xe3d8] = place!;
    const own = call(ram, 0x60ca, (c) => (c.r[11] = 0xffe3c2)).cpu.r[1]! & 0xffff;
    assert.equal(gymLimit(readSquad(ram, rom!)!, ram), own, `limit in mode ${mode}, switches ${switches}, place ${place}`);
  }
  for (const [i, star] of readMarket(ram, rom!).entries()) {
    const record = 0xffd32c + i * 0x12;
    assert.equal(worth(star, price, ram), call(ram, 0x6472, (c) => (c.r[8] = record)).cpu.r[0]! & 0xffff, star.name);
  }
  // A tackle: man A on man B, from in front, sliding.
  const [a, b] = [0xd928, 0xdd2a];
  for (const [attack, defence, power, stamina, keeper] of [
    [100, 180, 100, 200, 0],
    [220, 100, 250, 100, 0],
    [150, 250, 100, 100, 1],
  ]) {
    const field = ram.slice();
    field[a + 0x49] = attack!;
    field[b + 0x4a] = defence!;
    field[a + 0x4d] = power!;
    field[b + 0x4e] = stamina!;
    field[b + 0x47] = keeper ? 0 : 1;
    [field[a + 0x1e], field[b + 0x1e], field[a + 0x22], field[b + 0x22], field[b + 0x45]] = [0, 4, 0x28, 0, 128];
    const set = (c: M68k) => {
      c.r[12] = 0xff0000 + a;
      c.r[13] = 0xff0000 + b;
    };
    const chance = ((call(field, 0xb8c4, set).cpu.r[4]! & 0xff) + 1) / 256;
    assert.equal(slideWins(attack!, defence!, !!keeper), chance);
    assert.equal(tackleTakes(power!, stamina!), 128 - call(field, 0xb92a, set).ram[b + 0x45]!);
  }
  for (const speed of [100, 140, 150, 200, 210, 250]) {
    const field = ram.slice();
    field[a + 0x4b] = speed;
    field[a + 0x47] = 1;
    put(field, RAM.carrier, 0xff0000 + a, 4);
    const table = call(field, 0xb700, (c) => (c.r[13] = 0xff0000 + a)).cpu.r[9]! & 0xffffff;
    assert.equal(pace(speed), rom![table + 4 * 2 + 1], `pace at ${speed}`);
  }
  for (const throwing of [100, 170, 250]) {
    let field: Uint8Array = ram.slice();
    const ball = RAM.ball;
    field = call(field, 0xbbe8, (c) => {
      c.r[12] = 0xff0000 + ball;
      c.r[0] = throwing;
    }).ram;
    field[0x9a] = 0;
    put(field, RAM.carrier, 0, 4);
    put(field, ball + 0x18, 8, 2);
    put(field, ball + 0x1a, 0, 2);
    let gone = 0;
    for (let n = 0; n < 400; n++) {
      field = call(field, 0x8ae2, (c) => (c.r[14] = 0xff0000 + ball)).ram;
      gone += (field[ball + 0x18]! << 8) | field[ball + 0x19]!;
    }
    assert.equal(throwReach(throwing), gone, `a throw at ${throwing}`);
  }
  assert.equal(effects(ATT, 100, [0, 0, 180])[0]!.value, "38%");
  assert.equal(effects(DEF, 100, [0, 180])[0]!.better, -1);
});

test("what the table says before training or a trade is what the game then does", { skip }, () => {
  const gym = press(inGym(), TO_BUY);
  assert.equal(screenOf(gym.ram, gym.cpu.r[15]! >>> 0), "gym");
  const told = gymCompare(gym.ram, rom!)!;
  assert.deepEqual([told.title, told.price, told.purse], ["Team: Aggression", "Costs 60", "Bank 1,100"]);
  press(gym, [["A", 4, 90]]);
  const done = gymCompare(gym.ram, rom!)!;
  assert.deepEqual([done.purse, told.verdict.split(" ")[0]], ["Bank 1,040", "1,040"]);
  assert.deepEqual(
    done.rows.slice(0, 4).map((r) => r.cells[0]!.now),
    told.rows.slice(0, 4).map((r) => r.cells[0]!.after),
  );
  // Two more rounds reach the limit; the third is told, and is, no gain.
  press(gym, [
    ["A", 4, 90],
    ["A", 4, 90],
  ]);
  const full = gymCompare(gym.ram, rom!)!;
  assert.equal(full.tone, -1, full.verdict);
  press(gym, [["A", 4, 90]]);
  assert.equal(gymCompare(gym.ram, rom!)!.purse, full.purse);

  // Made up: the first man of the market is there from the first week, and the bank holds enough.
  const m = press(new Genesis(rom!, { render: false, sound: true }), TO_MARKET.slice(0, -1));
  const record = (rom![MARKET_ROM + 2]! << 8) | rom![MARKET_ROM + 3]!;
  m.ram[record + 0x11] = 1;
  m.ram[RAM.forSale + 1] = 1;
  put(m.ram, RAM.purse, 4000, 2);
  press(m, TO_MARKET.slice(-1));
  assert.equal(screenOf(m.ram, m.cpu.r[15]! >>> 0), "market");
  assert.match(marketCompare(m.ram, rom!)!.verdict, /^He cannot stand there: attack/);
  const price = prices(rom!);
  const jams = readMarket(m.ram, rom!)[0]!;
  assert.equal(worth(jams, price, m.ram), 1568, "the figure the game shows beside him");
});

test("in a match the sides are the pitch, and the game and its own picture stay as they are", { skip }, () => {
  const [plain, wide] = [true, drawWide].map((render) => new Genesis(rom!, { render, sound: true }));
  const view = wideView(wide!);
  view.viewWidth = 480;
  const play: [string, number, number][] = [...TO_MATCH, ["", 0, 500], ["Up", 60, 0], ["A", 8, 20], ["Left", 60, 0]];
  press(plain!, play);
  press(wide!, play, () => view.beforeFrame());
  assert.deepEqual([view.scene, view.mismatches], ["match", 0]);
  assert.ok(Buffer.from(plain!.ram).equals(Buffer.from(wide!.ram)), "work RAM");
  const [p, w] = [plain!.renderer!, wide!.renderer!];
  assert.equal(w.outWidth, 480);
  let lit = 0;
  for (let y = 8; y < 192; y++) {
    for (let x = 0; x < 320; x++) assert.equal(w.pixels[y * 480 + 80 + x], p.pixels[y * 320 + x], `${x}, ${y}`);
    for (const x of [0, 79, 400, 479]) if (w.pixels[y * 480 + x]! & 0xffffff) lit++;
  }
  assert.ok(lit > 184, `${lit} lit pixels of 736 in the sides`);
});
