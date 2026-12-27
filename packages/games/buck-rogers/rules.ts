// Buck Rogers: Countdown to Doomsday: the game's own sums, for the pages that tell what a choice does:
// what a weapon or armour makes of each member, the chance and harm of a blow, what a skill point is
// worth, what the next level brings, and what each ship's gun does. Pure, and it only reads: work RAM
// and the cartridge in, plain values out. Every table is read from the player's own cartridge; every
// sum follows the routine that the game runs ("combat figures" at $6D1E, the shot at $10400, the
// blast at $10FAA, the skill test at $4FB0, training at $0CD0, the ships' fire at $1888E).

import { u16, u32 } from "../shared/bytes.ts";
import { AREA, SCREEN, Screen, TEAM_PLACES, itemName, named } from "./facts.ts";

const RECORDS = 0xba68;
const RECORD = 214;
const STATES = 0xc470;
const STATE = 26;
/** Members in a record's order: strength, dexterity, constitution, charisma, technical ability. */
export const ABILITIES = ["Strength", "Dexterity", "Constitution", "Charisma", "Technical ability"];

// Cartridge tables.
const STATS = 0x779e;
const STR_HARM = 0x7741;
const STR_HIT = 0x7758;
const DEX_ARMOUR = 0x776f;
const DEX_HIT = 0x7786;
const BLASTS = 0x10f69;
const HITS_DIE = 0x0b78;
const CON_HITS = 0x0b7c;
const ATTACKS = 0x0bb0;
const EXPERIENCE = 0x0c16;
const RACE_CHANGES = 0x063b;
const SKILL_ABILITY = 0x4ffc;
const SHIPS = 0x17722;
const SHIP_ARMS = 0x176fa;

const sign = (v: number): number => (v > 127 ? v - 256 : v);
const table = (rom: Uint8Array, at: number, i: number): number => sign(rom[at + Math.max(0, i)] ?? 0);

/** The game's own slots of a member: nine carried, then weapon, goggles, armour and ECM package. */
export const SLOTS = 13;
export const WEAPON_SLOT = 9;
export const ARMOUR_SLOT = 11;
const WORN: Record<number, number> = { 0: WEAPON_SLOT, 1: ARMOUR_SLOT, 3: 10, 7: 12 };

export interface Item {
  /** The base item, whose figures it has. */
  id: number;
  name: string;
  /** What the maker adds: 1 Martian, 2 Venusian, 3 Mercurian, 4 Lunarian. */
  tier: number;
  price: number;
  count: number;
  /** 0 weapon or grenade, 1 armour, 3 goggles, 7 ECM package, others have no place of their own. */
  sort: number;
  /** For a weapon: 0 blade, 1 needles and bolts, 2 rockets, 3 laser, 5 heat, 6 stunner, 7 rocket launcher, 8 grenade, 9 plasma. */
  kind: number;
  /** The blast it makes (5 dazzle, 6 explosive, 8 chaff, 9 mist, 10 plasma, 11 launcher, 12 stun), 0 for none. */
  blast: number;
  /** Attacks a round, times two. */
  rate: number;
  dice: number;
  sides: number;
  bonus: number;
  range: number;
  /** For armour: what it takes off the armour class. */
  guard: number;
  /** A heavy weapon that has just been fired. */
  spent: boolean;
}

/** An item's ten bytes, in a member's pack, a shop or the spoils of a fight. */
export function itemAt(bytes: Uint8Array, at: number, rom: Uint8Array): Item | null {
  const id = bytes[at];
  if (id === 0 || id > 0x26) return null;
  const s = STATS + id * 8;
  return {
    id,
    name: itemName(rom, [bytes[at + 1], bytes[at + 2], bytes[at + 3]]),
    tier: bytes[at + 4],
    price: u16(bytes, at + 6),
    count: bytes[at + 8] & 0x7f,
    sort: rom[s],
    kind: rom[s + 1],
    blast: bytes[at + 9] >= 5 && bytes[at + 9] <= 12 && rom[s] === 0 ? bytes[at + 9] : 0,
    rate: rom[s + 2],
    dice: rom[s + 3],
    sides: rom[s + 4],
    bonus: rom[s + 5],
    range: Math.max(1, rom[s + 7]),
    guard: rom[s] === 1 ? rom[s + 1] - 50 + bytes[at + 4] : 0,
    spent: (bytes[at + 5] & 0x30) !== 0,
  };
}

