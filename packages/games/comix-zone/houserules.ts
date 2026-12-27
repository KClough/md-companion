// Comix Zone Tweaks: optional changes to the game's rules, off by default. Each is a patch to the
// machine's copy of the ROM for one of the three checked releases; any other copy is refused.
//
// The three releases hold the same routines at different addresses, with the same work RAM:
// health is the word at $FFBF04 (full at $04FF) and the continues are the byte at $FFBF06.
//
// What an attack that lands costs the hero (US $1D071C; shown with US addresses):
//   tst.b  ($FFBEE7).w        the game's own no-damage switch
//   bne.s  done
//   move.w $3A(a0),d0         the strength of the move in use
//   tst.w  ($FFBF60).w
//   bne.s  done
//   cmpi.w #$0100,d0          a special move (the shoulder charge, the kicks and the smash on
//   beq.s  fixed              the Custom button): a fixed cost of $20, whatever it lands on
//   move.w $12(a3),d1         an ordinary move: only solid things cost (kinds $1xxx; the
//   andi.w #$F000,d1          burning drum, the rat's cage and its stand were seen), and they
//   cmpi.w #$1000,d1          cost the move's strength (8 for a punch or a kick)
//   beq.s  pay
//   bra.s  done
//   fixed: moveq #$20,d0
//   pay:   sub.w  d0,($FFBF04).w
//          cmpi.w #$0020,($FFBF04).w      this cost never takes the last $20 of health
//          bge.s  done
//          add.w  d0,($FFBF04).w
//   done:
// The Tweak changes what a solid thing costs and nothing else: a special move that lands on an
// enemy keeps its cost, and damage from enemies, flames and explosions and the cost of the paper
// plane are taken by other routines that are not touched.

import type { HouseRule } from "../../machine/src/game.ts";
import { sha1Hex } from "../../machine/src/hash.ts";
import type { RomPatch } from "../../machine/src/patch.ts";
import { bytes, ff } from "../shared/relocate.ts";

/** Where one release keeps the routines the Tweaks change. */
interface Release {
  name: "us" | "europe" | "japan";
  sha1: string;
  /** The first `bne.s done` of the cost routine above; the Tweak rewrites the forty bytes from 12 past it. */
  cost: number;
  /** A new game clears the continues here: `move.w d0,($FFBF06).w`, then the first page is read. */
  newGame: number;
  /** The byte that holds the first page: `move.b (page).w,d0` follows the clear. */
  page: number;
}

export const RELEASES: readonly Release[] = [
  { name: "us", sha1: "E8747EEFDF61172BE9DA8787BA5BE447EC73180F", cost: 0x1d0726, newGame: 0x1e470c, page: 0xbfd0 },
  { name: "europe", sha1: "9523CF8E485A3246027F5A02ECBCEE3C5BA690F0", cost: 0x1d272a, newGame: 0x1e82c2, page: 0xbfd1 },
  { name: "japan", sha1: "44F8C2A102971D0AFCB0D9BD9081CCF51FF830A9", cost: 0x1d3032, newGame: 0x1e81c0, page: 0xbfd1 },
];

/** Spare bytes ($FF) at the end of all three releases, for the continues Tweak's few new instructions. */
const SPARE = 0x1fffe0;

/** The continues a new game starts with under "More". */
export const MORE_CONTINUES = 3;

/** The forty bytes from `cmpi.w #$0100,d0` to `done`, as every checked release holds them. */
const COST = bytes(
  "0c 40 01 00 67 10 32 2b 00 12 02 41 f0 00 0c 41 10 00 67 04 60 12 70 20 91 78 bf 04 0c 78 00 20 bf 04 6c 04 d1 78 bf 04",
);

/**
 * Solid things cost nothing. A special move still pays its $20 on anything else. D0 and D1 are
 * both loaded afresh by the routine that runs next, so what this leaves in them is never read.
 */
function noCost(r: Release): RomPatch {
  const put = bytes(
    "12 2b 00 12" + // move.b $12(a3),d1    the kind's top byte
      "e8 09" + // lsr.b #4,d1
      "53 01" + // subq.b #1,d1         zero for a solid thing
      "67 1e" + // beq.s done           which costs nothing
      "0c 40 01 00" + // cmpi.w #$0100,d0
      "66 18" + // bne.s done           an ordinary move on anything else was always free
      "70 20" + // moveq #$20,d0        a special move: its fixed cost, as before
      "72 40" + // moveq #$40,d1
      "b2 78 bf 04" + // cmp.w ($FFBF04).w,d1
      "6e 0e" + // bgt.s done           never the last $20 of health, as before
      "91 78 bf 04" + // sub.w d0,($FFBF04).w
      "60 08" + // bra.s done
      "4e 71 4e 71 4e 71 4e 71", // nop
  );
  return { id: "object-damage-none", edits: [{ at: r.cost + 0x0c, expect: COST, put }] };
}

