// Where each checked release keeps the routines that change the hero's health and the continues.
// The three hold the same code at different addresses; a test compares the bytes.
//
// For looking only (a test's hooks): the Tweaks' own
// addresses are in houserules.ts.

import type { RELEASES } from "./houserules.ts";

type Name = (typeof RELEASES)[number]["name"];

/** An instruction that takes or gives health, and the one after it. */
export interface Site {
  at: number;
  after: number;
}

export interface Sites {
  /** An attack landed on something solid: the cost is worked out between these two. */
  landed: Site;
  /** An enemy's hit, a flame or an explosion: `sub.w d0,($FFBF04).w`. */
  hurt: Site;
  /** Holding the attack button for the paper plane: `subq.w #2,($FFBF04).w` every sixteenth frame. */
  plane: Site;
  /** The special attack begins: `subq.b #1,($FFBF04).w`, a fifth of a full bar. */
  special: Site;
  /** The iced tea: `addi.w #$027F,($FFBF04).w`, half a bar. */
  drink: Site;
  /** A defeat spends a continue: `subq.b #1,($FFBF06).w`. */
  spend: Site;
  /** A cleared page that earns a continue: `addq.b #1,($FFBF06).w`. */
  earn: Site;
}

function sites(fight: number, flow: number, drink: number): Sites {
  const site = (at: number, length: number): Site => ({ at, after: at + length });
  return {
    landed: { at: 0x1d0722 + fight, after: 0x1d075a + fight },
    hurt: site(0x1d057c + fight, 4),
    plane: site(0x1d0312 + fight, 4),
    special: site(0x1d08f6 + fight, 4),
    drink: site(drink, 6),
    spend: site(0x1e480e + flow, 4),
    earn: site(0x1e48c6 + flow, 4),
  };
}

export const SITES: Record<Name, Sites> = {
  us: sites(0, 0, 0x1d3200),
  europe: sites(0x2004, 0x3bb6, 0x1d6d32),
  japan: sites(0x290c, 0x3ab4, 0x1d6c1e),
};
