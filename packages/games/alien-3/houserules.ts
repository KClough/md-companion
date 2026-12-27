// For both US/Europe revisions. The addresses in these comments are revision 01's.
//
// The places were found from the public Game Genie list for this game (gamegenie.com), whose codes
// were made for revision 00, then found again in revision 01 by the bytes around them and read
// instruction by instruction. Revision 00 has the same code: $C earlier at the clock, $FA earlier at
// the weapons and in the same place at the lives. Each change is a short branch over whole instructions or the
// immediate of a `move` the game already makes.
//
// The game checks itself on the way to the title: $25B6 (called at $C18C) adds up the ROM as words
// from $200 to the end and compares the sum with the header word at $18E. Each Tweak keeps the sum
// with one more edit in a word its own branch skips, so each can be on alone or with the others.

import type { HouseRule } from "../../machine/src/game.ts";
import { type RomPatch, patchFits } from "../../machine/src/patch.ts";
import { balancer } from "../shared/balanced.ts";
import { bytes } from "../shared/relocate.ts";

// A `bra.s` of `skip` bytes in place of the instruction word at `at`.
const over = (at: number, expect: string, skip = 2) => ({ at, expect: bytes(expect), put: [0x60, skip] });

/**
 * A slower mission clock: $10568 sets the frames per clock second ($FF0864) to 50 on a PAL console
 * and 60 on an NTSC one; $10598 counts frames up to it before $105BE takes a second off the clock.
 * Both become twice as long. The `bra.w` between the two becomes a `bra.s`, freeing the word after
 * it for the sum. $10568 runs as a level starts, so a level already under way keeps its pace.
 */
const slowClock = (at: number) =>
  balancer(2, 0x0008)(
    "slow-clock",
    [
      { at: at + 0xe, expect: bytes("0032"), put: bytes("0064") },
      { at: at + 0x12, expect: bytes("6000"), put: bytes("6008") },
      { at: at + 0x18, expect: bytes("003c"), put: bytes("0078") },
    ],
    at + 0x14,
  );
export const SLOW_CLOCK = slowClock(0x10568);
export const SLOW_CLOCK_REV00 = slowClock(0x1055c);

/**
 * Ammunition never spent: each weapon takes one off its packed-decimal count with two `sbcd`s
 * ($FF0844 pulse rifle, $FF0846 flame thrower, $FF0848 grenade launcher, $FF084A hand grenades;
 * the hand grenades have two throws). A branch skips both; the first skipped one keeps the sum.
 */
const fullAmmo = (rifle: number, ...others: number[]) =>
  balancer(2, 0x8308)(
    "full-ammo",
    [rifle, ...others].map((at) => over(at, "8308")),
    rifle + 2,
  );
export const FULL_AMMO = fullAmmo(0x21928, 0x2179c, 0x21202, 0x213d8, 0x215da);
export const FULL_AMMO_REV00 = fullAmmo(0x2182e, 0x216a2, 0x21108, 0x212de, 0x214e0);

/**
 * Lives never lost: both ends of a life ($84E and $8CE) take one from the lives word ($FF090A) and
 * end the game at none; a branch goes on to the restart of the level instead. The skipped `ble.w`
 * at $852 keeps the sum.
 */
export const KEEP_LIVES = balancer(2, 0x6f00)("keep-lives", [over(0x84e, "536e", 6), over(0x8ce, "536e", 6)], 0x852);

const orRev00 = (patch: RomPatch) => (rom: Uint8Array) => (patchFits(rom, patch) ? patch : null);

export const HOUSE_RULES: HouseRule[] = [
  {
    id: "clock",
    label: "Time",
    normal: "Normal",
    changed: "Doubled",
    hint: "Each level's time lasts twice as long.",
    patch: SLOW_CLOCK,
    patchFor: orRev00(SLOW_CLOCK_REV00),
  },
  {
    id: "ammo",
    label: "Ammunition",
    normal: "Normal",
    changed: "Infinite",
    hint: "Firing costs no ammunition.",
    patch: FULL_AMMO,
    patchFor: orRev00(FULL_AMMO_REV00),
  },
  { id: "lives", label: "Lives", normal: "Normal", changed: "Infinite", hint: "You keep all your lives when you die.", patch: KEEP_LIVES },
];
