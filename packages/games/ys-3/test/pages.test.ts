// The Map's marks, the Goals and the Foes page's figures, read from both cartridges with a made-up work RAM:
// every step of the story must have a way that leads to it, or the page would send nobody anywhere.

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import { cartridgeImage } from "../../romfile.ts";
import { MAIN } from "../../shared/localdata.ts";
import { CRYSTAL, chestsOf, route, waysOf } from "../areas.ts";
import { cartridge, foesView, ringsView } from "../compare.ts";
import { storyNow } from "../story.ts";

const FILES = {
  us: "Ys III - Wanderers from Ys (U) [!].gen",
  re: "Ys III (USA) [T-En by Plombo v1.1] [Retranslated].md",
};
/** What each step of the story leaves behind: a flag's address and bit, or a thing; and the area Adol is in then. */
const STORY: [step: [number, number] | number, area: number][] = [
  [[0xe2e7, 1], 1],
  [25, 27],
  [1, 26],
  [[0xe2ec, 0], 13],
  [[0xe2e7, 2], 32],
  [[0xe2ed, 2], 52],
  [27, 61],
  [[0xe2ed, 5], 49],
  [[0xe2e8, 4], 48],
  [[0xe2ec, 6], 0],
  [[0xe2ec, 2], 31],
  [[0xe2e8, 3], 23],
  [[0xe2e7, 3], 31],
  [[0xe2ef, 5], 71],
  [[0xe2e8, 2], 76],
  [[0xe2ef, 3], 72],
  [[0xe2e8, 1], 79],
  [[0xe2f1, 4], 0],
  [[0xe2e7, 4], 1],
  [30, 99],
  [[0xe2e9, 7], 103],
  [[0xe2f0, 3], 104],
  [31, 111],
  [32, 109],
  [[0xe2e9, 5], 83],
  [[0xe2e7, 5], 31],
  [[0xe2f2, 6], 122],
  [[0xe2e9, 4], 131],
];

for (const [copy, file] of Object.entries(FILES)) {
  const path = resolve(MAIN, "genesis-roms", file);
  const rom = existsSync(path) ? cartridgeImage(new Uint8Array(readFileSync(path))) : null;

  test(`${copy}: ten chests, and a way from each step of the story to the next`, (t) => {
    if (!rom) return t.skip("no cartridge file");
    const found = [...chestsOf(rom)].map(([area, chests]) => [area, chests.map((c) => c.thing)]);
    assert.deepEqual(found, [
      [6, [26]],
      [14, [15]],
      [17, [CRYSTAL]],
      [19, [28]],
      [20, [7]],
      [42, [11]],
      [97, [14]],
      [102, [9]],
      [113, [19]],
      [114, [4]],
    ]);
    assert.equal(waysOf(rom)[1]!.length, 6, "the bridge and the five houses of the street");
    const ram = new Uint8Array(0x10000);
    const told = cartridge(rom)!;
    const goalAreas = [27, 26, 13, 32, 43, 61, 49, 48, 49, 31, 23, 31, 71, 76, 72, 79, 78, 1, 99, 103, 104, 111, 109, 118, 31, 122, 130];
    STORY.forEach(([step, area], i) => {
      if (typeof step === "number") ram[0xe2b6 + step] = 0x80;
      else ram[step[0]]! |= 1 << step[1];
      // The guardian's prize and the flag of its defeat come together.
      if (step === 30) ram[0xe2e8]! |= 1;
      if (step === 31) ram[0xe2e9]! |= 1 << 6;
      const v = storyNow(rom, told, "", ram, area);
      assert.equal(v.done, i + 1, `step ${i + 1}`);
      const goal = goalAreas[i];
      // The last steps move by themselves.
      if (goal === undefined || goal === area) return;
      assert.ok(route(rom, ram, area, [goal]) && v.next, `a way on after step ${i + 1}`);
    });
  });

  test(`${copy}: a foe's line and the rings, in the figures of now`, (t) => {
    if (!rom) return t.skip("no cartridge file");
    const ram = new Uint8Array(0x10000);
    const word = (at: number, v: number) => {
      ram[at] = v >> 8;
      ram[at + 1] = v & 255;
    };
    for (const [at, v] of [
      [0xe296, 50],
      [0xe298, 60],
      [0xe29a, 64],
      [0xe29e, 30],
      [0xe2a0, 20],
    ] as const)
      word(at, v);
    // Two of the shaft's walkers, one hurt, and a guardian.
    for (const [i, first, type, hp, xp, attack, defence, gold] of [
      [0, 0x80, 19, 30, 10, 30, 13, 6],
      [1, 0x80, 19, 12, 10, 30, 13, 6],
      [2, 0x84, 26, 200, 0, 70, 20, 0],
    ] as const) {
      const a = 0xe300 + 94 * i;
      ram[a] = first;
      for (const [o, v] of Object.entries({ 4: type, 30: type === 26 ? 255 : 30, 32: hp, 34: xp, 36: attack, 38: defence, 50: gold }))
        word(a + Number(o), v);
    }
    const need = cartridge(rom)!.experience[1]!;
    const v = foesView(ram, rom)!;
    assert.deepEqual(v.foes, [{ type: 19, count: 2, hp: 30, blows: 2, harm: 20, experience: 10, gold: 12, need: Math.ceil(need / 10) }]);
    assert.deepEqual(v.guardian, { type: 26, hp: 200, max: 255, blow: 10, thrust: 15, harm: 60 });
    // The Power Ring put on: blows count twice; 64 power at one every 32 frames is 34 seconds.
    ram[0xe2b6 + 15] = 0xc0;
    assert.equal(foesView(ram, rom)!.foes[0]!.blows, 1);
    assert.equal(ringsView(ram, rom)!.rings[0]!.now, "0:34");
  });
}
