// Castlevania: Bloodlines: the two hunters, their weapons, the special items and the guardians. Pure.
//
// The figures are the game's own. The harm of a blow comes from the weapon's records (John $16170, Eric $168C0), of a
// thrown thing from its own routine ($1B942 on), what a throw costs from $1B812, and every cost was seen on the running
// game. Reach, walk and jump were measured there, in dots of the console's picture (320 across). A guardian takes half
// from a thrown thing where its routine is $331B2 or $3311A, and all of it from the others.

import { s16, u16 } from "../shared/bytes.ts";
import type { CompareTable } from "../shared/comparetable.ts";

export const RAM = {
  scene: 0x90d0,
  /** The weapon's strength, 0 to 3. */
  strength: 0x90de,
  room: 0x9123,
  /** The special item carried: 1 to 3, or 7 and 8 for what a burning weapon makes of it; and the last of the three. */
  special: 0x9c1f,
  jewels: 0xfb0e,
  hunter: 0xfb08,
  difficulty: 0xfb12,
  /** Ordinary candles still to break after the next before one holds a crest. */
  candles: 0xa026,
  /** The most a guardian of most kinds had at the start of the fight. */
  guardianMost: 0x984e,
};
const PROGRAM = { step: 0x9002, part: 0x9004, choice: 6, from: 6, to: 10 };

export type Hunter = 0 | 1;
export interface Figures {
  name: string;
  weapon: string;
  harm: readonly number[];
  reach: readonly number[];
  /** Straight up from the ground; John has none. */
  up: readonly number[] | null;
  walk: string;
  jump: number;
  only: string;
}
export const HUNTERS: readonly Figures[] = [
  {
    name: "John Morris",
    weapon: "Whip",
    harm: [4, 6, 8, 10],
    reach: [65, 65, 75, 89],
    up: null,
    walk: "1.5",
    jump: 51,
    only: "Only John: swings from ceilings, whips slantwise in a jump. Lower ways out of 3-3 and 5-3.",
  },
  {
    name: "Eric Lecarde",
    weapon: "Spear",
    harm: [3, 6, 6, 8],
    reach: [67, 71, 83, 83],
    up: [80, 94, 110, 112],
    walk: "1.6",
    jump: 51,
    only: "Only Eric: leaps 134 high on the spear, unhurt, stabs up and slantwise. Upper ways out of 3-3 and 5-3.",
  },
];

export interface Throw {
  harm: number;
  cost: number;
  /** Said in the table of the one whose looks its name does not tell. */
  does?: string;
}
export interface Special {
  name: string;
  plain: Throw;
  strong: Throw | null;
}
/** By the game's own number less one: sacred water, axe, boomerang; the last is a burning weapon's. */
export const SPECIALS: readonly Special[] = [
  {
    name: "Sacred water",
    plain: { harm: 4, cost: 1 },
    strong: { harm: 7, cost: 4, does: "spirals" },
  },
  {
    name: "Axe",
    // One less for each foe it goes through.
    plain: { harm: 10, cost: 1 },
    strong: { harm: 8, cost: 4, does: "3 axes" },
  },
  {
    name: "Boomerang",
    plain: { harm: 5, cost: 1 },
    strong: { harm: 6, cost: 4, does: "3 fly" },
  },
  { name: "Flame", plain: { harm: 8, cost: 8, does: "all round" }, strong: null },
];
export const FLAME = 3;
/** The jewels a burning weapon has to find for the Flame. */
const FLAME_JEWELS = 8;

const decimal = (value: number) => (value >> 4) * 10 + (value & 15);
export const jewelsOf = (ram: Uint8Array) => decimal(ram[RAM.jewels]!);
/** The special carried, by SPECIALS, or -1. */
export function carried(ram: Uint8Array): number {
  const n = ram[RAM.special]!;
  return n >= 1 && n <= 3 ? n - 1 : n >= 4 && n <= 6 ? n - 4 : n === 7 || n === 8 ? FLAME : -1;
}
export const throwsLeft = (jewels: number, t: Throw | null) => (t ? Math.floor(jewels / t.cost) : 0);