const recordOf = (ram: Uint8Array, place: number): number => RECORDS + ram[STATES + place * STATE + 2] * RECORD;

/** What a place holds, slot by slot; null for an empty one. */
export const pack = (ram: Uint8Array, rom: Uint8Array, place: number): (Item | null)[] =>
  Array.from({ length: SLOTS }, (_, i) => itemAt(ram, recordOf(ram, place) + 84 + i * 10, rom));

export interface Figures {
  /** The game's count: a d20 at or under attack less armour plus 20 hits. */
  attack: number;
  armour: number;
  rate: number;
  dice: number;
  sides: number;
  bonus: number;
  range: number;
  move: number;
  weapon: Item | null;
}

/** Whether the team's gear has been taken away (the game then lets it fight with bare hands). */
const NO_GEAR = 0x97ae;
const SIDE_BONUS = [0xd499, 0xd49a];

// What lies on someone for a while: 32 lines of place, effect and rounds left; lasting ones are among a record's marks.
const EFFECTS = 0xd49c;
const DAZZLED = 0x0d;
const STUNNED = 0x0e;
function under(ram: Uint8Array, place: number, effect: number): boolean {
  if (ram.subarray(recordOf(ram, place) + 67, recordOf(ram, place) + 77).includes(effect)) return true;
  for (let i = 0; i < 32; i++) if (ram[EFFECTS + i * 3 + 1] === effect && ram[EFFECTS + i * 3] === place) return true;
  return false;
}

/** A place's figures as the game works them out, or with another weapon or armour in hand; null leaves that slot bare. */
export function figures(
  ram: Uint8Array,
  rom: Uint8Array,
  place: number,
  change: { weapon?: Item | null; armour?: Item | null; more?: number } = {},
): Figures {
  const at = recordOf(ram, place);
  const bare = place < TEAM_PLACES && ram[NO_GEAR] !== 0;
  const held = pack(ram, rom, place);
  const weapon = bare ? null : change.weapon === undefined ? held[WEAPON_SLOT] : change.weapon;
  const armour = bare ? null : change.armour === undefined ? held[ARMOUR_SLOT] : change.armour;
  const [strength, dexterity] = [ram[at + 16], ram[at + 17]];
  let attack = ram[at + 34];
  let bonus = sign(ram[at + 44]);
  let [rate, dice, sides] = [ram[at + 38], ram[at + 40], ram[at + 42]];
  if (weapon) {
    [rate, dice, sides, bonus] = [weapon.rate, weapon.dice, weapon.sides, weapon.bonus];
    let skilled = weapon.tier;
    for (let i = 0; i < 5; i++) if (ram[at + 77 + i] === weapon.id) skilled++;
    attack += skilled;
    bonus += skilled;
    if (weapon.kind !== 0) attack += table(rom, DEX_HIT, dexterity);
  }
  if (!weapon || weapon.kind === 0) {
    attack += table(rom, STR_HIT, strength);
    bonus += table(rom, STR_HARM, strength);
  }
  let guard = ram[at + 37] + (armour?.guard ?? 0) + table(rom, DEX_ARMOUR, dexterity);
  if (ram[SCREEN] === Screen.fight) {
    attack += sign(ram[SIDE_BONUS[ram[STATES + place * STATE + 1] & 1]]);
    const dazzled = under(ram, place, DAZZLED);
    if (dazzled) attack -= 4;
    // Whoever is dazzled or stunned cannot dodge: worse than a blow from behind.
    if (dazzled || under(ram, place, STUNNED)) guard = ram[at + 37] + (armour?.guard ?? 0) - 4;
  }
  const things = held.filter(Boolean).length + (change.more ?? 0);
  return {
    attack,
    armour: guard,
    rate,
    dice,
    sides,
    bonus,
    range: weapon ? weapon.range : 1,
    move: things > 6 ? Math.max(3, ram[at + 36] - (things - 6)) : ram[at + 36],
    weapon,
  };
}

