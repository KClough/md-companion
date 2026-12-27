// Spoilers: flies into Hydra by scripted presses. The Weapons page against the running game:
// the weapon it marks is the one fired, and one hit takes the harm it gives.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { arms } from "../status.ts";

const u16 = (ram: Uint8Array, at: number) => (ram[at] << 8) | ram[at + 1];

function fly(m: Genesis, script: string, each?: () => void): void {
  for (const item of script.split(/\s+/)) {
    const [frames, keys] = item.split(":");
    m.setButtons(0, keys ? buttonMask(keys) : 0);
    for (let i = 0; i < Number(frames); i++) {
      m.runFrame();
      each?.();
    }
  }
}

test("Thunder Force III: the marked weapon is the one fired, and a hit takes what the page says", (t) => {
  const found = findGames().find((g) => g.known.game.id === "thunder-force-3" && g.identity.support === "supported");
  if (!found) return t.skip("ROM not present");
  const rom = cartridgeImage(new Uint8Array(readFileSync(found.path)));
  const m = new Genesis(rom, { sound: true });
  fly(m, "600 8:Start 60 8:Start 550");
  const start = m.snapshot();

  // Each of the seven weapons: set as held and chosen, B held, and the kinds of new shots.
  for (const [slot, bits, ...kinds] of [
    [0, 0, 4],
    [1, 0, 6, 7],
    [0, 1, 5],
    [1, 2, 8, 9],
    [2, 4, 10, 11],
    [3, 8, 4, 14, 15],
    [4, 16, 18],
  ]) {
    m.restore(start);
    m.ram[0xf2bd] = bits;
    m.ram[0xf2bb] = slot;
    const seen = new Set<number>();
    fly(m, "40:B", () => {
      for (let at = 0xaa00; at < 0xae00; at += 0x40) if (u16(m.ram, at) && u16(m.ram, at + 2) >= 4) seen.add(u16(m.ram, at + 2));
    });
    const card = arms(m.ram, rom)!.cards.find((c) => c.using)!;
    assert.deepEqual(
      [...seen].sort((a, b) => a - b),
      kinds,
      card.name!,
    );
  }

  // One hit: the smallest amount any enemy lost while Twin Shot fired.
  m.restore(start);
  const before = new Map<number, number>();
  let least = 0xffff;
  fly(m, "200:B 100:Up+B 200:Down+B 100:Up+B 200:B", () => {
    for (let at = 0xb100; at < 0xc000; at += 0x60) {
      const now = m.ram[at] & 0x7f ? u16(m.ram, at + 4) : -1;
      const was = before.get(at);
      if (was !== undefined && now >= 0 && was - now > 0) least = Math.min(least, was - now);
      before.set(at, now);
    }
  });
  const twin = arms(m.ram, rom)!.cards[0].harm;
  assert.equal(String(least), twin);
});
