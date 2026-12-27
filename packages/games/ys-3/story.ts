// The story of Ys III as goals to follow, in the order the game's own flags are set, told in our words;
// with what is easily missed. Read only. It holds spoilers, down to the last fight.
//
// Every flag is one the program sets as the step is done ($E2E7 to $E2F3), or the byte of a thing
// given then ($E2B6 on). Both copies of the game use the same ones.

import type { Cartridge } from "./compare.ts";
import { CRYSTAL, areaName, chestsOf, flag, has, namesOf, placeOf, route } from "./areas.ts";
import type { Names, Way } from "./areas.ts";

interface Goal {
  aim: string;
  how: string[];
  /** Where it is done. */
  at: number;
  done(ram: Uint8Array): boolean;
}
const on =
  (at: number, bit: number) =>
  (ram: Uint8Array): boolean =>
    flag(ram, at, bit);
const own = (thing: number) => (ram: Uint8Array) => has(ram, thing);

/** The main road. `t` names the things as the cartridge does. */
function goalsOf(n: Names, t: readonly string[]): Goal[] {
  return [
    {
      aim: `Look round ${n.town}`,
      how: [
        "Spend your gold on a sword, armor and a shield, and put them on under EQUIPMENT in the Start menu.",
        "Then walk back to the right end of the street, where people bring news.",
      ],
      at: 1,
      done: on(0xe2e7, 1),
    },
    {
      aim: "Find the hurt miner",
      how: [
        "Leave town by the bridge at its right end and choose the mine.",
        `${n.miner} sits in a cave past the plank stairs and gives you a key.`,
      ],
      at: 27,
      done: own(25),
    },
    {
      aim: `Beat ${n.duran} in the storehouse`,
      how: ["Its door is at the top of the shaft, on the right.", `The ${t[1]} lies there once ${n.duran} is beaten. Put it on.`],
      at: 26,
      done: own(1),
    },
    {
      aim: "Reach the trapped mayor",
      how: [
        "Go by the miner's cave, down the waterfall and on.",
        `A guardian waits in the hall before ${n.mayor}. Beat it and speak to the mayor.`,
      ],
      at: 13,
      done: on(0xe2ec, 0),
    },
    {
      aim: "Hear the story at the lodge",
      how: ["Cross the bridge back into town. The lodge is the last house on the left."],
      at: 32,
      done: on(0xe2e7, 2),
    },
    {
      aim: `Search the ${n.ruin}`,
      how: [
        "Choose the ruin at the bridge.",
        "Go through the candle halls, over the broken wall and down the slope, until you hear voices below.",
      ],
      at: 43,
      done: (r) => flag(r, 0xe2ed, 2) || has(r, 27),
    },
    {
      aim: `Beat ${n.dragon}, the dragon of the lava`,
      how: [
        "You have been thrown into the lava caves. Go left to the west shelf, down, then right through the deep cave.",
        `The dragon leaves the ${t[27]}, which calms the lava.`,
      ],
      at: 61,
      done: own(27),
    },
    {
      aim: "Climb out to the altar",
      how: [`Go back to the lava flow: the ${t[27]} opens the way over it.`, "Climb up the caves behind it. Two people are at the altar."],
      at: 49,
      done: on(0xe2ed, 5),
    },
    {
      aim: "Beat the guardian behind the altar",
      how: ["Take the door on the right of the altar and cross the lava bridge. The guardian leaves a statue."],
      at: 48,
      done: on(0xe2e8, 4),
    },
    { aim: "Go back past the altar", how: ["Somebody waits for you there."], at: 49, done: on(0xe2ec, 6) },
    {
      aim: `Speak with ${n.mayor}`,
      how: [`The mayor's house is next to the lodge. You get the ${t[17]} and the way through the locked door of the mine.`],
      at: 31,
      done: on(0xe2ec, 2),
    },
    {
      aim: "Take the statue of the old mine",
      how: [
        "Go down the shaft to its foot and left: the locked door there is open now.",
        "Take the old shaft down, the long gallery and the caves under it to the guardian at the end.",
      ],
      at: 23,
      done: on(0xe2e8, 3),
    },
    {
      aim: `Bring news to ${n.mayor}`,
      how: ["The king himself is with the mayor. You get a letter for a hermit in the mountains."],
      at: 31,
      done: on(0xe2e7, 3),
    },
    {
      aim: `Find the hermit of ${n.mountain}`,
      how: [`Climb the snow slopes and go through the ice cave. The cabin stands by the frozen falls.`, `You get the ${t[3]}. Put it on.`],
      at: 71,
      done: on(0xe2ef, 5),
    },
    {
      aim: "Beat the guardian of the summit",
      how: ["Go right past the stone statue and climb the ridge.", `The guardian leaves the ${t[29]}.`],
      at: 76,
      done: on(0xe2e8, 2),
    },
    {
      aim: "Free the stone statue",
      how: [`Carry the ${t[29]} down to the statue on the cliff, at the left of that place.`],
      at: 72,
      done: on(0xe2ef, 3),
    },
    {
      aim: "Take the statue of the ice cave",
      how: ["The way down by the freed statue leads into the second ice cave. Its guardian is at the right end."],
      at: 79,
      done: on(0xe2e8, 1),
    },
    { aim: "Leave the ice cave", how: ["Go left. The way out shuts before you, and a friend comes to help."], at: 78, done: on(0xe2f1, 4) },
    { aim: "See what befell the town", how: [`Go home. You are given the ${t[18]}.`], at: 1, done: on(0xe2e7, 4) },
    {
      aim: "Win the red bracelet",
      how: [
        `Choose ${n.castle} at the bridge. At the fork past the fourth hall take the stairs up.`,
        `The guardian of the upper halls leaves the ${t[30]}.`,
      ],
      at: 99,
      done: on(0xe2e8, 0),
    },
    {
      aim: "Beat the guardian of the castle yard",
      how: [`Go back to the fork and on to the right: the ${t[30]} puts out the beam.`],
      at: 103,
      done: on(0xe2e9, 7),
    },
    {
      aim: `Follow ${n.merland} into the chapel`,
      how: ["He opens a way down. It is a trap, but the only way on."],
      at: 104,
      done: on(0xe2f0, 3),
    },
    {
      aim: "Win the key of the dungeon",
      how: ["Go down the stairs and on past the plants. A guardian holds the key."],
      at: 111,
      done: on(0xe2e9, 6),
    },
    {
      aim: "Free the prisoners",
      how: ["The door to the cells is in the hall with the plants, near its right end.", `Speak to them: you get the ${t[32]} and a herb.`],
      at: 109,
      done: own(32),
    },
    {
      aim: `Climb the clock tower and beat ${n.merland}`,
      how: [
        `The ${t[32]} opens the beam past the key guardian's room.`,
        `The ${t[19]} and the ${t[4]} lie in the tower. Put the sword on.`,
      ],
      at: 118,
      done: on(0xe2e9, 5),
    },
    {
      aim: "Go home and see the mayor",
      how: [`Hear out ${n.king}, then speak with your friend and ${n.mayor}. You get the ${t[24]}.`],
      at: 31,
      done: on(0xe2e7, 5),
    },
    {
      aim: `Open the door of ${n.island}`,
      how: [`Choose the island at the bridge. The ${t[33]} opens the door.`],
      at: 122,
      done: on(0xe2f2, 6),
    },
    {
      aim: "Cross the dark caves to the last halls",
      how: [`Choose the ${t[24]} on the Items line of EQUIPMENT: it lights the caves.`, "In the red halls the last servant bars the way."],
      at: 130,
      done: on(0xe2e9, 4),
    },
    {
      aim: `Beat ${n.demon}`,
      how: ["Climb the moving steps to the end.", "Strike the arm that throws lightning first; until then the body takes no harm."],
      at: 133,
      done: on(0xe2e9, 3),
    },
  ];
}