/** Armour class as the game shows it: lower is better. */
export const armourClass = (armour: number): number => 60 - armour;

/** The chance of one blow in per cent: never under 5, never over 95. `away` in squares; null when out of reach. */
export function chance(attack: number, armour: number, away: number, range: number): number | null {
  if (away > range) return null;
  let value = attack - armour + 20;
  if (range > 1 && away > range >> 1) value -= away > (range * 3) >> 2 ? 5 : 2;
  return Math.max(1, Math.min(19, value)) * 5;
}

/** Squares from one place to another as the game counts them: a slanting step is one and a half. */
export function squares(ram: Uint8Array, a: number, b: number): number {
  const [p, q] = [STATES + a * STATE, STATES + b * STATE];
  const dx = Math.abs(ram[p + 18] - ram[q + 18]);
  const dy = Math.abs(ram[p + 19] - ram[q + 19]);
  return Math.max(dx, dy) + (Math.min(dx, dy) >> 1);
}

/** The least and most harm of one hit. */
export const harm = (f: Pick<Figures, "dice" | "sides" | "bonus">): [number, number] => [
  Math.max(0, f.dice + f.bonus),
  Math.max(0, f.dice * f.sides + f.bonus),
];
export const middle = ([least, most]: readonly [number, number]): number => (least + most) / 2;
/** What a round does on the whole, in hits, at a chance in per cent. */
export const aRound = (f: Figures, percent: number): number => ((f.rate / 2) * percent * middle(harm(f))) / 100;

export interface Blast {
  /** Squares round the middle that it reaches. */
  reach: number;
  /** The harm on a save: "half", "none", or "same" where a save does nothing. */
  saved: "same" | "half" | "none";
  /** 0x0d dazzled, 0x0e stunned, 0 nothing beside the harm. */
  effect: number;
  lasts: boolean;
}
export function blastOf(rom: Uint8Array, blast: number): Blast {
  const at = BLASTS + blast * 5;
  return {
    effect: rom[at],
    reach: rom[at + 1],
    lasts: rom[at + 2] !== 0,
    saved: rom[at + 3] === 1 ? "half" : rom[at + 3] === 2 ? "none" : "same",
  };
}
/** The blasts that do harm: explosives, plasma and the launcher's rockets. The rest dazzle, stun, heal or leave a cloud. */
export const harmful = (blast: number): boolean => [6, 10, 11].includes(blast);
/** The chance in per cent that a place saves against a blast. */
export function saves(ram: Uint8Array, place: number): number {
  const target = ram[recordOf(ram, place) + 21];
  return Math.max(1, Math.min(19, 21 - target)) * 5;
}

const GRENADE_LAUNCHER = 0x10;
/** How far a member throws or shoots a thing: a launcher in the pack carries a grenade 12 squares. */
export const reachOf = (item: Item, held: readonly (Item | null)[]): number =>
  item.kind === 8 && held.some((i) => i?.id === GRENADE_LAUNCHER) ? 12 : item.range;

// What a creature shrugs off, from its list of marks (record +$43) and what it carries.
const marks = (ram: Uint8Array, at: number): Set<number> => new Set(ram.subarray(at + 67, at + 77));
/** The share of an item's hits that count against a foe: 0 none, 1 all. */
export function counts(ram: Uint8Array, place: number, item: Item | null): number {
  const at = recordOf(ram, place);
  const has = marks(ram, at);
  const kind = item ? item.kind : 0;
  let share = 1;
  // The marks that ask for a weapon in hand do nothing against bare fists.
  if (item) {
    if (has.has(0x17) && (item.id === 0x0e || item.id === 0x11)) share = 0;
    if (has.has(0x18) && kind === 3) share = 0;
    if (has.has(0x19) && [1, 2, 5].includes(kind)) share /= 2;
    if (has.has(0x1a) && kind >= 1 && kind <= 5) share /= 2;
    if (has.has(0x1b) && kind === 0) share /= 2;
    if (kind === 2) {
      if (has.has(0x14)) share = 0;
      else if (ram[at + 47] & 4) share *= 0.25;
      else if (ram[at + 47] & 2) share *= 0.5;
    }
  }
  return share;
}

