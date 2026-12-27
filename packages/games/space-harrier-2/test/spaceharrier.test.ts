// What the Controls page promises, by scripted buttons on the cartridge on this computer.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { buttonMask, Genesis } from "../../../machine/src/genesis.ts";
import { gameFor } from "../../index.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { game } from "../module.ts";

const path = findGames().find((g) => g.known.game.id === game.id && g.identity.support === "supported")?.copies?.[0]?.path;
const rom = path ? cartridgeImage(new Uint8Array(readFileSync(path))) : undefined;

/** Pieces on the screen, by the chip's own list. */
function pieces(m: Genesis): number {
  const { vram, reg } = m.vdp;
  const table = (reg[5] & 0x7e) << 9;
  let count = 0;
  for (let n = 0, i = 0; n < 80; n++) {
    const y = (((vram[table + i * 8] << 8) | vram[table + i * 8 + 1]) & 511) - 128;
    if (y > -32 && y < 224) count++;
    i = vram[table + i * 8 + 3] & 127;
    if (!i) break;
  }
  return count;
}

test("A on the title opens the game's settings, and with Rapid fire on a held button keeps firing", { skip: !rom }, () => {
  assert.equal(gameFor(rom!).known.game.id, "space-harrier-2");
  const held = (rapid: boolean): number => {
    const m = new Genesis(rom!, { sound: true });
    const taps: Record<number, string> = {
      790: "A",
      960: "Down",
      990: "Down",
      1020: "B",
      1100: "B",
      1150: "Down",
      1180: "Down",
      1220: "B",
    };
    if (rapid) taps[1060] = "Right";
    let most = 0;
    for (let f = 0; f < 2300; f++) {
      const start = f >= 1300 && f < 1900 && f % 100 < 5;
      m.setButtons(
        0,
        buttonMask(f >= 2100 ? "B" : start ? "Start" : taps[Math.floor(f / 10) * 10] && f % 10 < 4 ? taps[Math.floor(f / 10) * 10] : ""),
      );
      m.runFrame();
      if (f === 930) assert.equal(m.ram[0xf001], 5, "the settings are open");
      if (f >= 2200) most = Math.max(most, pieces(m));
    }
    return most;
  };
  const [on, off] = [held(true), held(false)];
  assert.ok(on >= off + 6, `${on} pieces with rapid fire, ${off} without`);
});
