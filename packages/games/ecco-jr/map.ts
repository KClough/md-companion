// Ecco Jr.'s level map panel: what the shared map (shared/eccomap.ts) needs from this game. Pure
// reads.
//
// The level and the guard are the wide view's (wideview.ts): plane A's context gives the level's
// size in 128-pixel blocks and its position, `layoutEntry` the cells, `inPlay` the guard. Positions
// run a whole level past the map (the first level's camera from 14,720 on a 14,720-pixel map):
// everything here is taken modulo the map. Seen in the running game:
//   - the dolphin's middle is the word pair at $FFB21A (x) and $FFB21E (y), world pixels in the
//     high halves of 16.16 longs; $FFB0F0 and $FFB170 are points ahead of and behind it;
//   - his facing is the byte at $FFB252, a whole turn in 256 steps, 0 east and 64 south.
// A level is told from another by where its two block maps are and how big they are.

import type { Genesis } from "../../machine/src/genesis.ts";
import type { EccoMapFacts } from "../shared/eccomap.ts";
import { eccoMapWatch, wrap } from "../shared/eccomap.ts";
import { BLOCK_TABLE, CTX_A, CTX_B, HEIGHT, MAP, POS_X, POS_Y, WIDTH, inPlay, layoutEntry } from "./wideview.ts";
import { u16 as word, u32 as long } from "../shared/bytes.ts";

export const ECCO_X = 0xb21a;
export const ECCO_Y = 0xb21e;
export const FACING = 0xb252;

const signed = (n: number) => (n & 0x8000 ? n - 0x10000 : n);

/** A context's map size in cells, or null. */
function cells(ram: Uint8Array, ctx: number): [number, number] | null {
  const w = word(ram, ctx + WIDTH);
  const h = word(ram, ctx + HEIGHT);
  if (w === 0 || h === 0 || w > 256 || h > 256) return null;
  return [w * 16, h * 16];
}

/** The copy of the level that holds the context's picture, along one axis. */
function copy(ram: Uint8Array, ctx: number, at: number, size: number): number {
  return Math.floor(signed(word(ram, ctx + at)) / (size * 8));
}

/** The facing byte as degrees on the map, 0 east and 90 south. */
export function facingDegrees(byte: number): number {
  return Math.round((byte * 360) / 256) % 360;
}

/** Changes whenever another level is put in memory. */
export function levelKey(ram: Uint8Array): string {
  const parts = [long(ram, BLOCK_TABLE)];
  for (const ctx of [CTX_A, CTX_B]) parts.push(long(ram, ctx + MAP), word(ram, ctx + WIDTH), word(ram, ctx + HEIGHT));
  return parts.map((n) => (n >>> 0).toString(16)).join(".");
}

export const JR_MAP: EccoMapFacts = {
  levelSize(ram) {
    const c = cells(ram, CTX_A);
    return c ? [c[0] * 8, c[1] * 8] : null;
  },
  cell(rom, ram, layer, cellX, cellY) {
    const ctx = layer ? CTX_B : CTX_A;
    const c = cells(ram, ctx);
    if (!c) return 0;
    return layoutEntry(rom, ram, layer, cellX + copy(ram, ctx, POS_X, c[0]) * c[0], cellY + copy(ram, ctx, POS_Y, c[1]) * c[1]);
  },
  camera(ram) {
    const c = cells(ram, CTX_A);
    const x = signed(word(ram, CTX_A + POS_X));
    const y = signed(word(ram, CTX_A + POS_Y));
    return c ? [wrap(x, c[0] * 8), wrap(y, c[1] * 8)] : [x, y];
  },
  ecco(ram) {
    const c = cells(ram, CTX_A);
    if (!c) return null;
    return {
      x: wrap(signed(word(ram, ECCO_X)), c[0] * 8),
      y: wrap(signed(word(ram, ECCO_Y)), c[1] * 8),
      angle: facingDegrees(ram[FACING]),
    };
  },
  inPlay: (machine: Genesis) => inPlay(machine),
  // No rock rule is known for this game: the map shows the level's colours only.
  rockLines: 0,
  levelKey,
};

/** The game module's watcher: the map's picture, built on the machine from video memory. */
export const watch = eccoMapWatch(JR_MAP, (ram) => cells(ram, CTX_B));