// ---- the item under the player's hand

export type Counter = "shop" | "spoils" | "pack";
export interface InHand {
  where: Counter;
  item: Item;
  /** Held already, and not only under the frame. */
  held: boolean;
  /** Whose pack it is in. */
  owner: number | null;
  /** The slot it lies in there. */
  slot: number | null;
  /** The member under the frame while a thing is held: who would get it. */
  over: number | null;
  /** What the shop asks, or null. */
  asks: number | null;
}
const HIGHLIGHT = 0xd594;
/** The routine that writes the line under the menu, and the frame of the page that called it: they tell the screens apart. */
const LINE = 0xd5a0;
const FRAME = 0xd59c;
const COUNTER_LINE = 0x169c6;
const PACK_LINE = 0x7e6e;
/** In a pack's page the members stand after its thirteen slots, the shop and the way out. */
const PACK_TEAM = 15;
const STOCK = 0x6af6;
const STOCKED = 0xb9f3;
const IS_SHOP = 0xba60;
const MARKUP = 0x9e63;
/** Whose turn or page it is. */
export const ACTOR = 0xca20;

/** What the shop asks for an item at a price of its own. */
export const priceAt = (ram: Uint8Array, price: number): number => (price * ram[MARKUP]) >> 4;

/** The item the player holds or points at in a shop, among the spoils or in a member's pack; `open` tells whether one of those is on show at all. */
export function inHand(ram: Uint8Array, rom: Uint8Array): { open: Counter | null; hand: InHand | null } {
  const line = u32(ram, LINE);
  const frame = u32(ram, FRAME) & 0xffff;
  if (line === COUNTER_LINE && ram[SCREEN] === Screen.treasure) {
    const open: Counter = ram[IS_SHOP] ? "shop" : "spoils";
    const held = ram[frame - 12];
    const at = held < 0x80 ? held : ram[HIGHLIGHT];
    const item = at >= 9 && at - 9 < ram[STOCKED] ? itemAt(ram, STOCK + (at - 9) * 10, rom) : null;
    return {
      open,
      hand: item && {
        where: open,
        item,
        held: held < 0x80,
        owner: null,
        slot: null,
        over: held < 0x80 && ram[HIGHLIGHT] < TEAM_PLACES ? ram[HIGHLIGHT] : null,
        asks: open === "shop" ? priceAt(ram, item.price) : null,
      },
    };
  }
  if (line === PACK_LINE && ram[AREA] !== 0) {
    const owner = ram[ACTOR];
    if (owner >= TEAM_PLACES) return { open: null, hand: null };
    const held = ram[frame - 0x4c];
    const at = held < 0x80 ? held : ram[HIGHLIGHT];
    const item = at < SLOTS ? itemAt(ram, recordOf(ram, owner) + 84 + at * 10, rom) : null;
    const to = ram[HIGHLIGHT] - PACK_TEAM;
    return {
      open: "pack",
      hand: item && {
        where: "pack",
        item,
        held: held < 0x80,
        owner,
        slot: at,
        over: held < 0x80 && to >= 0 && to < TEAM_PLACES ? to : null,
        asks: null,
      },
    };
  }
  return { open: null, hand: null };
}

/** The slot an item is worn in, or null for a thing that is only carried. */
export const wornIn = (item: Item): number | null => WORN[item.sort] ?? null;

// ---- a fight