export interface StoryView {
  done: number;
  total: number;
  aim: string;
  how: string[];
  /** The area to go to by name, and the way to take out of this one; null while Adol is there or no way is open. */
  way: string | null;
  next: Way | null;
  missed: { name: string; where: string }[];
}

/** Things beside the road: the goal from which each can be had, the last before it may be gone, and a word where the place is not enough. */
const ASIDE: { thing: number; from: number; until?: number; area?: number; note?: string }[] = [
  { thing: 26, from: 1, until: 23, note: "for the old woman in town" },
  { thing: 15, from: 1 },
  { thing: 16, from: 1, until: 23, area: 30, note: "bring her the pendant" },
  { thing: 11, from: 5 },
  { thing: CRYSTAL, from: 11, note: "for the medicine shop, which then sells serum" },
  { thing: 28, from: 11 },
  { thing: 7, from: 11 },
  { thing: 14, from: 19, until: 24 },
  { thing: 9, from: 20, until: 24 },
  { thing: 19, from: 24, until: 24 },
  { thing: 4, from: 24, until: 24 },
];

const told = new WeakMap<Cartridge, { goals: Goal[]; names: Names }>();
export function storyNow(rom: Uint8Array, t: Cartridge, crystal: string, ram: Uint8Array, area: number): StoryView {
  let known = told.get(t);
  if (!known) {
    const names = namesOf(t.names);
    told.set(t, (known = { goals: goalsOf(names, t.names), names }));
  }
  const { goals, names } = known;
  // The road has one order: the furthest step done says all before it are.
  const step = goals.findLastIndex((g) => g.done(ram)) + 1;
  const goal = goals[step];
  const places = new Map<number, number>();
  for (const [where, chests] of chestsOf(rom)) for (const c of chests) places.set(c.thing, where);
  const missed = ASIDE.filter((a) => step >= a.from && step <= (a.until ?? goals.length) && !has(ram, a.thing)).flatMap((a) => {
    const where = a.area ?? places.get(a.thing);
    if (where === undefined) return [];
    const place = `${placeOf(where, names)}, ${areaName(where).toLowerCase()}`;
    return [{ name: a.thing === CRYSTAL ? crystal : t.names[a.thing]!, where: a.note ? `${place}: ${a.note}` : place }];
  });
  const way = goal ? route(rom, ram, area, [goal.at]) : null;
  return {
    done: step,
    total: goals.length,
    aim: goal?.aim ?? "The story is told",
    how: goal?.how ?? [],
    way:
      way && `Next way: ${areaName(way.next.to)}, green on the Map. ${way.steps === 1 ? "It leads there." : `${way.steps} ways in all.`}`,
    next: way?.next ?? null,
    missed,
  };
}
