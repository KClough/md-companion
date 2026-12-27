// X-Men 2: Clone Wars: what each hero can do, side by side for the choice before a stage and one by one
// with their moves. Pure.
//
// The figures are the game's own. The harm of a plain blow and of a power comes from each hero's record
// (Tbl_<name>CharRecord: bytes 0 to 3 in the air, 4 to 7 on the ground, the plain blow first, then the
// power under and from eight bars of health) or from the power's own routine (cards, beam, blade, bomb,
// waves), and each was seen on the running game as it reached a target. Speed is the record's top
// walking speed and the jump the height measured with C held, the second jump included; both are given
// as a share of the best hero's, which the walking Tweak leaves as it is.

import type { CompareTable } from "../shared/comparetable.ts";
import { u16, u32 } from "../shared/bytes.ts";
import { CHARACTERS, HEALTH_BARS, METER_FULL, RAM, healthBars, type XMenView } from "./status.ts";

const A5 = (off: number) => (0x200 - off) & 0xffff;
const CHOICE = {
  /** Which row of portraits the choice of hero shows: a ROM address, the same two on every such screen. */
  slots: A5(0x3b30),
  /** Player 1's cursor, an object in work RAM; the hero under it at +$3C, chosen for good at +$40. */
  cursor: A5(0x3b28),
  /** How many heroes there are to choose from: six, seven once Magneto has joined. */
  count: A5(0x3b0e),
  /** Health carried from one part to the next. */
  health: A5(0x3b94),
};
/** The two rows of portraits, one byte a hero: seven and six. */
const SLOTS = [0x06825c, 0x06826c];
const MAGNETO = 6;
/** The scenes with a choice: the Cerebro screens between the stages, and the choice after a lost life. */
const CEREBRO = [0x3b7a, 0x3b7c, 0x3b7e, 0x3b80, 0x3b82, 0x3b84].map(A5);
const AFTER_A_LIFE = A5(0x3b88);
/** A stage begins with at least this much health (Players_PlaceAtStart), with more when more was left. */
const LEAST = 0x700;
/** The scene after which Magneto can be chosen (g_ScnCerebroBaniMaza). */
const MAGNETO_JOINS = A5(0x3b7e);

/** From this many bars every power has its stronger form. */
export const STRONG_BARS = 8;

interface Move {
  /** The buttons: {A}, {B} and {C} stand for whatever the player presses for them. */
  keys: string;
  does: string;
  /** Harm of one hit; two figures when it grows from eight bars. */
  harm?: number | [number, number];
}
interface Hero {
  blow: number;
  /** The most one hit of the power does, under eight bars and from eight. */
  power: [number, number];
  /** What the power is, for the line under the table. */
  name: string;
  tells: string[];
  speed: number;
  jump: number;
  climb: "Yes" | "Hold" | "No";
  moves: Move[];
}

const JUMP: Move = { keys: "{C}, again in the air", does: "Second jump" };
const HOLD: Move = { keys: "At a wall in the air", does: "{B} holds on, {C} leaps off" };
const CLIMB: Move = { keys: "{B} at a wall in the air", does: "Holds on. Up and Down climb. Ceilings too, with Up held" };