export interface Fighter {
  place: number;
  name: string;
  foe: boolean;
  hits: number;
  most: number;
  armour: number;
  weapon: string;
  /** The harm of one of its hits, and how many it tries in a round. */
  harm: [number, number];
  tries: number;
  attack: number;
  range: number;
}

/** The places still standing in a fight. */
export function fighters(ram: Uint8Array, rom: Uint8Array): Fighter[] {
  const out: Fighter[] = [];
  for (let place = 0; place < 56; place++) {
    const s = STATES + place * STATE;
    if (s + STATE > ACTOR) break;
    const state = ram[s];
    const at = recordOf(ram, place);
    if (state === 0 || state & 0xc0 || at + RECORD > STATES) continue;
    const f = figures(ram, rom, place);
    let name = "";
    for (let i = 0; i < 16 && ram[at + i]; i++) name += String.fromCharCode(ram[at + i]);
    out.push({
      place,
      name: named(name.replace(/\s+/g, " ")),
      foe: (ram[s + 1] & 1) === 0,
      hits: ram[s + 14],
      most: Math.max(ram[at + 46], ram[s + 14]),
      armour: f.armour,
      weapon: f.weapon?.name ?? "",
      harm: harm(f),
      tries: f.rate / 2 + ram[at + 39] / 2,
      attack: f.attack,
      range: f.range,
    });
  }
  return out;
}

/** The weapons and grenades a place can fight with: the one in hand first, then those in the pack, each once. */
export function arms(ram: Uint8Array, rom: Uint8Array, place: number): (Item | null)[] {
  if (place < TEAM_PLACES && ram[NO_GEAR] !== 0) return [null];
  const held = pack(ram, rom, place);
  const out: (Item | null)[] = [held[WEAPON_SLOT]];
  for (const item of held.slice(0, WEAPON_SLOT))
    if (item && item.sort === 0 && !out.some((i) => i && i.id === item.id && i.tier === item.tier)) out.push(item);
  return out;
}

export interface Blow {
  /** Per cent, or null when it does not reach. */
  hit: number | null;
  /** What a turn takes off on the whole. */
  about: number;
  /** The foe shrugs the weapon off. */
  none: boolean;
}

/** What a place's turn with a weapon does to a foe, from where both stand. */
export function blow(ram: Uint8Array, rom: Uint8Array, place: number, weapon: Item | null, foe: Fighter): Blow {
  const away = squares(ram, place, foe.place);
  const f = figures(ram, rom, place, { weapon });
  const share = counts(ram, foe.place, weapon);
  if (weapon?.blast) {
    // A thing that bursts is thrown at a square: the target's armour does not help it.
    const hit = chance(f.attack, 50, away, reachOf(weapon, pack(ram, rom, place)));
    const b = blastOf(rom, weapon.blast);
    const saved = saves(ram, foe.place) / 100;
    const full = !harmful(weapon.blast) ? 0 : Math.max(0, middle([weapon.dice, weapon.dice * weapon.sides]) + weapon.bonus + weapon.tier);
    const each = full * (b.saved === "same" ? 1 : b.saved === "half" ? 1 - saved / 2 : 1 - saved);
    return { hit, about: hit === null ? 0 : (each * hit) / 100, none: false };
  }
  const hit = chance(f.attack, foe.armour, away, f.range);
  return { hit: hit, about: hit === null ? 0 : aRound(f, hit) * share, none: share === 0 };
}

/** Who stands within a blast round a place: the foes, and the team's own side. */
export function within(ram: Uint8Array, all: readonly Fighter[], centre: number, reach: number): { foes: number; own: number } {
  const near = all.filter((f) => {
    const [p, q] = [STATES + centre * STATE, STATES + f.place * STATE];
    const dx = Math.abs(ram[p + 18] - ram[q + 18]);
    const dy = Math.abs(ram[p + 19] - ram[q + 19]);
    return 2 * Math.max(dx, dy) + Math.min(dx, dy) <= 2 * reach + 1;
  });
  return { foes: near.filter((f) => f.foe).length, own: near.filter((f) => !f.foe).length };
}

