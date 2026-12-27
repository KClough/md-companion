// The Straight steering Tweak: one direction on the pad always walks one way. Scripted button
// presses on the copy found on this computer; nothing writes the game's memory.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask, type MachineState } from "../../../machine/src/genesis.ts";
import type { RomPatch } from "../../../machine/src/patch.ts";
import { patchFits } from "../../../machine/src/patch.ts";
import { findGames } from "../../library.ts";
import { opening } from "../bot/opening.ts";
import { game } from "../module.ts";

const found = findGames().find((g) => g.known.game.id === "landstalker");
const rule = game.houseRules?.find((r) => r.id === "steering");

// The pad as the game last read it, and the two bytes its reader keeps beside it (they still hold
// the last press for a while after the pad is let go). Nothing else may differ.
const PAD_BYTES = [0x0f8e, 0x0faa, 0x0fab];
// What each single direction must do, as the diagonal the original game takes for the same walk.
const RIGHT_HAND = { Up: "Up+Right", Right: "Down+Right", Down: "Down+Left", Left: "Up+Left" };
const LEFT_HAND = { Up: "Up+Left", Left: "Down+Left", Down: "Down+Right", Right: "Up+Right" };

function same(a: Genesis, b: Genesis, what: string, padMayDiffer: boolean) {
  for (let i = 0; i < 65536; i++)
    if (a.ram[i] !== b.ram[i] && !(padMayDiffer && PAD_BYTES.includes(i))) assert.fail(`${what}: work RAM $${i.toString(16)} differs`);
  assert.deepEqual(a.cpu.snapshot(), b.cpu.snapshot(), `${what}: the processor`);
  assert.deepEqual(a.vdp.vram, b.vdp.vram, `${what}: video memory`);
  assert.deepEqual(a.vdp.cram, b.vdp.cram, `${what}: colours`);
  assert.deepEqual(a.vdp.vsram, b.vdp.vsram, `${what}: scroll`);
}

/** Runs the script on both machines, frame for frame: `plain` gets the original's buttons, `tweaked` the single ones. */
function pair(rom: Uint8Array, from: MachineState, patch: RomPatch, script: [number, string, string][], what: string) {
  const plain = new Genesis(rom, { sound: true });
  const tweaked = new Genesis(rom, { sound: true });
  plain.restore(from);
  tweaked.restore(from);
  assert.equal(tweaked.applyPatch(patch), "done");
  let frame = 0;
  let pressedApart = false;
  // What the script did, so that a run in which nothing happened cannot pass: the highest Nigel got
  // above where he began, and the most rows the window plane covered (3 is the status strip, 28 a box or the bag).
  const base = (from.ram[0x5412] << 8) | from.ram[0x5413];
  let rose = 0;
  let window = 0;
  for (const [frames, original, single] of script) {
    pressedApart ||= original !== single;
    plain.setButtons(0, buttonMask(original));
    tweaked.setButtons(0, buttonMask(single));
    for (let i = 0; i < frames; i++) {
      plain.runFrame();
      tweaked.runFrame();
      same(plain, tweaked, `${what}, frame ${++frame} of "${single}"`, pressedApart);
      rose = Math.max(rose, ((tweaked.ram[0x5412] << 8) | tweaked.ram[0x5413]) - base);
      window = Math.max(window, tweaked.vdp.reg[18]);
    }
  }
  return { plain, tweaked, rose, window };
}

test("the steering Tweak is offered, starts as the original and has both hands", () => {
  assert.ok(rule, "the game offers a steering Tweak");
  assert.equal(rule.more?.length, 1);
  assert.notEqual(rule.patch.id, "");
});

test("each choice repoints only the eight single-direction entries of the walking table", { skip: !found }, () => {
  assert.ok(rule);
  const rom = new Uint8Array(readFileSync(found!.path));
  const TABLE = 0x1936;
  const target = (image: Uint8Array, entry: number) => {
    const at = TABLE + entry * 4;
    assert.equal((image[at] << 8) | image[at + 1], 0x6000, "a long branch");
    return at + 2 + ((image[at + 2] << 8) | image[at + 3]);
  };
  // The walkers the original table reaches with two directions held: up-right, down-right, down-left, up-left.
  const [ne, se, sw, nw] = [9, 10, 6, 5].map((e) => target(rom, e));
  // Entries: bit 0 up, bit 1 down, bit 2 left, bit 3 right; plus 16 while Nigel is confused, which swaps opposites.
  for (const [patch, up, right, down, left] of [
    [rule.patch, ne, se, sw, nw],
    [rule.more![0].patch, nw, ne, se, sw],
  ] as const) {
    assert.ok(patchFits(rom, patch));
    const m = new Genesis(rom, {});
    assert.equal(m.applyPatch(patch), "done");
    const want = new Map([
      [1, up],
      [2, down],
      [4, left],
      [8, right],
      [17, down],
      [18, up],
      [20, right],
      [24, left],
    ]);
    for (let e = 0; e < 32; e++) assert.equal(target(m.rom, e), want.get(e) ?? target(rom, e), `entry ${e}`);
    let changed = 0;
    for (let i = 0; i < rom.length; i++) if (m.rom[i] !== rom[i]) changed++;
    assert.ok(changed > 0 && changed <= 16, `${changed} bytes changed`);
    assert.equal(m.removePatch(patch.id), "done");
    assert.deepEqual(m.rom, rom, "taken off, the ROM is the original again");
  }
});