/** The two pools with things that lie, stand and fly about: one object each $80 bytes. */
export const POOLS: readonly [from: number, to: number][] = [
  [0xb480, 0xe880],
  [0xe880, 0xed00],
];
export function* objects(ram: Uint8Array): Generator<number> {
  for (const [from, to] of POOLS) for (let at = from; at + 0x80 <= to; at += 0x80) if (u16(ram, at)) yield at;
}
const kind = (ram: Uint8Array, at: number) => u16(ram, at + 0x16);
const sub = (ram: Uint8Array, at: number) => u16(ram, at + 0x52);

/** The special lying on the way now, by SPECIALS, or -1: from a candle ($0A to $0C) or lost by a foe ($17 to $19). */
export function lying(ram: Uint8Array): number {
  for (const at of objects(ram)) {
    if (kind(ram, at) !== 1) continue;
    const s = sub(ram, at);
    if ((s >= 0x0a && s <= 0x0c) || (s >= 0x17 && s <= 0x19)) return Math.min(2, u16(ram, at + 0x64) & 0x7fff);
  }
  return -1;
}

export interface Change {
  /** What lies there, what is carried after, and what is lost for it: by SPECIALS, or -1. */
  lies: number;
  after: number;
  lost: number;
}
/** What picking it up does ($1827C): with a burning weapon, the same special again and eight jewels it becomes the Flame. */
export function change(strength: number, jewels: number, now: number, last: number, lies: number): Change | null {
  if (lies < 0) return null;
  const flame = strength === 3 && now !== FLAME && last === lies && jewels >= FLAME_JEWELS;
  const after = flame ? FLAME : lies;
  return { lies, after, lost: now >= 0 && now !== after ? now : -1 };
}

export interface Arms {
  hunter: Hunter;
  strength: number;
  jewels: number;
  special: number;
  change: Change | null;
  /** Ordinary candles up to the one with a crest, that one counted; 0 with a burning weapon. */
  crest: number;
}
export function arms(ram: Uint8Array): Arms {
  const strength = Math.min(3, u16(ram, RAM.strength));
  const jewels = jewelsOf(ram);
  const special = carried(ram);
  return {
    hunter: u16(ram, RAM.hunter) === 1 ? 1 : 0,
    strength,
    jewels,
    special,
    change: change(strength, jewels, special, ram[0x90d9]!, lying(ram)),
    crest: strength === 3 ? 0 : s16(ram, RAM.candles) + 1,
  };
}

/** The hunter under the frame while one is to be chosen, or null. */
export function choosing(ram: Uint8Array): Hunter | null {
  const part = u16(ram, PROGRAM.part);
  if (u16(ram, PROGRAM.step) !== PROGRAM.choice || part < PROGRAM.from || part > PROGRAM.to) return null;
  return u16(ram, RAM.hunter) === 1 ? 1 : 0;
}

export interface Guardian {
  id: string;
  name: string;
  left: number;
  all: number;
  /** Blows of the weapon in hand and throws of the special carried that it still stands; 0 where not known. */
  blows: number;
  throws: number;
  strongThrows: number;
}
interface Foe {
  /** Which part of it holds the strength. */
  sub: number;
  also?: number;
  name: string;
  /** Rooms where it has another name. */
  names?: Record<number, string>;
  /** Thrown things do half. */
  half?: boolean;
  /** Its strength and the most of it; the usual places are $54 of its own record and the shared word. */
  read?(ram: Uint8Array, at: number): [left: number, all: number];
  /** The room of Death's cards where every hit counts double. */
  double?: number;
}
const FOES: Record<number, Foe> = {
  0x31: { sub: 9, name: "Hellhound" },
  0x0c: { sub: 1, name: "Armoured knight" },
  0x60: { sub: 0, name: "Water magician", read: (ram, at) => [u16(ram, at + 0x54), u16(ram, at + 0x5c)] },
  0x76: { sub: 0, name: "Giant guard", names: { 0x3c: "Ghost knight" } },
  0x26: { sub: 8, name: "Stone golem", half: true, read: (ram, at) => [u16(ram, at + 0x54), ram[RAM.room] === 0x3e ? 25 : 50] },
  0x13: { sub: 2, name: "Bone dragon" },
  // Three rounds of 24.
  0x6d: {
    sub: 0,
    name: "Gargoyle",
    half: true,
    double: 0x3f,
    read: (ram, at) => [((2 - ram[at + 0x61]!) & 3) * 24 + u16(ram, at + 0x54), 72],
  },
  0x4b: { sub: 0, name: "Gear machine", half: true, double: 0x40, read: (ram, at) => [u16(ram, at + 0x54), 192] },
  0x1d: { sub: 0, name: "Two faces", read: (ram, at) => [u16(ram, at + 0x54), 40] },
  0x53: { sub: 0, name: "Moth", half: true },
  0x57: { sub: 6, name: "Death", half: true },
  0x8d: { sub: 0, name: "Medusa", half: true, read: (ram, at) => [u16(ram, at + 0x54), 256] },
  0x81: { sub: 5, also: 0, name: "Elizabeth Bartley", read: (ram, at) => [u16(ram, at + 0x5c), 40] },
  0x58: { sub: 0, name: "Dracula", half: true },
};
/** What one hit takes from the two faces, whatever strikes, by difficulty. */
const FACES_HIT = [6, 4, 4, 4];

