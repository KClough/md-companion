// Spoilers: flies into stage 1 from above and from the side by scripted presses. The Weapons page against
// the running game: the weapon it marks is the one fired, and one hit takes the harm it gives.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { arms } from "../status.ts";

const u16 = (ram: Uint8Array, at: number) => (ram[at] << 8) | ram[at + 1];

function fly(m: Genesis, frames: number, keys: string, each?: () => void): void {
  m.setButtons(0, keys ? buttonMask(keys) : 0);
  for (let i = 0; i < frames; i++) {
    m.runFrame();
    each?.();
  }
}

// The kinds of shot seen with slots 0 and 1, their upgrades, and slots 2 to 5: top view, then side view.
const SETS = [
  [0, 0],
  [1, 0],
  [0, 1],
  [1, 1],
  [2, 1],
  [3, 1],
  [4, 1],
  [5, 1],
];
const KINDS = [
  [[1, 2], [1, 2], [1, 3], [1, 2], [1, 4], [1, 2], [1, 6], [5]],
  [[1], [1, 2], [6], [4], [1, 9, 10], [1, 11, 12], [1, 3], [5]],
];

test("Thunder Force II: the marked weapon is the one fired, and a hit takes what the page says", (t) => {
  const found = findGames().filter((g) => g.known.game.id === "thunder-force-2" && g.identity.support === "supported");
  const us = found.find((g) => /\(U\)/.test(g.path)) ?? found[0];
  if (!us) return t.skip("ROM not present");
  const rom = cartridgeImage(new Uint8Array(readFileSync(us.path)));
  let hits = 0;
  for (const view of [0, 1]) {
    const m = new Genesis(rom, { sound: true });
    fly(m, 650, "");
    m.ram[0x9827] = view;
    fly(m, 10, "Start");
    fly(m, 650, "");
    fly(m, 30, "Right");
    const start = m.snapshot();
    for (const [i, [slot, up]] of SETS.entries()) {
      m.restore(start);
      const flags = view ? 0x99f6 : 0x99ea;
      for (let n = 0; n < 6; n++) m.ram[flags + n] = n === slot ? up : 0;
      m.ram[view ? 0x99f5 : 0x99e9] = slot;
      const seen = new Set<number>();
      fly(m, 40, "B", () => {
        for (let at = 0x8100; at < 0x8600; at += 0x40) {
          const kind = u16(m.ram, at + 2);
          // 7 and 8 are what a shot turns into once it has hit.
          if (m.ram[at] && kind !== 7 && kind !== 8) seen.add(kind);
        }
      });
      const card = arms(m.ram, rom)!.cards.find((c) => c.using)!;
      assert.deepEqual(
        [...seen].sort((a, b) => a - b),
        KINDS[view][i],
        `view ${view} ${card.name}`,
      );
    }

    // One hit: every live enemy is given strength 1000 before each frame, so that it lives through the
    // hit and the loss can be read. Losses of 1 or 2 are the ship flying into it ($414A).
    m.restore(start);
    const losses = new Set<number>();
    const watch = () => {
      for (let at = 0x8a00; at < 0x9400; at += 0x40) {
        if (!m.ram[at]) continue;
        const now = u16(m.ram, at + 12);
        if (now > 900 && now < 998) losses.add(1000 - now);
        m.ram[at + 12] = 1000 >> 8;
        m.ram[at + 13] = 1000 & 0xff;
      }
    };
    for (const keys of ["B", "B+Up", "B+Down"]) fly(m, 150, keys, watch);
    const harm = Number(arms(m.ram, rom)!.cards[0].harm);
    console.log("view", view, "losses", [...losses].join(","), "page", harm);
    if (!losses.size) continue;
    assert.ok(losses.has(harm) && [...losses].every((l) => l % harm === 0), `view ${view}: ${[...losses]} against ${harm}`);
    hits++;
  }
  assert.ok(hits, "no enemy lived through a hit: nothing was proved");
});