test("one direction walks, turns, jumps and stops exactly as its diagonal does in the original", { skip: !found, timeout: 400000 }, () => {
  assert.ok(rule);
  const rom = new Uint8Array(readFileSync(found!.path));
  const at: Record<string, MachineState> = {};
  opening(rom, (m, name) => (at[name] = m.snapshot()));
  for (const [hand, patch, map] of [
    ["up is up-right", rule.patch, RIGHT_HAND],
    ["up is up-left", rule.more![0].patch, LEFT_HAND],
  ] as const) {
    // Walk, let go, turn each way from each facing, then the same with jumps, then two directions held.
    const script: [number, string, string][] = [];
    for (const one of ["Up", "Left", "Down", "Right", "Up", "Down", "Left", "Right"] as const) {
      script.push([22, map[one], one], [9, "", ""]);
      script.push([40, map[one] + "+B", one + "+B"], [3, "", ""]);
      // A short tap, as when lining up with a ledge.
      script.push([1, map[one], one], [6, "", ""]);
    }
    for (const two of ["Up+Right", "Down+Right", "Down+Left", "Up+Left"]) script.push([20, two, two], [5, "", ""]);
    for (const place of ["landing", "cave"]) {
      const { plain, tweaked, rose } = pair(rom, at[place], patch, script, `${hand}, ${place}`);
      assert.notDeepEqual([tweaked.ram[0x5400], tweaked.ram[0x5401]], [at[place].ram[0x5400], at[place].ram[0x5401]], "Nigel moved");
      // A jump rises 28 units; walking on to higher ground can add to it.
      assert.ok(rose >= 28, `he left the ground (${rose} units up)`);
      assert.equal(plain.frame, tweaked.frame);
    }
    // The bag, and the talk at the cave door: the same buttons do the same on both, pad bytes included.
    const menu: [number, string, string][] = [];
    for (const b of ["Start", "Right", "Down", "Left", "Up", "C", "B", "Start", "B"]) menu.push([8, b, b], [40, "", ""]);
    assert.equal(pair(rom, at.landing, patch, menu, `${hand}, the bag`).window, 28, "the bag opened");
    // The talk box is open at the door: directions do nothing there, then C closes it.
    const talk: [number, string, string][] = [];
    for (const b of ["Up", "Right", "Down", "Left", "C"]) talk.push([12, b, b], [20, "", ""]);
    assert.equal(at["cave-door"].vdp.reg[18], 28, "the talk box is open at the door");
    const door = pair(rom, at["cave-door"], patch, talk, `${hand}, the talk at the door`);
    assert.equal(door.tweaked.vdp.reg[18], 3, "and C closed it");
    // Chosen while Up is held, the Tweak takes hold between two frames, and lets go the same way:
    // from then on the walk is the diagonal's, then the original single direction's again.
    for (const place of ["landing", "cave"]) {
      const player = new Genesis(rom, { sound: true });
      player.restore(at[place]);
      const frames = (machine: Genesis, n: number, buttons: string) => {
        machine.setButtons(0, buttonMask(buttons));
        for (let i = 0; i < n; i++) machine.runFrame();
      };
      frames(player, 7, "Up");
      const asDiagonal = new Genesis(rom, { sound: true });
      asDiagonal.restore(player.snapshot());
      assert.equal(player.applyPatch(patch), "done");
      for (let i = 0; i < 30; i++) {
        frames(player, 1, "Up");
        frames(asDiagonal, 1, map.Up);
        same(asDiagonal, player, `${hand}, ${place}: switched on while walking, frame ${i}`, true);
      }
      const asOriginal = new Genesis(rom, { sound: true });
      asOriginal.restore(player.snapshot());
      assert.equal(player.removePatch(patch.id), "done");
      assert.deepEqual(player.rom, rom, "switched off, the ROM is the original");
      for (let i = 0; i < 30; i++) {
        frames(player, 1, "Up");
        frames(asOriginal, 1, "Up");
        same(asOriginal, player, `${hand}, ${place}: switched off while walking, frame ${i}`, false);
      }
    }
  }
});

test("from power-on through the title and its menu the Tweak changes nothing", { skip: !found, timeout: 200000 }, () => {
  assert.ok(rule);
  const rom = new Uint8Array(readFileSync(found!.path));
  for (const patch of [rule.patch, rule.more![0].patch]) {
    // The first presses of the route: Start at the title, Down in its menu, Start.
    const script: [number, string, string][] = [
      [1500, "", ""],
      [8, "Start", "Start"],
      [300, "", ""],
      [8, "Down", "Down"],
      [80, "", ""],
      [8, "Up", "Up"],
      [80, "", ""],
      [8, "Down", "Down"],
      [80, "", ""],
      [8, "Start", "Start"],
      [400, "", ""],
    ];
    const plain = new Genesis(rom, { sound: true });
    const tweaked = new Genesis(rom, { sound: true });
    assert.equal(tweaked.applyPatch(patch), "done");
    for (const [frames, buttons] of script) {
      plain.setButtons(0, buttonMask(buttons));
      tweaked.setButtons(0, buttonMask(buttons));
      for (let i = 0; i < frames; i++) {
        plain.runFrame();
        tweaked.runFrame();
      }
      same(plain, tweaked, `power-on, after "${buttons}"`, false);
    }
  }
});