/** Hits of `harm` until it falls: it still stands at 0. */
const until = (left: number, harm: number) => (harm > 0 ? Math.floor(left / harm) + 1 : 0);

export function guardians(ram: Uint8Array): Guardian[] {
  const out: Guardian[] = [];
  const room = ram[RAM.room]!;
  const own = arms(ram);
  for (const at of objects(ram)) {
    const foe = FOES[kind(ram, at)];
    if (!foe || (foe.sub !== sub(ram, at) && foe.also !== sub(ram, at))) continue;
    const [left, all] = foe.read ? foe.read(ram, at) : [u16(ram, at + 0x54), u16(ram, RAM.guardianMost)];
    // A guardian that has fallen, or is not there yet, holds a figure of its own beyond its most.
    if (left < 1 || left > all) continue;
    const times = foe.double === room ? 2 : 1;
    const blow = HUNTERS[own.hunter]!.harm[own.strength]! * times;
    const thrown = (t: Throw | null | undefined) =>
      t && own.jewels >= t.cost ? until(left, foe.half ? Math.floor((t.harm * times) / 2) : t.harm * times) : 0;
    const special = SPECIALS[own.special];
    let [blows, plain, strong] = [until(left, blow), thrown(special?.plain), thrown(special?.strong)];
    if (kind(ram, at) === 0x1d) {
      blows = Math.ceil(left / FACES_HIT[u16(ram, RAM.difficulty) & 3]!);
      plain = strong = 0;
    }
    // Her strength goes down with the spheres, not with the harm.
    if (kind(ram, at) === 0x81) blows = plain = strong = 0;
    out.push({
      id: `${kind(ram, at).toString(16)}${foe.names?.[room] ? "b" : ""}`,
      name: foe.names?.[room] ?? foe.name,
      left,
      all,
      blows,
      throws: plain,
      strongThrows: strong,
    });
  }
  return out;
}

/** How each is beaten, shown only after a tap. In our own words, after the public guide named in the notes on this game. */
export const BEATEN: Record<string, string> = {
  "31": "Back away from its fire. When it howls the glass above breaks: stand clear, then strike from as far as you reach.",
  c: "Keep your distance. Duck under the high thrusts, back off when the spear twirls, strike in between.",
  "60": "He only raises the water. After each hit he goes to the other side: follow and hit again at once.",
  "76": "With the mace: stay close to him. With the axe: when it sticks in the ground after his leap, strike and back off.",
  "76b": "Two or three hits, then back off from the short punches. Duck under the long one.",
  "26": "Break the body until the red head is in reach. Be in the air when it lands from a jump. Mind the rubble.",
  "13": "Stand at the edge of the picture and strike the head when it comes near, slantwise or in a jump.",
  "6d": "About three hits break off its attack. Mind the tail and the three stones. Strike when it bounces near the top.",
  "4b": "Strike when it lands or stands still. Duck when it flies past, jump over it when it drives.",
  "1d": "Strike the spheres of the two faces away, upwards. When the faces are gone, hit the hourglass. Any hit takes the same.",
  "53": "Strike while she lays eggs. Rearing up means she is about to swoop. Axes reach her well.",
  "57": "Slash the small sickles or dodge them. Jump his low sweep, duck the first blade of wind, jump the second. Axes work well.",
  "8d": "Stay close and strike low. Back off and jump when the tail lashes.",
  "81": "She needs as many hits as there are spheres. Listen for her, jump to the side where she comes out.",
  "58": "First: stand beside the light and strike as he comes out. Then: stand under the true one. Last: jump or duck the sickles, axes when the sky is black.",
};

