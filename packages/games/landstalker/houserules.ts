// Landstalker's Tweaks. Off, the ROM is the cartridge's.
//
// Straight steering. The game walks along four lines only, the diagonals of the picture. Its
// walking routine takes the pad's four direction bits as an index into a table of 32 branches
// (HandleDirectionalControl in the public disassembly, lordmir/landstalker_disasm,
// code/gamelogic/playermovement.asm). Two directions held go straight to one of four walkers. One
// direction alone goes through a small routine that picks between two walkers by the way Nigel
// faces, so the same press can walk two different ways. The Tweak points each single direction
// at one walker, always the same: the branch the original takes for the matching diagonal. The
// walkers, the jump, the menus and the pad are untouched, so a single press is the original
// diagonal press in every respect.
//
// The second half of the table is used while Nigel is confused, and swaps opposite directions;
// its single-direction entries are repointed the same way, so confusion still reverses the pad.

// The French fan translation walks by a table of its own (builds.ts, `ownWalkTable`) and already
// gives each single direction one walker, Up being up-left. There the same choices repoint that
// table, so "Up walks up-right" works and "Original" stays the translation's own.

import type { HouseRule } from "../../machine/src/game.ts";
import type { RomEdit, RomPatch } from "../../machine/src/patch.ts";
import { ownWalkTable } from "./builds.ts";

/** The table: 32 entries of `bra.w`, 4 bytes each. Entry = up 1, down 2, left 4, right 8, plus 16 while confused. */
const TABLE = 0x1936;
/** The routines that choose a walker for one direction alone. */
const ONE = { up: 0x19b8, right: 0x19dc, down: 0x1a00, left: 0x1a24 };
/** The four walkers, by where they go on the picture. */
const WALK = { upRight: 0x1a48, downRight: 0x1c5c, downLeft: 0x1df2, upLeft: 0x1f7c };

const branch = (from: number, to: number) => [0x60, 0x00, ((to - from - 2) >> 8) & 255, (to - from - 2) & 255];
function entry(index: number, was: number, now: number): RomEdit {
  const at = TABLE + index * 4;
  return { at, expect: branch(at, was), put: branch(at, now) };
}
type Walks = [up: number, right: number, down: number, left: number];
/** The pad's reader, held as the cartridge has it: a copy that walks by some other routine is refused, not patched in vain. */
const PAD_READER: RomEdit = { at: 0x18fc, expect: [0x10, 0x39, 0, 0xff, 0x0f, 0x8e], put: [0x10, 0x39, 0, 0xff, 0x0f, 0x8e] };
function steer(id: string, [up, right, down, left]: Walks): RomPatch {
  return {
    id,
    edits: [
      PAD_READER,
      entry(1, ONE.up, up),
      entry(2, ONE.down, down),
      entry(4, ONE.left, left),
      entry(8, ONE.right, right),
      entry(17, ONE.down, down),
      entry(18, ONE.up, up),
      entry(20, ONE.right, right),
      entry(24, ONE.left, left),
    ],
  };
}

/** The same choice on a copy with its own table of 32 addresses; null where the game's table is in use. */
const steerOwn =
  (id: string, [up, right, down, left]: Walks) =>
  (rom: Uint8Array): RomPatch | null => {
    const table = ownWalkTable(rom);
    if (table === null) return null;
    const to: [number, number][] = [[1, up], [2, down], [4, left], [8, right], [17, down], [18, up], [20, right], [24, left]]; // biome-ignore format: one line, as the table above
    return {
      id,
      edits: to.map(([index, walker]) => {
        const at = table + index * 4;
        return { at, expect: [...rom.subarray(at, at + 4)], put: [0, 0, walker >> 8, walker & 255] };
      }),
    };
  };

const UP_RIGHT: Walks = [WALK.upRight, WALK.downRight, WALK.downLeft, WALK.upLeft];
const UP_LEFT: Walks = [WALK.upLeft, WALK.upRight, WALK.downRight, WALK.downLeft];

export const steering: HouseRule = {
  id: "steering",
  label: "Straight steering",
  normal: "Original",
  changed: "Up walks up-right",
  hint: "One direction alone always walks the same way, and the other three follow round from Up. Two directions together work as before.",
  patch: steer("steering", UP_RIGHT),
  patchFor: steerOwn("steering", UP_RIGHT),
  more: [
    {
      value: "left",
      label: "Up walks up-left",
      patch: steer("steering-left", UP_LEFT),
      patchFor: steerOwn("steering-left", UP_LEFT),
    },
  ],
};

export const houseRules: HouseRule[] = [steering];
