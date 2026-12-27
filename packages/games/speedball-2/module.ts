// Speedball 2: Brutal Deluxe (Mega Drive and Genesis, 1991): the catalogue line with second-screen
// pages. The watchers send which screen is up (screen.ts) and, in a match, the whole pitch in the
// game's own art; the pages (companion/pagepanels.ts) read the rest from work RAM (facts.ts). Pure.

import type { GameModule } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { speedball2 } from "../catalogue/games.ts";
import { artMapWatch } from "../shared/artmap.ts";
import { u16, u8 } from "../shared/bytes.ts";
import { isDark } from "../shared/fog.ts";
import { PITCH, knownCartridge } from "./facts.ts";
import { screenOf, screenWatch } from "./screen.ts";
import { wideView } from "./wideview.ts";

const inMatch = (m: Genesis) => screenOf(m.ram, m.cpu.r[15]! >>> 0) === "match";

/**
 * The pitch as the cartridge lays it out: 20 x 36 blocks of 4 x 4 cells, bit 7 of a block's number for
 * one upside down. The copy in work RAM also holds coins, power-ups and domes, whose tiles change as the
 * view moves; the page draws those itself.
 */
const BLOCKS_ROM = 0x2e0ec;
const CELLS_ROM = 0x2b23e;
export function pitchCell(rom: Uint8Array, x: number, y: number): number {
  const block = u8(rom, BLOCKS_ROM + (y >> 2) * 20 + (x >> 2));
  const flip = block & 0x80;
  const row = flip ? 3 - (y & 3) : y & 3;
  return u16(rom, CELLS_ROM + (block & 0x7f) * 32 + (row * 4 + (x & 3)) * 2) ^ (flip ? 0x1000 : 0);
}
const pitchWatch = artMapWatch({
  areaSize: () => [PITCH.width, PITCH.height],
  areaKey: () => "pitch",
  inPlay: (m) => inMatch(m) && !isDark(m),
  cell: (rom, _ram, _layer, x, y) => pitchCell(rom, x, y),
});

export const game: GameModule = {
  ...speedball2,
  wideView,
  watch(machine, feed) {
    if (!knownCartridge(machine.rom)) return { afterFrame() {}, reset() {} };
    const parts = [screenWatch(machine, feed), pitchWatch(machine, feed)];
    return {
      afterFrame: () => {
        for (const p of parts) p.afterFrame();
      },
      reset: () => {
        for (const p of parts) p.reset();
      },
    };
  },
};