/**
 * The target under the player's frame, with the game's own chance; null while there is none. The
 * numbers stay behind from the turn before: `aimKey` tells whether they have changed since.
 */
export function aimed(ram: Uint8Array): { place: number; hit: number; away: number } | null {
  const place = ram[0xd513];
  const value = ram[0xd511];
  const actor = ram[ACTOR];
  if (place >= 56 || value === 0 || value > 19 || actor >= TEAM_PLACES || ram[STATES + place * STATE] !== 1) return null;
  return squares(ram, actor, place) === ram[0xd512] ? { place, hit: value * 5, away: ram[0xd512] } : null;
}
export const aimKey = (ram: Uint8Array): string => ram.subarray(0xd511, 0xd514).join();

// ---- skills and levels

/** The fourteen skills in the game's order; the first four are the careers' own. */
export const SKILLS = [
  "Pilot rocket",
  "Treat wounds",
  "Tactics",
  "Bypass security",
  "Zero gravity",
  "Perception",
  "Demolition",
  "Stealth",
  "Climbing",
  "Fast talk",
  "First aid",
  "Repair rocket",
  "Library search",
  "Programming",
];
export const SKILL_MOST = 12;

/** The chance in per cent of an ordinary try: 8 a point up to twice the level, then 2, and the ability on top. No point, no try. */
export function skillChance(rom: Uint8Array, skill: number, points: number, level: number, abilities: readonly number[]): number {
  if (points <= 0) return 0;
  const full = 2 * level;
  const value = points <= full ? points * 8 : (points - full) * 2 + full * 8;
  return Math.min(100, value + (abilities[rom[SKILL_ABILITY + skill]] ?? 0));
}
/** Which ability helps a skill. */
export const skillAbility = (rom: Uint8Array, skill: number): string => ABILITIES[rom[SKILL_ABILITY + skill]] ?? "";

export interface Grown {
  place: number;
  name: string;
  career: number;
  race: number;
  level: number;
  experience: number;
  /** What the next level asks, or null at the last. */
  next: number | null;
  /** What the one after asks: a member keeps no more than one short of it when it trains. */
  after: number | null;
  /** The hits the next level brings, least and most. */
  hits: [number, number];
  /** How many steps of five in a hundred the next level adds to every shot. */
  attack: number;
  /** The next level makes it one step easier to escape a blast. */
  save: boolean;
  /** The next level lets a warrior pick a weapon. */
  pick: boolean;
  abilities: number[];
  skills: number[];
  /** Weapons a warrior has picked, by base item. */
  picked: number[];
}
export const LAST_LEVEL = 8;

export function grown(ram: Uint8Array, rom: Uint8Array, place: number): Grown {
  const at = recordOf(ram, place);
  const [career, level] = [ram[at + 24], ram[at + 25]];
  // Four careers of eight thresholds each; the last of each is out of reach.
  const need = (l: number): number | null => (l < 2 || l > LAST_LEVEL ? null : u32(rom, EXPERIENCE + (career - 1) * 32 + (l - 2) * 4));
  const con = table(rom, CON_HITS, ram[at + 18]);
  const gain = career === 3 ? con : Math.min(2, con);
  const die = rom[HITS_DIE + career - 1];
  const attackAt = (l: number) => rom[ATTACKS + career * 8 + l - 10];
  let name = "";
  for (let i = 0; i < 16 && ram[at + i]; i++) name += String.fromCharCode(ram[at + i]);
  return {
    place,
    name: named(name),
    career,
    race: ram[at + 23],
    level,
    experience: u32(ram, at + 30),
    next: need(level + 1),
    after: need(level + 2),
    hits: [Math.max(1, 1 + gain) + 4, Math.max(1, die + gain) + 4],
    attack: level < LAST_LEVEL ? attackAt(level + 1) - attackAt(level) : 0,
    save: (level + 1) % 2 === 0,
    pick: career === 3 && (level + 1) % 2 === 0,
    abilities: [...ram.subarray(at + 16, at + 21)],
    skills: [...ram.subarray(at + 49, at + 63)],
    picked: [...ram.subarray(at + 77, at + 82)].filter(Boolean),
  };
}