export const HEROES: readonly Hero[] = [
  {
    blow: 4,
    power: [8, 8],
    name: "stamp",
    tells: ["8 to all beside him. From 8 bars it reaches farther and waves of 2 run both ways.", "Holds on to walls and leaps off them."],
    speed: 86,
    jump: 75,
    climb: "Hold",
    moves: [
      { keys: "{B}", does: "Fist, also in the air", harm: 4 },
      { keys: "Down + {B} in the air", does: "Dives straight down, once a jump", harm: 4 },
      { keys: "{A}", does: "Stamps: harms all beside him", harm: 8 },
      { keys: "{A} from 8 bars", does: "The stamp also sends waves both ways", harm: 2 },
      { keys: "{A} in the air", does: "Spins, once a jump", harm: 4 },
      HOLD,
    ],
  },
  {
    blow: 2,
    power: [2, 4],
    name: "eye beam",
    tells: ["1 at a tap, 2 with the power bar full. From 8 bars 2 and 4.", "Goes through every foe as far as the next wall."],
    speed: 84,
    jump: 62,
    climb: "No",
    moves: [
      { keys: "{B}", does: "Punch, also in the air", harm: 2 },
      { keys: "Tap {A}", does: "Beam through all foes up to a wall", harm: [1, 2] },
      { keys: "Hold {A}, let go when the bar is full", does: "Stronger beam", harm: [2, 4] },
      { keys: "Up or Down as you let go of {A}", does: "Aims the beam" },
    ],
  },
  {
    blow: 2,
    power: [2, 4],
    name: "cards",
    tells: ["At a tap 1 card of 1, with the power bar full 2 of 2. From 8 bars 2 of 2, then 3 of 4."],
    speed: 92,
    jump: 62,
    climb: "No",
    moves: [
      { keys: "{B}", does: "Staff", harm: 2 },
      { keys: "{B} in the air", does: "Flying kick, once a jump", harm: 2 },
      { keys: "Tap {A}", does: "1 card, 2 from 8 bars. Harm of each:", harm: [1, 2] },
      { keys: "Hold {A}, let go when the bar is full", does: "2 cards, 3 from 8 bars. Harm of each:", harm: [2, 4] },
      { keys: "Up or Down as you let go of {A}", does: "Aims the cards" },
    ],
  },
  {
    blow: 2,
    power: [1, 4],
    name: "teleport",
    tells: ["Harms those where he comes out. The longer you hold, the farther he goes.", "Climbs walls and ceilings."],
    speed: 100,
    jump: 82,
    climb: "Yes",
    moves: [
      { keys: "{B}", does: "Blow", harm: 2 },
      { keys: "{B} + Left or Right in the air", does: "Flying kick that way, once a jump", harm: 2 },
      { keys: "Down + {B} in the air", does: "Dive kick, once a jump", harm: 2 },
      { keys: "Hold {A}, point, let go", does: "Teleports. A longer hold goes farther", harm: [1, 4] },
      JUMP,
      CLIMB,
    ],
  },
  {
    blow: 2,
    power: [2, 4],
    name: "psychic blade",
    tells: ["Only living foes feel it, machines do not. It can hit three times.", "Holds on to walls and leaps off them."],
    speed: 87,
    jump: 99,
    climb: "Hold",
    moves: [
      { keys: "{B}", does: "Sword, also in the air", harm: 2 },
      { keys: "{A}", does: "Blade: up to 3 hits, living foes only", harm: [2, 4] },
      { keys: "Down + {A}", does: "The same blade, crouched", harm: [2, 4] },
      { keys: "{A} + Left or Right in the air", does: "Dashes that way with the blade", harm: [2, 4] },
      JUMP,
      HOLD,
    ],
  },
  {
    blow: 2,
    power: [2, 8],
    name: "claw leap",
    tells: ["Under 3 bars he heals by himself: a bar every 15 seconds, up to 3.", "Climbs walls and ceilings."],
    speed: 98,
    jump: 90,
    climb: "Yes",
    moves: [
      { keys: "{B}", does: "Claws, also in the air", harm: 2 },
      { keys: "Down + {B} in the air", does: "Dives straight down, once a jump", harm: 2 },
      { keys: "{A}", does: "Leaps forward with a slash", harm: [2, 8] },
      { keys: "{A} in the air", does: "Lunges straight ahead", harm: [2, 8] },
      JUMP,
      CLIMB,
    ],
  },
  {
    blow: 1,
    power: [2, 4],
    name: "flux bomb",
    tells: ["Bursts a way off and harms all around it. The plain blow is a bolt that flies far.", "Floats in the air."],
    speed: 68,
    jump: 100,
    climb: "No",
    moves: [
      { keys: "{B}", does: "Bolt. Hold to stand and aim it", harm: 1 },
      { keys: "{A}", does: "Bomb that bursts a way off", harm: [2, 4] },
      { keys: "Up or Down + {A}", does: "Throws the bomb slantwise", harm: [2, 4] },
      { keys: "{A} in the air", does: "Floats. {A} again: falls" },
      { keys: "Hold {C}", does: "Jumps higher and falls slowly" },
    ],
  },
];

