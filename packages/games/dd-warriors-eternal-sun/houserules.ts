// The game does not check its ROM (the patched ROM boots to play; test/module.test.ts). The
// experience place was found from the record's experience field (panels.ts); the shop place
// comes from the public Game Genie list for this game (codehut.gshi.org/DDGG.txt), decoded and read
// instruction by instruction. Each change is one whole instruction. Only a Tweak seen working is
// offered: the shop one is not.

import type { HouseRule } from "../../machine/src/game.ts";
import type { RomPatch } from "../../machine/src/patch.ts";
import { bytes } from "../shared/relocate.ts";

/**
 * Experience: when a monster falls, the routine at $13DE4 takes the long at +$58 of its record,
 * doubles it (`add.l d0,d0`) and adds it to the long $FFA39A, which is later added to +$58 of
 * every living character ($555E). The `add.l d0,d0` becomes `lsl.l #2,d0`: four times instead of
 * twice, so every fight gives double. The next instruction adds d0 to memory, so no flag is read.
 */
export const DOUBLE_EXPERIENCE: RomPatch = {
  id: "double-experience",
  edits: [{ at: 0x13dec, expect: bytes("d080 d1b8 a39a"), put: bytes("e588 d1b8 a39a") }],
};

/**
 * Shops: at $C46E `sub.l d0,($FF10C4).l` takes the price from the buyer's gold; it becomes a
 * `bra.s` over its own six bytes to the next instruction (a `bra.w`), as the Game Genie code does.
 * Not offered: checked against the ROM bytes only, never in a shop.
 */
export const FREE_SHOPS: RomPatch = {
  id: "free-shops",
  edits: [{ at: 0xc46e, expect: bytes("91b9 00ff 10c4 6000"), put: bytes("6004 00ff 10c4 6000") }],
};

/**
 * Faster walking above ground. $6974 moves the leader one pixel the way the pad is held: it tests
 * the walls, scrolls the picture and, every ten pixels, looks for a gate or somebody who speaks.
 * $6E2E moves the three others one pixel after them. The game's loop calls each once a frame, so
 * the Tweak has both done a second time in the frame: every pixel is tested as before, and the
 * picture still crosses at most one row and one column of cells a frame. A third time is more than
 * the console finishes in a frame: 2.3 pixels a frame came out, unevenly.
 *
 * The game has no spare bytes for this. The room comes from $6974 itself, whose 76 bytes that turn
 * the pad's four bits into one of eight directions become a table with the same answers. Only the
 * call in the game's loop ($6B6) goes to the new code.
 *
 * With enemies about ($FFA324) everybody keeps their speed. The game counts frames, not steps, to
 * the next chance meeting ($FF8CE2, held while $FF8F4C is set), so the added step counts one too:
 * the same stretch of land brings as many as before.
 */
export const FAST_WALKING: RomPatch = {
  id: "fast-walking",
  edits: [
    { at: 0x6b6, expect: bytes("6100 62bc"), put: bytes("6100 6322") }, // bsr.w $6974 -> bsr.w $69DA
    {
      at: 0x69d2,
      expect: bytes(
        "0802 0000 6716 7202 0802 0002 6704 7203 603a 0802 0003 6734 7201 6030 0802 0001 6716 7206 0802" +
          "0002 6704 7205 601e 0802 0003 6718 7207 6014 0802 0002 6704 7204 600a 0802 0003 6700 008e 7200",
      ),
      put: bytes(
        "7200" + //            moveq #0,d1
          "123b 2028" + //     move.b table(pc,d2.w),d1    the pad's direction
          "6044" + //          bra.s $6A1E                 on with the step
          "6198" + //   $69DA: bsr.s $6974                 the game's own step
          "700f c038 8008" + // moveq #15,d0 / and.b ($FF8008).w,d0
          "6718" + //          beq.s done                  no direction held
          "4a78 a324 6612" + // tst.w ($FFA324).w / bne.s done    enemies about
          "4a38 8f4c 6604" + // tst.b ($FF8F4C).w / bne.s on
          "5378 8ce2" + //     subq.w #1,($FF8CE2).w       towards the next meeting
          "6100 0438" + //     on: bsr.w $6E2E             the three others
          "6000 ff7a" + //     bra.w $6974                 the leader again
          "4e75" + //          done: rts
          "00 02 06 02 04 03 05 03 00 01 07 01 04 03 05 03" + // table: up 1, down 2, left 4, right 8
          "4e71 4e71 4e71 4e71 4e71 4e71 4e71 4e71",
      ),
    },
  ],
};

export const HOUSE_RULES: HouseRule[] = [
  {
    id: "walking",
    label: "Walking speed",
    normal: "Normal",
    changed: "Fast",
    hint: "Fast: above ground the party walks twice as fast. With enemies about they keep the game's speed.",
    patch: FAST_WALKING,
  },
  {
    id: "experience",
    label: "Experience",
    normal: "Normal",
    changed: "Double",
    hint: "Every monster defeated gives twice the experience.",
    patch: DOUBLE_EXPERIENCE,
  },
];