/** The careers a race may take, and what the race does to the five abilities. */
export const raceChanges = (rom: Uint8Array, race: number): number[] =>
  Array.from({ length: 5 }, (_, i) => sign(rom[RACE_CHANGES + race * 5 + i]));
export const RACE_CAREERS: Record<number, number[]> = { 1: [1, 2, 3, 4], 2: [1, 3], 3: [2] };
export const careerFigures = (rom: Uint8Array, career: number) => ({
  die: rom[HITS_DIE + career - 1],
  attackFirst: rom[ATTACKS + career * 8 - 8],
  attackLast: rom[ATTACKS + career * 8 - 2],
  second: u32(rom, EXPERIENCE + (career - 1) * 32),
  last: u32(rom, EXPERIENCE + (career - 1) * 32 + 24),
});

// The two pages on which points and weapons are handed out keep their lists on the stack; the lists
// themselves tell that the page is on show.
const STACK = 0xfc00;
export interface Handing {
  place: number;
  /** The points still to give, and those of this session. */
  left: number;
  of: number;
  /** The skill under the frame, or null. */
  at: number | null;
  /** Points as they stand now, by skill, those given in this session among them. */
  points: Map<number, number>;
  /** Given in this session. */
  given: Map<number, number>;
}
export function handing(ram: Uint8Array): Handing | null {
  for (let a = STACK; a < 0xff80; a += 2) {
    // The career's own skill, then the ten general ones in their order, each with its points.
    if (ram[a + 2] !== 4 || ram[a] > 3) continue;
    if (!Array.from({ length: 10 }, (_, i) => ram[a + 2 + i * 2] === i + 4).every(Boolean)) continue;
    const frame = a + 0x68;
    const of = u16(ram, frame - 6);
    const place = ram[ACTOR];
    if ((of !== 4 && of !== 8) || place >= TEAM_PLACES || u16(ram, frame - 8) !== of / 2) return null;
    const order = [ram[a], ...Array.from({ length: 10 }, (_, i) => i + 4)];
    const given = new Map<number, number>();
    let n = 0;
    for (let i = 0; i < of; i++) {
      const pick = ram[frame - 0x52 + i];
      if (pick > 10) break;
      n++;
      given.set(order[pick], (given.get(order[pick]) ?? 0) + 1);
    }
    const at = ram[HIGHLIGHT];
    return {
      place,
      left: of - n,
      of,
      at: at <= 10 ? order[at] : null,
      points: new Map(order.map((s, i) => [s, ram[a + 1 + i * 2]])),
      given,
    };
  }
  return null;
}
/** The weapons a warrior may pick, by base item, in the page's order. */
export const PICKS = [3, 8, 6, 0x0e, 9, 0x0a];

// ---- ships

export interface Gun {
  name: string;
  /** How many still work, and of how many. */
  works: number;
  of: number;
  /** Shots left in them, and magazines to reload from; null for a gun that needs none. */
  shots: number | null;
  spare: number | null;
  range: number;
  harm: number;
  /** Steps of five in a hundred it is easier (or harder) to hit with. */
  easier: number;
  /** Ready to fire this round. */
  ready: number;
}
export interface Ship {
  name: string;
  /** Hull, controls, engines: now and whole. */
  hull: [number, number];
  controls: [number, number];
  engines: [number, number];
  guns: Gun[];
  /** How many steps of five in a hundred its size makes it easier to hit. */
  size: number;
}
export interface ShipFight {
  own: Ship;
  foe: Ship;
  range: number;
  /** What the better pilot has gained this round, in steps of five in a hundred. */
  edge: number;
  /** The chance in per cent that one of the foe's plain shots hits, by its gun. */
  theirs: Map<string, number>;
  /** The team's chances: a member's attack, and per gun its plain shot. */
  crew: { name: string; hits: number[] }[];
  /** With its engines or controls gone the foe can be boarded, once the ships touch. */
  board: boolean;
}
/** What aiming at a part costs, in steps of five in a hundred: hull, controls, weapons, engines. */
const AIM = 0x196b6;
export const PARTS = ["hull", "controls", "weapons", "engines"] as const;
export const aimCost = (rom: Uint8Array): number[] => [...rom.subarray(AIM, AIM + 4)];