/** The hunters beside each other, the one chosen or played named first under the table. */
export function hunterTable(hunter: Hunter): CompareTable {
  const row = (label: string, of: (h: Figures) => string) => ({
    label,
    cells: HUNTERS.map((h) => ({ now: "", after: of(h), dir: 0 })),
  });
  return {
    title: "Weapon at strength 1 2 3 4",
    sub: "",
    price: "",
    purse: "",
    short: false,
    layout: "many",
    heads: HUNTERS.map((h) => h.name.split(" ")[0]!),
    rows: [
      row("Harm", (h) => h.harm.join(" ")),
      row("Reach", (h) => h.reach.join(" ")),
      row("Upwards", (h) => h.up?.join(" ") ?? "In a jump"),
      row("Walk", (h) => h.walk),
      row("Jump", (h) => `${h.jump}`),
    ],
    verdict: `${HUNTERS[hunter]!.name}, ${HUNTERS[hunter]!.weapon.toLowerCase()}`,
    tone: 0,
    notes: [HUNTERS[hunter]!.only, HUNTERS[1 - hunter]!.only],
  };
}

/** Every special beside the others: harm, cost, throws left; and what the one lying there would change. */
export function weaponTable(a: Arms, secrets: boolean): CompareTable {
  const own = HUNTERS[a.hunter]!;
  const next = own.harm[a.strength + 1];
  const line = (label: string, t: Throw, on: boolean) => ({
    label,
    on,
    cells: [t.harm, t.cost, throwsLeft(a.jewels, t)].map((n) => ({ now: "", after: `${n}`, dir: 0 })),
  });
  const rows = SPECIALS.flatMap((s, i) => {
    const on = i === a.special;
    return s.strong
      ? [line(s.name, s.plain, on), line(`Strong: ${s.strong.does}`, s.strong, on)]
      : [line(`${s.name}: ${s.plain.does}`, s.plain, on)];
  });
  const name = (i: number) => SPECIALS[i]!.name;
  const figures = (i: number) => `harm ${SPECIALS[i]!.plain.harm}, throws ${throwsLeft(a.jewels, SPECIALS[i]!.plain)}`;
  const c = a.change;
  const there =
    c &&
    (c.after === a.special
      ? "You carry it already."
      : `${a.special >= 0 ? `Now ${figures(a.special)}. ` : ""}After: ${c.after === c.lies ? "" : `${name(c.after)}, `}${figures(c.after)}.${c.lost >= 0 ? ` ${name(c.lost)} is lost.` : ""}`);
  return {
    title: `${own.weapon} ${a.strength + 1} of 4`,
    sub: `Harm ${own.harm[a.strength]}, reach ${own.reach[a.strength]}.${next ? ` Next: ${next}, reach ${own.reach[a.strength + 1]}.` : " A hit makes it weaker."}`,
    price: `Jewels ${a.jewels}`,
    purse: "",
    short: false,
    layout: "many",
    heads: ["Harm", "Jewels", "Throws"],
    rows,
    // What lies there matters now; the way to the flame can wait.
    verdict: c ? `On the way: ${name(c.lies)}` : a.special < 0 ? "No special carried" : `You carry: ${name(a.special)}`,
    tone: 0,
    notes: [
      there ??
        (secrets
          ? a.crest
            ? `A crest is in candle ${a.crest} from now. Candles with specials do not count.`
            : "Your weapon is at its strongest."
          : a.special === FLAME
            ? "Under 8 jewels the flame goes out."
            : "Flame: weapon at 4, 8 jewels, take your special again."),
    ],
  };
}
