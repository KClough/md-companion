// The Tweaks of Crusader of Centy / Soleil. Addresses are the US version's, each checked
// on the running game. The place where a frame's step is made was first pointed out by the
// public Crusader of Centy Recomp (github.com/OriginalSwayze/crusader-of-centy-recomp).

import type { HouseRule } from "../../machine/src/game.ts";
import type { RomPatch } from "../../machine/src/patch.ts";
import { balancer } from "../shared/balanced.ts";
import { bytes, ff, firstFitting } from "../shared/relocate.ts";

/** Unused $FF bytes near the end of every version ($1F7AFD to $1F7FFF): the new code, then the word that keeps the sum. */
const CAVE = 0x1f7d00;
const SPARE = 0x1f7efe;

/**
 * Where the frame's step is made, per version, with the address of the sine table it names: US; the
 * European ones and the Spanish copy; Japan; Korea. The code around it is the same in all, moved.
 */
const STEPS = [
  { at: 0x919e, table: 0x33ee2 },
  { at: 0x91c2, table: 0x33f06 },
  { at: 0x93b2, table: 0x33dbc },
  { at: 0x937c, table: 0x340b0 },
];
/** The bytes replaced: speeds stored, the slide kept to 8 pixels (a call), sine and cosine read, the first speed read back. */
const LENGTH = 36;

const hex = (n: number) => n.toString(16).padStart(8, "0");
/** One axis of the slide ($AC3A or $AC3E in d0 or d1) kept to 8 pixels, as the game's own routine does it. */
const slide = (load: string, compare: string, set: string) =>
  `${load} 6700 002a 6d00 0016 ${compare} 0008 0000 6f00 001c ${set} 0008 0000 6000 0012 ` +
  `${compare} fff8 0000 6c00 0008 ${set} fff8 0000`;

/**
 * The hero on foot has a speed on each axis ($AC5E, $AC60: at most 12 on plain ground) and each
 * frame moves (speed + 5) x 64 x the sine or cosine of his direction / 2, in 1/65536 pixel: 2.1
 * pixels at 12. A running partner raises the 12 to 24 (3.6 pixels). The new code scales the sine
 * and cosine by 29/17, which at 12 gives the running partner's step, a speed the game's own walls,
 * doors and camera already work at. It stays under 4 pixels, where walls start to bounce the hero.
 * The speeds themselves are left alone, so letting go is normal walking on the next step.
 *
 * The game reads the six-button pad itself and keeps X, Y and Z in the low three bits of $F803,
 * and nothing in play looks at them. On a three-button pad they stay 0.
 *
 * In a crowded room the game already drops frames, and a few more cycles can drop another. So the
 * new code does the replaced work itself, the called routine included: what that saves pays for the
 * two jumps and the test, and with no extra button held the step takes exactly the game's cycles.
 *
 * Every word tested is 0 while the hero walks on plain ground under the player's control; with any
 * of them set he walks at the game's own speed.
 */
const fastStep = (table: number, back: number) =>
  bytes(
    "3e00 48b8 0003 ac5e" + // move.w d0,d7 / movem.w d0-d1,($AC5E).w   the speeds stored
      slide("2038 ac3a", "0c80", "203c") +
      slide("2238 ac3e", "0c81", "223c") +
      "48f8 0003 ac3a" + // movem.l d0-d1,($AC3A).w
      `3838 ac4c d844 49f9 ${hex(table)} d8c4` + // the direction's place in the table, in a4
      "3a14 382c 0080" + // move.w (a4),d5 / move.w $80(a4),d4   sine and cosine
      "4a38 f803 6700 008a" + // tst.b ($F803).w / beq.w done       nothing more unless an extra button is held
      "7e07 ce38 f803 677c" + // moveq #7,d7 / and.b ($F803).w,d7 / beq read     X, Y or Z, not Mode
      "7e0f ce38 f802 6774" + // moveq #15,d7 / and.b ($F802).w,d7 / beq read    a direction held?
      "2e38 b0a4" + // move.l ($B0A4).w,d7   floor and control: ice, no attack, no jump, locked, led by the game
      "8e78 ac06" + // or.w ($AC06).w,d7     what the hero is doing: jump, fall, hurt, climb...
      "8e78 ac74" + // or.w ($AC74).w,d7     in the air
      "8e78 ac98" + // or.w ($AC98).w,d7     no steering in this jump
      "8e78 ac9c" + // or.w ($AC9C).w,d7     over or under something
      "8e78 b0be" + // or.w ($B0BE).w,d7     sword swung or thrown
      "8e78 b0c4" + // or.w ($B0C4).w,d7     sword charging
      "8e78 b5f8" + // or.w ($B5F8).w,d7     attack button at work
      "8e78 b0e4" + // or.w ($B0E4).w,d7     facing held by C
      "8eb8 b0ea" + // or.l ($B0EA).w,d7     a partner's speed; slow ground
      "8e78 b0f4" + // or.w ($B0F4).w,d7     being knocked about
      "8e78 b0f8" + // or.w ($B0F8).w,d7     standing on an object
      "8e78 b128" + // or.w ($B128).w,d7     inside a moving box
      "8eb8 ac2a 8eb8 ac2e" + // or.l ($AC2A).w,d7 / or.l ($AC2E).w,d7   carried
      "8eb8 ac3a 8eb8 ac3e" + // or.l ($AC3A).w,d7 / or.l ($AC3E).w,d7   pushed or sliding
      "4a87 662c" + //           tst.l d7 / bne read
      "3e38 ac5e 0647 000c 0c47 0018 621e" + // move.w ($AC5E).w,d7 / addi.w #12,d7 / cmpi.w #24,d7 / bhi read
      "3e38 ac60 0647 000c 0c47 0018 6210" + // the same for $AC60: neither speed over 12, either way
      "cbfc 001d 8bfc 0011" + // muls.w #29,d5 / divs.w #17,d5
      "c9fc 001d 89fc 0011" + // muls.w #29,d4 / divs.w #17,d4
      "3e38 ac5e" + //     read: move.w ($AC5E).w,d7
      `4a47 4ef9 ${hex(back)}`, // done: tst.w d7 / jmp back   the first speed and its flags
  );

/** The game adds up its ROM at start and stops on another sum. */
const keepSum = balancer(2, 0xffff);
/** One patch per version, in the order of STEPS. */
export const FAST_WALKING: RomPatch[] = STEPS.map(({ at, table }) => {
  const code = fastStep(table, at + LENGTH);
  const was = bytes(`31c0 ac5e 31c1 ac60 6100 011a 3838 ac4c d844 49f9 ${hex(table)} d8c4 3a14 382c 0080 3e38 ac5e`);
  return keepSum(
    "fast-walking",
    [
      { at, expect: was, put: [...bytes(`4ef9 ${hex(CAVE)}`), ...was.slice(6)] },
      { at: CAVE, expect: ff(code.length), put: code },
    ],
    SPARE,
  );
});

export const houseRules: HouseRule[] = [
  {
    id: "walking",
    label: "Walking speed",
    normal: "Normal",
    changed: "Fast while held",
    hint: "Hold {X} to walk faster on plain ground. Attacks, jumps and scenes keep their speed.",
    // The game reads X, Y and Z itself and does nothing with them in play.
    sixButton: true,
    // The face button A, B and C leave free.
    defaultButtons: { pad: { X: ["3"] }, keys: { X: ["KeyF"] } },
    patch: FAST_WALKING[0]!,
    patchFor: (rom) => firstFitting(rom, FAST_WALKING),
  },
];