/** The choice of hero, when it is on the screen: the hero under the cursor, how many there are, the health they start with (0: not told). */
export interface Choice {
  hero: number;
  count: number;
  bars: number;
}
export function choice(ram: Uint8Array): Choice | null {
  const scene = u16(ram, RAM.scene);
  const between = CEREBRO.some((a) => ram[a] === scene);
  if ((!between && ram[AFTER_A_LIFE] !== scene) || !SLOTS.includes(u32(ram, CHOICE.slots))) return null;
  const count = u16(ram, CHOICE.count);
  const at = u32(ram, CHOICE.cursor);
  if ((count !== MAGNETO && count !== HEROES.length) || at >>> 16 !== 0xff) return null;
  const hero = ram[((at & 0xffff) + 0x3c) & 0xffff]!;
  // Before the cursor has been put on a hero, and once the game has none for player 1.
  if (hero >= count) return null;
  return { hero, count, bars: between ? healthBars(Math.max(LEAST, u16(ram, CHOICE.health))) : 0 };
}
/** In a stage: the hero in play, with Magneto among the rest once the choice has them. */
export function inStage(ram: Uint8Array, v: XMenView): Choice | null {
  const hero = CHARACTERS.indexOf(v.character);
  if (!v.on || hero < 0) return null;
  const joined = hero === MAGNETO || u16(ram, RAM.scene) > ram[MAGNETO_JOINS]!;
  return { hero, count: joined ? HEROES.length : MAGNETO, bars: v.health };
}

const pair = (h: number | [number, number]) => (typeof h === "number" ? `${h}` : h[0] === h[1] ? `${h[0]}` : `${h[0]}/${h[1]}`);

/** All heroes beside each other, the one under the cursor marked and told in words. */
export function compare(at: Choice): CompareTable {
  const now = HEROES[at.hero]!;
  const plain = (after: string) => ({ now: "", after, dir: 0 });
  return {
    title: "Heroes",
    sub: "Powers are free: their harm under / from 8 bars. Walk and jump: the best is 100.",
    price: at.bars ? `Health ${at.bars} of ${HEALTH_BARS}` : "",
    purse: "",
    short: false,
    layout: "many",
    heads: ["Hit", "Power", "Walk", "Jump", "Climb"],
    rows: HEROES.slice(0, at.count).map((h, i) => ({
      label: CHARACTERS[i]!,
      on: i === at.hero,
      cells: [`${h.blow}`, pair(h.power), `${h.speed}`, `${h.jump}`, h.climb].map(plain),
    })),
    verdict: `${CHARACTERS[at.hero]}: ${now.name}`,
    tone: 0,
    notes: now.tells,
  };
}

/** One hero's moves: the buttons, what they do, and the harm of a hit with the health of now. */
export function moves(at: Choice, buttons: { A: string; B: string; C: string }): { keys: string; does: string; harm: string }[] {
  const say = (s: string) => s.replace(/\{([ABC])\}/g, (_, b: "A" | "B" | "C") => buttons[b]);
  const strong = at.bars >= STRONG_BARS ? 1 : 0;
  return HEROES[at.hero]!.moves.map((m) => ({
    keys: say(m.keys),
    does: say(m.does),
    harm: m.harm === undefined ? "" : `${typeof m.harm === "number" ? m.harm : m.harm[strong]}`,
  }));
}
/** Whether a hero has the power bar that fills while A is held, and how full it is in words. */
export const powerWord = (meter: number) => (meter >= METER_FULL ? "full" : `${Math.round((meter * 100) / METER_FULL)}%`);
export const healthWord = (v: XMenView) => `${v.health} of ${HEALTH_BARS}`;
