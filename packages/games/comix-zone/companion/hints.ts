// This file holds spoilers.
//
// Optional hints for the frames of the comic that are more than a fight, in our own words. Each
// has a nudge and then the answer. A hint is here only when its answer was done by scripted
// button presses on the running game and worked: the written route's steps are that proof for
// the first page. Buttons are named by what they do (attack, jump), since the game lets the
// player deal them out. Pure: the page, the frame and what stands in it go in, words come out.

export interface Hint {
  /** Changes when another hint takes this one's place, so that an opened hint closes. */
  id: string;
  /** A push in the right direction. */
  nudge: string;
  /** What to do, in two short sentences at most. */
  answer: string;
}

interface Entry {
  page: number;
  panel: number;
  /** The kind, in work RAM, of the thing that must still stand in the frame; without it the hint holds for the whole frame. */
  stands?: number;
  /** For a frame of more than one room: the hint holds while the hero's feet are higher on the page than this. */
  above?: number;
  /** And while they are at this height or lower. */
  below?: number;
  /** Only while all three item slots are full. */
  fullSlots?: true;
  nudge: string;
  answer: string;
}

/** In the order they are needed: the first that applies is the one offered. */
const HINTS: readonly Entry[] = [
  // The burning drum: route step 5.
  {
    page: 0,
    panel: 2,
    stands: 0x1009,
    nudge: "Don't jump it. The flame will burn you.",
    answer: "Stand to its left. Press right and attack together to barge it away.",
  },
  // The manhole: route steps 7 and 8.
  { page: 0, panel: 2, nudge: "The cover comes off.", answer: "Crouch and hit it until it breaks. Then stand on the hole and press down." },
  // The rat's cage: route step 9.
  { page: 0, panel: 3, stands: 0x100e, nudge: "The cage breaks.", answer: "Stand on its right and punch until it's gone." },
  // The table the cage stood on, in the upper room of the same frame: the test of the hints does it.
  {
    page: 0,
    panel: 3,
    above: 400,
    nudge: "The table is the way down.",
    answer: "Jump onto it. Press down again and again until it drops through the floor.",
  },
  // The room under it, same frame, until the lever is pulled: it opens the hatch in the floor (the hints' test).
  {
    page: 0,
    panel: 3,
    stands: 0x4000,
    above: 600,
    nudge: "The lever opens the hatch.",
    answer: "Stand under the lever, jump and attack to pull it. Then step onto the hatch.",
  },
  // The bottom room of that frame, once its drums are broken: route step 14.
  {
    page: 0,
    panel: 3,
    stands: 0x0005,
    below: 600,
    nudge: "Punches won't reach it.",
    answer: "Stand a step back from the door. Press up and attack together until it drops.",
  },
  // The sixth frame's upper room, until its switch is pulled: route step 18.
  {
    page: 0,
    panel: 5,
    stands: 0x4000,
    above: 800,
    nudge: "The crate can be pushed.",
    answer: "Walk into it until it stands under the switch. Jump onto it and attack.",
  },
  // Its lower room: two more burning drums (route step 20), then a grate over the way on (step 21).
  {
    page: 0,
    panel: 5,
    stands: 0x1009,
    below: 800,
    nudge: "Don't jump them. The flames will burn you.",
    answer: "Stand to the left of each. Press right and attack together to barge it away.",
  },
  { page: 0, panel: 5, stands: 0x100d, below: 800, nudge: "The grate breaks.", answer: "Stand on its left and punch until it's gone." },
  // The upper way's ninth frame: the rat's cage again, on a manhole cover (route steps U4 and U5).
  { page: 0, panel: 8, stands: 0x100e, nudge: "The cage breaks.", answer: "Stand on its right and punch until it's gone." },
  {
    page: 0,
    panel: 8,
    stands: 0x100d,
    nudge: "The cover comes off.",
    answer: "Crouch and hit it until it breaks. Then stand on the hole and press down.",
  },
  // The rat lies on the hole: with no slot free the game only swaps him for an item, and back (route step U6).
  {
    page: 0,
    panel: 8,
    fullSlots: true,
    nudge: "With full slots, down only swaps items.",
    answer: "Use up an item. Then press down twice on the hole.",
  },
];

/** The hint for this frame as it stands now, or null: a frame that is only a fight has none. */
/**
 * The kinds that still stand, of the page's things: a broken thing that keeps its place (its move
 * word is $FFFF) and a switch already pulled (its move word is 1) no longer count.
 */
export function standingKinds(all: readonly { kind: number; move: number }[]): Set<number> {
  return new Set(all.filter((thing) => thing.move !== 0xffff && !(thing.kind === 0x4000 && thing.move === 1)).map((thing) => thing.kind));
}

export function hintFor(page: number, panel: number, standing: ReadonlySet<number>, heroY = 0, fullSlots = false): Hint | null {
  const at = HINTS.findIndex(
    (hint) =>
      hint.page === page &&
      hint.panel === panel &&
      (hint.stands === undefined || standing.has(hint.stands)) &&
      (hint.above === undefined || heroY < hint.above) &&
      (hint.below === undefined || heroY >= hint.below) &&
      (!hint.fullSlots || fullSlots),
  );
  if (at < 0) return null;
  return { id: `${page}/${panel}/${at}`, nudge: HINTS[at].nudge, answer: HINTS[at].answer };
}

/** Every hint's words, for a list a person can read through. */
export const allHints = (): { page: number; panel: number; nudge: string; answer: string }[] =>
  HINTS.map(({ page, panel, nudge, answer }) => ({ page, panel, nudge, answer }));