const OWN_SHIP = 0x98f6;
const FOE_SORT = 0x9924;
const FOE_GUNNERS = 0x9925;

function shipAt(ram: Uint8Array, rom: Uint8Array, at: number, range: number): Ship {
  const guns: Gun[] = [];
  for (let i = 0; i < 4; i++) {
    const g = at + 12 + i * 5;
    const id = ram[g];
    if (id > 8) continue;
    const arm = SHIP_ARMS + id * 5;
    const loads = rom[arm + 1] !== 0;
    const spare = loads ? ram[g + 4] : null;
    const shots = loads ? ram[g + 3] : null;
    guns.push({
      name: itemName(rom, [rom[arm + 4]]),
      works: ram[g + 2],
      of: ram[g + 1],
      shots,
      spare,
      range: rom[arm],
      harm: rom[arm + 2],
      easier: sign(rom[arm + 3]),
      ready: rom[arm] >= range ? Math.min(ram[g + 2], shots === null ? ram[g + 2] : shots) : 0,
    });
  }
  const part = (o: number): [number, number] => [u16(ram, at + 0x24 + o), u16(ram, at + o)];
  return { name: itemName(rom, [ram[at + 0x22]]), hull: part(0), controls: part(2), engines: part(6), guns, size: ram[at + 8] };
}

/** Where the other ship's record lies on the stack: it begins as the cartridge's own record of its sort. */
function foeShip(ram: Uint8Array, rom: Uint8Array): number | null {
  const sort = ram[FOE_SORT];
  if (sort > 4) return null;
  const like = SHIPS + sort * 34;
  for (let a = STACK; a < 0xffc0; a += 2) {
    let same = ram[a + 0x22] >= 0xc8 && ram[a + 0x22] <= 0xe0;
    // The figures of a whole ship and the sort of each gun never change in a fight.
    for (let i = 0; same && i < 12; i++) same = ram[a + i] === rom[like + i];
    for (let i = 12; same && i < 32; i += 5) same = ram[a + i] === rom[like + i];
    if (same) return a;
  }
  return null;
}

/**
 * The chance the game shows and uses for a d20 that must reach `needs`. Under 0 the game takes the number
 * for a huge one, so a shot that ought to be certain hits on a 20 alone.
 */
const percent = (needs: number): number => (needs < 0 || needs > 19 ? 5 : Math.min(95, (21 - needs) * 5));

export function shipFight(ram: Uint8Array, rom: Uint8Array, crew: readonly { name: string; place: number }[]): ShipFight | null {
  if (ram[SCREEN] !== 5) return null;
  const at = foeShip(ram, rom);
  if (at === null) return null;
  const frame = at + 0xba;
  const range = ram[frame - 0xd2];
  if (range > 5) return null;
  const edge = ram[frame - 0xd3];
  const own = shipAt(ram, rom, OWN_SHIP, range);
  const foe = shipAt(ram, rom, at, range);
  const gain = edge <= 3 ? edge : 0;
  const theirs = new Map(foe.guns.map((g) => [g.name, percent(ram[FOE_GUNNERS] + gain - (4 - range) - own.size - g.easier)]));
  return {
    own,
    foe,
    range,
    edge: gain,
    theirs,
    crew: crew.map((m) => ({
      name: m.name,
      hits: own.guns.map((g) => percent(60 - ram[recordOf(ram, m.place) + 34] - gain - (4 - range) - foe.size - g.easier)),
    })),
    board: foe.controls[0] === 0 || foe.engines[0] === 0,
  };
}