/**
 * Solid things cost half, rounded down. The cost becomes the strength shifted right: one place
 * for a solid thing, three for a special move ($0100 to $20), four for both. Nothing to shift
 * means nothing to pay, as before.
 */
function halfCost(r: Release): RomPatch {
  const put = bytes(
    "12 2b 00 12" + // move.b $12(a3),d1
      "e8 09" + // lsr.b #4,d1
      "53 01" + // subq.b #1,d1
      "57 c1" + // seq d1               $FF for a solid thing
      "44 01" + // neg.b d1             1 for a solid thing, else 0
      "0c 40 01 00" + // cmpi.w #$0100,d0
      "66 02" + // bne.s +2
      "56 01" + // addq.b #3,d1         a special move
      "4a 01" + // tst.b d1
      "67 10" + // beq.s done           an ordinary move on anything that is not solid
      "e2 68" + // lsr.w d1,d0
      "72 20" + // moveq #$20,d1
      "d2 40" + // add.w d0,d1
      "b2 78 bf 04" + // cmp.w ($FFBF04).w,d1
      "6e 04" + // bgt.s done           never the last $20 of health, as before
      "91 78 bf 04", // sub.w d0,($FFBF04).w
  );
  return { id: "object-damage-half", edits: [{ at: r.cost + 0x0c, expect: COST, put }] };
}

/**
 * A new game starts with MORE_CONTINUES continues instead of none. The clear and the instruction
 * after it move to spare bytes, where the clear becomes `move.w #$0300,($FFBF06).w`. Continues
 * are earned and spent as before.
 */
function moreContinues(r: Release): RomPatch {
  const page = [r.page >> 8, r.page & 0xff];
  const call = [0x4e, 0xb9, 0x00, (SPARE >> 16) & 0xff, (SPARE >> 8) & 0xff, SPARE & 0xff, 0x4e, 0x71];
  return {
    id: "more-continues",
    edits: [
      { at: r.newGame, expect: [...bytes("31 c0 bf 06 10 38"), ...page], put: call },
      { at: SPARE, expect: ff(12), put: [...bytes("31 fc"), MORE_CONTINUES, ...bytes("00 bf 06 10 38"), ...page, ...bytes("4e 75")] },
    ],
  };
}

/**
 * A patch that fits no ROM at all (it expects one byte to hold two values): what a copy that was
 * not checked gets, so the Tweak is refused for it and the game stays as it is.
 */
function refused(id: string): RomPatch {
  return {
    id,
    edits: [
      { at: 0x100, expect: [0], put: [0] },
      { at: 0x100, expect: [1], put: [1] },
    ],
  };
}

const releases = new WeakMap<Uint8Array, Release | null>();
/** The checked release this ROM is, by its whole contents; null for any other copy. */
export function releaseOf(rom: Uint8Array): Release | null {
  let found = releases.get(rom);
  if (found === undefined) {
    const sha1 = rom.length === 0x200000 ? sha1Hex(rom) : "";
    found = RELEASES.find((r) => r.sha1 === sha1) ?? null;
    releases.set(rom, found);
  }
  return found;
}

function forRelease(make: (r: Release) => RomPatch): (rom: Uint8Array) => RomPatch {
  const id = make(RELEASES[0]).id;
  return (rom) => {
    const r = releaseOf(rom);
    return r ? make(r) : refused(id);
  };
}

export const OBJECT_DAMAGE_NONE = forRelease(noCost);
export const OBJECT_DAMAGE_HALF = forRelease(halfCost);
export const CONTINUES_MORE = forRelease(moreContinues);

export const HOUSE_RULES: HouseRule[] = [
  {
    id: "object-damage",
    label: "Damage from breaking objects",
    normal: "Normal",
    changed: "Half",
    hint: "Hitting drums, cages and other solid objects costs half as much health, or none. Enemies, flames and explosions hurt as before.",
    patch: halfCost(RELEASES[0]),
    patchFor: OBJECT_DAMAGE_HALF,
    more: [{ value: "none", label: "None", patch: noCost(RELEASES[0]), patchFor: OBJECT_DAMAGE_NONE }],
  },
  {
    id: "continues",
    label: "Continues",
    normal: "Normal",
    changed: "More",
    hint: `Start a new game with ${MORE_CONTINUES} continues. More are earned as before.`,
    patch: moreContinues(RELEASES[0]),
    patchFor: CONTINUES_MORE,
  },
];
