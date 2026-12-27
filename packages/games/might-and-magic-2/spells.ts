// Might and Magic II: the spell book. Pure (no Node, no browser).
//
// - Which spells a member knows: 48 bits from +$56 of the party record (panels.ts, spellBits).
// - The spells' names: read from the player's own ROM at run time (text block $395: 96 names, the
//   sorcerer's 48 then the cleric's 48, by level). Nothing of the game's text is kept here.
// - Costs, when each may be cast, and where the unknown ones are sold: the public spell list
//   (dungeoncrawl-classics.com, MM2 spells database, written for the PC game), as numbers and
//   our own short words. The costs and when each may be cast were then set beside this game's own table
//   (ROM $BF842, two bytes a spell): 94 agree, and the two that differ are given as this game has them.
// - What each does (DOES, STRIKES): read in this game's own spell code, in our own words.
// - The spells a member is taught free when training brings a new spell level: ROM $BF74B and $BF76B.
// - The level needed: spell level N at character level 2N - 1 for a cleric or sorcerer, and
//   2N + 5 (levels 1 to 7 only) for a paladin or archer, as every row of the public list agrees.
// - Where the map bans Teleport, Etherealize or Surface: the public map list (places.ts, bansOf).

import { isSector } from "./places.ts";
import { textBlock } from "./foes.ts";
import type { Odds } from "./foes.ts";

const BLOCK_SPELL_NAMES = 0x395;

/** When a spell may be cast: in a fight only, out of one only, or either. */
export type When = "fight" | "peace" | "any";
/** Where: outdoors only (the 20 sectors), indoors only, or anywhere. */
export type Where = "out" | "in" | "any";

export interface SpellRule {
  /** 0 to 47 in the class's list (the bit number), the level 1 to 9. */
  level: number;
  /** Spell points: a fixed number, or so many for each level of the caster ("lv"), or `fixed` plus one a foe ("foes"). */
  sp: number;
  per?: "lv" | "foes" | "bonus";
  gems: number;
  when: When;
  where: Where;
  /** Which of the map's bans applies (places.ts, bansOf). */
  ban?: "teleport" | "etherealize" | "surface";
  /** Where it is sold or found, in our own words (shown with "Where sold"). */
  sold: string;
}

const r = (
  level: number,
  sp: number | [number, "lv" | "foes" | "bonus"],
  gems: number,
  when: When,
  where: Where,
  sold: string,
  ban?: SpellRule["ban"],
): SpellRule => ({
  level,
  sp: typeof sp === "number" ? sp : sp[0],
  ...(typeof sp === "number" ? {} : { per: sp[1] }),
  gems,
  when,
  where,
  sold,
  ...(ban ? { ban } : {}),
});
const lv = (n: number): [number, "lv"] => [n, "lv"];

/** The sorcerer's 48, in the game's order (the ROM's list of names agrees with the public list's order). */
export const SORCERER: SpellRule[] = [
  r(1, 1, 0, "any", "any", "Middlegate mage guild (7,14), 10 gold"),
  r(1, 1, 0, "peace", "any", "known from the start or found"),
  r(1, lv(1), 1, "fight", "any", "Middlegate mage guild (7,14), 1000 gold"),
  r(1, 1, 0, "fight", "any", "known from the start or found"),
  r(1, 1, 0, "peace", "any", "known from the start or found"),
  r(1, 1, 0, "peace", "any", "known from the start or found"),
  r(1, 1, 0, "fight", "any", "Middlegate mage guild (7,14), 50 gold"),
  r(2, lv(2), 0, "peace", "out", "a reward from the wizard Nordon in Middlegate (10,2)"),
  r(2, 2, 0, "fight", "any", "not sold"),
  r(2, 2, 1, "fight", "any", "Middlegate mage guild (7,14), 100 gold"),
  r(2, 2, 0, "peace", "any", "not sold"),
  r(2, 2, 0, "peace", "any", "not sold"),
  r(2, 2, 1, "peace", "any", "found in Corak's Cave (Lloyd waits at 7,11)"),
  r(2, lv(1), 1, "any", "any", "Sandsobar mage guild (6,7), 400 gold"),
  r(3, lv(1), 2, "fight", "any", "Sandsobar mage guild (6,7), 200 gold"),
  r(3, 3, 0, "peace", "out", "not sold"),
  r(3, 3, 0, "fight", "any", "not sold"),
  r(3, lv(1), 2, "fight", "any", "Sandsobar mage guild (6,7), 1000 gold"),
  r(3, 3, 2, "fight", "any", "not sold"),
  r(3, lv(3), 2, "peace", "in", "Sandsobar, 7,4, 100 gold"),
  r(4, lv(1), 3, "fight", "any", "Sandsobar mage guild (6,7), 500 gold"),
  r(4, 4, 3, "fight", "any", "Tundara mage guild (14,13), 600 gold"),
  r(4, lv(1), 3, "fight", "any", "Tundara mage guild (14,13), 2000 gold"),
  r(4, 4, 0, "peace", "any", "not sold"),
  r(4, 4, 0, "fight", "any", "not sold"),
  r(4, 4, 3, "fight", "any", "not sold"),
  r(5, 5, 5, "fight", "any", "Tundara mage guild (14,13), 3000 gold"),
  r(5, 5, 5, "fight", "any", "found in sector C1 (1,8)"),
  r(5, lv(2), 5, "fight", "out", "Tundara mage guild (14,13), 3000 gold"),
  r(5, 5, 0, "peace", "any", "not sold"),
  r(5, 5, 0, "peace", "any", "not sold", "teleport"),
  r(6, 6, 6, "fight", "any", "Vulcania mage guild, 5000 gold"),
  r(6, 6, 6, "fight", "any", "not sold"),
  r(6, lv(2), 6, "fight", "any", "Vulcania mage guild, 5000 gold"),
  r(6, 6, 6, "peace", "any", "not sold"),
  r(6, lv(2), 6, "fight", "any", "Vulcania mage guild, 5000 gold"),
  r(7, lv(3), 7, "fight", "any", "found in sector A2 (15,11)"),
  r(7, 7, 100, "peace", "any", "Vulcania mage guild, 25000 gold"),
  r(7, 7, 7, "peace", "any", "not sold", "etherealize"),
  r(7, 7, 7, "fight", "any", "not sold"),
  r(8, lv(3), 8, "fight", "any", "not sold"),
  r(8, lv(3), 8, "fight", "any", "Atlantium mage guild, 50000 gold"),
  r(8, [8, "foes"], 8, "fight", "out", "Atlantium mage guild, 50000 gold"),
  r(8, 8, 8, "fight", "any", "not sold"),
  r(9, 10, 10, "fight", "any", "Atlantium mage guild, 100000 gold"),
  r(9, lv(3), 10, "fight", "any", "Atlantium mage guild, 100000 gold"),
  r(9, [10, "foes"], 20, "fight", "out", "found in sector D1 (5,6), on one day of the year only"),
  r(9, [50, "bonus"], 50, "peace", "any", "found in Gemmaker's Cave (3,3)"),
];

/** The cleric's 48 (also the paladin's), in the game's order. */
export const CLERIC: SpellRule[] = [
  r(1, 1, 0, "fight", "any", "Middlegate temple (7,7), 10 gold"),
  r(1, 1, 0, "any", "any", "Middlegate temple (7,7), 10 gold"),
  r(1, 1, 0, "fight", "any", "known from the start or found"),
  r(1, 1, 0, "any", "any", "known from the start or found"),
  r(1, 1, 0, "peace", "any", "known from the start or found"),
  r(1, lv(1), 1, "any", "any", "Middlegate temple (7,7), 1000 gold"),
  r(1, 1, 0, "fight", "any", "known from the start or found"),
  r(2, 2, 0, "any", "any", "not sold"),
  r(2, 2, 1, "fight", "any", "Sandsobar temple (6,11), 250 gold"),
  r(2, 2, 0, "peace", "out", "the old druid in sector C3 (1,9)"),
  r(2, 2, 0, "fight", "any", "not sold"),
  r(2, 2, 1, "any", "any", "Sandsobar temple (6,11), 300 gold"),
  r(2, 2, 0, "fight", "any", "not sold"),
  r(2, 2, 1, "fight", "any", "Sandsobar temple (6,11), 200 gold"),
  r(3, 3, 2, "fight", "any", "Tundara temple (11,13), 400 gold"),
  r(3, 3, 2, "peace", "any", "not sold"),
  r(3, 3, 0, "any", "any", "not sold"),
  r(3, 3, 0, "fight", "any", "not sold"),
  r(3, 3, 0, "peace", "any", "Tundara temple (11,13), 100 gold"),
  r(3, 3, 2, "peace", "out", "a man by the river in sector C2 (11,1), 50 gold"),
  r(4, 4, 3, "fight", "any", "not sold"),
  r(4, 4, 3, "peace", "out", "found in sector A1 (8,8)"),
  r(4, 4, 0, "any", "any", "not sold"),
  r(4, 4, 3, "peace", "any", "Tundara temple (11,13), 500 gold"),
  r(4, 4, 0, "peace", "any", "not sold", "surface"),
  r(4, 4, 3, "fight", "any", "Vulcania temple (11,8), 2000 gold"),
  r(5, 5, 5, "fight", "any", "found in sector A1 (1,14)"),
  r(5, 5, 5, "fight", "any", "not sold"),
  r(5, 5, 5, "fight", "any", "found in sector B4 (8,1)"),
  r(5, 5, 5, "fight", "any", "not sold"),
  r(5, 5, 5, "any", "any", "Vulcania temple (11,8), 3000 gold"),
  r(6, 6, 6, "peace", "out", "found in sector E4 (8,8)"),
  r(6, 6, 6, "peace", "any", "not sold"),
  r(6, 6, 6, "any", "any", "not sold"),
  r(6, 6, 6, "fight", "any", "found in sector A4 (1,1)"),
  r(6, 6, 6, "peace", "out", "found in sector A4 (8,8)"),
  r(7, 7, 7, "fight", "any", "found in sector E4 (14,1)"),
  r(7, 7, 7, "fight", "any", "Vulcania temple (11,8), 10000 gold"),
  r(7, 7, 7, "fight", "out", "not sold"),
  r(7, 7, 7, "any", "any", "not sold"),
  r(8, 8, 8, "fight", "any", "found in sector E1 (14,14)"),
  r(8, 8, 8, "peace", "out", "found in sector E1 (8,8)"),
  r(8, 8, 8, "fight", "any", "Atlantium temple (4,7), 20000 gold"),
  r(8, 8, 8, "peace", "any", "not sold"),
  r(9, 10, 20, "fight", "any", "the elder druid in Druid's Cave (15,14)"),
  r(9, 10, 10, "fight", "any", "found in sector C1 (5,5), facing south"),
  r(9, 10, 10, "peace", "any", "Atlantium temple (4,7), 50000 gold"),
  r(9, 10, 50, "peace", "any", "Atlantium temple (4,7), 100000 gold"),
];

/** Which list a class casts from, and the level it needs for spell level N. Null for a class that casts nothing. */
export function casterOf(job: number): { list: "sorcerer" | "cleric"; needs(level: number): number | null } | null {
  // 0 Knight, 1 Paladin, 2 Archer, 3 Cleric, 4 Sorcerer, 5 Robber, 6 Ninja, 7 Barbarian.
  if (job === 3) return { list: "cleric", needs: (n) => 2 * n - 1 };
  if (job === 4) return { list: "sorcerer", needs: (n) => 2 * n - 1 };
  if (job === 1) return { list: "cleric", needs: (n) => (n <= 7 ? 2 * n + 5 : null) };
  if (job === 2) return { list: "sorcerer", needs: (n) => (n <= 7 ? 2 * n + 5 : null) };
  return null;
}

/** The highest spell level a member of this class and level may cast (0 for none). */
export function highestLevel(job: number, level: number): number {
  const c = casterOf(job);
  if (!c) return 0;
  let best = 0;
  for (let n = 1; n <= 9; n++) {
    const need = c.needs(n);
    if (need !== null && level >= need) best = n;
  }
  return best;
}

/** A spell's cost in spell points at a caster's level, in words when it depends on the fight. */
export function spCost(rule: SpellRule, level: number): { points: number; text: string } {
  if (rule.per === "lv") return { points: rule.sp * level, text: String(rule.sp * level) };
  if (rule.per === "foes") return { points: rule.sp, text: `${rule.sp} + 1 a foe` };
  if (rule.per === "bonus") return { points: rule.sp, text: `${rule.sp} + the item's bonus` };
  return { points: rule.sp, text: String(rule.sp) };
}

/** The spells that come free with a new spell level at the training ground, by place in each list. */
const TAUGHT = {
  sorcerer: [1, 3, 4, 5, 8, 10, 11, 15, 16, 18, 23, 24, 25, 29, 30, 32, 34, 38, 39, 40, 43],
  cleric: [2, 3, 4, 6, 7, 10, 12, 15, 16, 17, 20, 22, 24, 27, 29, 32, 33, 38, 39, 43],
};

/** What each spell does in this game, as its own code has it. */
const DOES: Record<"sorcerer" | "cleric", string[]> = {
  sorcerer: [
    "wakes everybody who sleeps",
    "shows the bonus and the charges of what the caster carries",
    "2-6 damage a level to one foe",
    "4-8 fire damage to one foe",
    "one step of light",
    "tells the square the party is on",
    "puts foes to sleep: 4 and the caster's level, ten at most",
    "a view from above for 5 steps a level",
    "8-16 electric damage to one foe",
    "tells about one foe",
    "jumps two squares ahead",
    "the party floats above the ground",
    "marks a square, and brings the party back to it",
    "adds the caster's level and 10 to the party's guard against magic",
    "4-8 acid damage a level to one foe",
    "flies the party to another sector",
    "nothing found: this game's fight code never asks for it",
    "2-6 electric damage a level to each of 4 foes",
    "holds foes in a web: 4 and the caster's level, ten at most",
    "a view of the walls around for 5 steps a level",
    "6 cold damage a level to one foe",
    "takes the wits of 5 foes",
    "2-6 fire damage a level to each of 6 foes",
    "keeps the party from being taken by surprise",
    "halves the blows struck close by, for this fight",
    "leaves the fight at once",
    "100 damage to one foe",
    "kills 3 foes outright",
    "2-8 damage a level to each of 10 foes",
    "one rest without an ambush",
    "moves the party up to 9 squares",
    "destroys 3 foes; one that withstands it takes 50 damage",
    "weak foes cannot run away",
    "10 cold damage a level to each of 3 foes",
    "gives an item 1 to 6 charges more",
    "20 electric damage a level to one foe",
    "2-12 damage a level to each of 10 foes",
    "makes a second of an item in the backpack, but not of the rarest",
    "walks the party through one wall",
    "strikes 10 foes with something different each time",
    "20-40 fire damage a level to one foe",
    "8-16 electric damage a level to each of 10 foes",
    "25-45 damage to every foe",
    "halves all that hits the party, for this fight",
    "1000 damage to one foe",
    "5-20 fire damage a level to each of 10 foes",
    "40-200 damage to every foe",
    "adds 1 to an item's bonus",
  ],
  cleric: [
    "frightens 10 foes",
    "wakes everybody who sleeps",
    "the whole party hits more often, for this fight",
    "heals 8 hit points",
    "one step of light",
    "heals 1-10 hit points a level",
    "destroys the undead, stronger ones from a higher level",
    "heals 15 hit points",
    "one member fights as if 6 levels higher, for this fight",
    "opens a way to another sector, by the day",
    "4-15 damage to one foe",
    "adds to the party's guard against fire, cold, electricity and acid",
    "silences foes: 4 and the caster's level, ten at most",
    "weakens 10 foes",
    "25 cold damage to each of 5 foes",
    "8 food more for each member with room for it",
    "cures poison",
    "holds 5 foes still",
    "20 steps of light",
    "the party walks on water",
    "12-60 acid damage to each of 3 foes",
    "opens the way to the Plane of Air",
    "cures disease",
    "brings a member back to the alignment they were born with",
    "brings the party out to the surface",
    "adds half the caster's level to the party's blows, for this fight",
    "shuts one foe in air",
    "8-40 damage to each of 10 foes",
    "one member strikes 10 foes at once, then falls unconscious",
    "paralyses 10 foes",
    "cures every condition but death, stone and worse",
    "opens the way to the Plane of Earth",
    "makes a member 1 to 10 years younger, now and then older",
    "turns stone back to flesh",
    "shuts one foe in water",
    "opens the way to the Plane of Water",
    "shuts one foe in earth",
    "256-655 fire damage to one foe",
    "10-100 damage to each of 10 foes, and heals each member as much",
    "raises the dead, 9 times in 10; it costs them a year",
    "shuts one foe in fire",
    "opens the way to the Plane of Fire",
    "halves the hit points of 2 foes",
    "takes the party to a town",
    "heals the whole party; the caster ages 5 years; once a fight",
    "destroys the undead",
    "brings back even the eradicated; it costs Endurance and 5 years",
    "frees an item of its curse",
  ],
};

/** The spells that take hit points: so much for each level of the caster, or one amount, to so many foes, of a kind a foe may resist. */
interface Strike {
  least: number;
  most: number;
  foes: number;
  kind: "Fire" | "Electricity" | "Cold" | "Acid" | "";
  each: boolean;
}
const hit = (least: number, most: number, foes: number, kind: Strike["kind"], each = false): Strike => ({ least, most, foes, kind, each });
const STRIKES: Record<"sorcerer" | "cleric", Record<number, Strike>> = {
  sorcerer: {
    2: hit(2, 6, 1, "", true),
    3: hit(4, 8, 1, "Fire"),
    8: hit(8, 16, 1, "Electricity"),
    14: hit(4, 8, 1, "Acid", true),
    17: hit(2, 6, 4, "Electricity", true),
    20: hit(6, 6, 1, "Cold", true),
    22: hit(2, 6, 6, "Fire", true),
    26: hit(100, 100, 1, ""),
    28: hit(2, 8, 10, "", true),
    33: hit(10, 10, 3, "Cold", true),
    35: hit(20, 20, 1, "Electricity", true),
    36: hit(2, 12, 10, "", true),
    40: hit(20, 40, 1, "Fire", true),
    41: hit(8, 16, 10, "Electricity", true),
    42: hit(25, 45, 10, ""),
    44: hit(1000, 1000, 1, ""),
    45: hit(5, 20, 10, "Fire", true),
    46: hit(40, 200, 10, ""),
  },
  cleric: {
    10: hit(4, 15, 1, ""),
    14: hit(25, 25, 5, "Cold"),
    20: hit(12, 60, 3, "Acid"),
    27: hit(8, 40, 10, ""),
    37: hit(256, 655, 1, "Fire"),
    38: hit(10, 100, 10, ""),
  },
};

const listOf = (id: number) => (id < 48 ? "sorcerer" : "cleric");
/** One of the ROM's 96 spells: its rule and what it does. */
export function spellAt(id: number): SpellRule & { does: string } {
  const list = listOf(id);
  return { ...(list === "sorcerer" ? SORCERER : CLERIC)[id % 48]!, does: DOES[list][id % 48]! };
}
/** As the guilds and temples number them: "S1/3", "C2/1". */
export function spellTag(id: number): string {
  const list = id < 48 ? SORCERER : CLERIC;
  return `${id < 48 ? "S" : "C"}${list[id % 48]!.level}/${numberInLevel(list, id % 48)}`;
}
/** Why a member cannot learn a spell now, or "" when they can. */
export function learnable(m: { name: string; jobNumber: number; spellLevel: number; spells: number[] }, id: number): string {
  if (casterOf(m.jobNumber)?.list !== listOf(id)) return `not for ${m.name}`;
  if (m.spells.includes(id % 48)) return `${m.name} knows it`;
  const { level } = spellAt(id);
  return m.spellLevel < level ? `${m.name} needs spell level ${level}` : "";
}

/** Where a spell not known comes from: the training ground, or the shop or place in the rule. */
export function sourceOf(list: "sorcerer" | "cleric", i: number, needs: number | null): string {
  const rule = (list === "sorcerer" ? SORCERER : CLERIC)[i]!;
  return TAUGHT[list].includes(i) ? `free at the training ground with level ${needs ?? "?"}` : rule.sold;
}

/** The setting "Spell book": off (as the original game), the spells known, or those and where the rest are sold. */
export type SpellLevel = "off" | "known" | "where";
export const SPELL_LEVELS: { value: SpellLevel; label: string }[] = [
  { value: "off", label: "Off" },
  { value: "known", label: "Known" },
  { value: "where", label: "Where sold" },
];
export function spellLevel(text: string | null | undefined): SpellLevel {
  return text === "known" || text === "where" ? text : "off";
}

/** The names of the 96 spells from the ROM, sorcerer's then cleric's, or null for a ROM without them. */
export function spellNames(rom: Uint8Array): string[] | null {
  const names = textBlock(rom, BLOCK_SPELL_NAMES, 96);
  // The game shortens long names with a full stop or a slash; they are shown as the game has them.
  return names;
}

/** Where the party is, for "usable here". */
export interface Here {
  area: number;
  fighting: boolean;
  /** The map's bans (places.ts, bansOf). */
  bans: { teleport: boolean; etherealize: boolean; surface: boolean };
}

export interface SpellLine {
  /** 1 to 9, and the number within the level (as the game's Cast menu counts). */
  level: number;
  number: number;
  name: string;
  cost: string;
  gems: number;
  /** True when it may be cast here and now (setting aside spell points and gems). */
  usable: boolean;
  /** Why not, or when it may be cast, in a few words. */
  note: string;
  /** False when the caster's level is too low for it. */
  levelOk: boolean;
  /** True when the caster has the spell points and gems for it now. */
  afford: boolean;
}

export interface CasterView {
  name: string;
  /** Which of the two lists the member casts from. */
  list: "sorcerer" | "cleric";
  job: string;
  level: number;
  sp: number;
  spMax: number;
  gems: number;
  /** The highest spell level the member's level allows (0: none yet). */
  highest: number;
  /** The level at which the member's class casts its first spell. */
  first: number;
  known: SpellLine[];
  /** With "Where sold": the spells not known up to one level above what the member may cast now, and where each is sold or found. */
  unknown: { level: number; number: number; name: string; sold: string }[];
}

export interface SpellBookView {
  on: boolean;
  why: string;
  level: SpellLevel;
  casters: CasterView[];
  /** The same by class and level, as the Spells page draws it. */
  parts: BookPart[];
}

/** The number of each spell within its level (1 to 7), from its place in the list of 48. */
export function numberInLevel(list: SpellRule[], i: number): number {
  let n = 0;
  for (let k = 0; k <= i; k++) if (list[k].level === list[i].level) n++;
  return n;
}

/** Why a spell cannot be cast here, or "" when it can. */
export function notHere(rule: SpellRule, here: Here | null): string {
  if (!here) return "";
  if (rule.when === "fight" && !here.fighting) return "only in a fight";
  if (rule.when === "peace" && here.fighting) return "not in a fight";
  const outdoor = isSector(here.area);
  if (rule.where === "out" && !outdoor) return "only outdoors";
  if (rule.where === "in" && outdoor) return "only indoors";
  if (rule.ban && here.bans[rule.ban]) return "this place forbids it";
  return "";
}

/**
 * The spell book: for each member who casts, the spells known with their cost at the member's
 * level and whether each may be cast here and now; with "Where sold", the ones not known that the
 * member's class casts and where each is sold or found.
 */
export function spellBookView(
  names: string[] | null,
  party: { name: string; job: string; jobNumber: number; level: number; sp: number; spMax: number; gems: number; spells: number[] }[],
  here: Here | null,
  level: SpellLevel,
): SpellBookView {
  if (level === "off")
    return { on: false, why: "The spell book is off, as in the original game (the Spell book setting).", level, casters: [], parts: [] };
  const casters: CasterView[] = [];
  for (const m of party) {
    const c = casterOf(m.jobNumber);
    if (!c) continue;
    const list = c.list === "sorcerer" ? SORCERER : CLERIC;
    const offset = c.list === "sorcerer" ? 0 : 48;
    const highest = highestLevel(m.jobNumber, m.level);
    const nameOf = (i: number) => names?.[offset + i] ?? `Spell ${list[i].level}-${numberInLevel(list, i)}`;
    const known: SpellLine[] = [];
    for (const i of m.spells) {
      const rule = list[i];
      if (!rule) continue;
      const cost = spCost(rule, m.level);
      const levelOk = rule.level <= highest;
      const why = levelOk ? notHere(rule, here) : `needs level ${c.needs(rule.level) ?? "?"}`;
      const afford = m.sp >= cost.points && m.gems >= rule.gems;
      known.push({
        level: rule.level,
        number: numberInLevel(list, i),
        name: nameOf(i),
        cost: cost.text,
        gems: rule.gems,
        usable: levelOk && why === "",
        note:
          why ||
          (rule.when === "fight" ? "fight" : rule.when === "peace" ? "out of a fight" : "any time") +
            (rule.where === "out" ? ", outdoors" : rule.where === "in" ? ", indoors" : ""),
        levelOk,
        afford,
      });
    }
    const unknown =
      level === "where"
        ? list
            .map((rule, i) => ({ rule, i }))
            // Up to one level above what the member may cast now, so the list stays short.
            .filter(({ i, rule }) => !m.spells.includes(i) && c.needs(rule.level) !== null && rule.level <= Math.max(highest, 1) + 1)
            .map(({ rule, i }) => ({
              level: rule.level,
              number: numberInLevel(list, i),
              name: nameOf(i),
              sold: sourceOf(c.list, i, c.needs(rule.level)),
            }))
        : [];
    casters.push({
      name: m.name,
      list: c.list,
      job: m.job,
      level: m.level,
      sp: m.sp,
      spMax: m.spMax,
      gems: m.gems,
      highest,
      first: c.needs(1) ?? 1,
      known,
      unknown,
    });
  }
  return {
    on: true,
    why: casters.length ? "" : "Nobody in the party casts spells.",
    level,
    casters,
    parts: bookParts(names, party, here, level),
  };
}

/** One spell in the book by class and level. */
export interface BookSpell {
  tag: string;
  name: string;
  does: string;
  /** "3 a level, 2 gems". */
  cost: string;
  /** Out of a fight, outdoors and so on, or "". */
  when: string;
  /** Who knows it: `ok` when they can cast it here and now, else why not. */
  who: { name: string; ok: boolean; why: string }[];
  /** With "Where sold", for a caster who lacks it: where it is learnt. */
  missing: string;
}
export interface BookPart {
  title: string;
  casters: string[];
  levels: { level: number; needs: string; spells: BookSpell[] }[];
}

const cost = (rule: SpellRule): string => {
  const points = rule.per === "lv" ? `${rule.sp} a level` : spCost(rule, 1).text;
  return `${points} SP` + (rule.gems ? `, ${rule.gems} ${rule.gems === 1 ? "gem" : "gems"}` : "");
};
const whenWords = (rule: SpellRule): string =>
  [
    rule.when === "fight" ? "in a fight" : rule.when === "peace" ? "out of a fight" : "",
    rule.where === "out" ? "outdoors" : rule.where === "in" ? "indoors" : "",
  ]
    .filter(Boolean)
    .join(", ");

type Caster = { name: string; jobNumber: number; level: number; sp: number; gems: number; spells: number[] };

/**
 * Every spell of the classes in the party, by class and level: what it does, what it costs, who can cast it
 * now. Known: the levels somebody has reached. Where sold: every level, and where a missing one is learnt.
 */
export function bookParts(names: string[] | null, party: Caster[], here: Here | null, level: SpellLevel): BookPart[] {
  if (level === "off") return [];
  const out: BookPart[] = [];
  for (const list of ["sorcerer", "cleric"] as const) {
    const who = party.filter((m) => casterOf(m.jobNumber)?.list === list);
    if (!who.length) continue;
    const rules = list === "sorcerer" ? SORCERER : CLERIC;
    const offset = list === "sorcerer" ? 0 : 48;
    const reached = Math.max(
      1,
      ...who.map((m) => highestLevel(m.jobNumber, m.level)),
      ...who.flatMap((m) => m.spells.map((i) => rules[i]?.level ?? 0)),
    );
    const levels: BookPart["levels"] = [];
    for (let n = 1; n <= (level === "where" ? 9 : reached); n++) {
      const spells = rules.flatMap((rule, i): BookSpell[] => {
        if (rule.level !== n) return [];
        const knowing = who.filter((m) => m.spells.includes(i));
        const lacking = who.find((m) => !m.spells.includes(i));
        return [
          {
            tag: spellTag(offset + i),
            name: names?.[offset + i] ?? spellTag(offset + i),
            does: DOES[list][i]!,
            cost: cost(rule),
            when: whenWords(rule),
            who: knowing.map((m) => {
              const points = spCost(rule, m.level).points;
              const why =
                (rule.level > highestLevel(m.jobNumber, m.level)
                  ? `from level ${casterOf(m.jobNumber)!.needs(n) ?? "?"}`
                  : notHere(rule, here)) ||
                (m.sp < points ? `${points - m.sp} SP short` : m.gems < rule.gems ? `${rule.gems - m.gems} gems short` : "");
              return { name: m.name, ok: !why, why };
            }),
            missing: level === "where" && lacking ? sourceOf(list, i, casterOf(lacking.jobNumber)!.needs(n)) : "",
          },
        ];
      });
      const needs = who
        .filter((m) => highestLevel(m.jobNumber, m.level) < n)
        .map((m) => `${m.name} ${casterOf(m.jobNumber)!.needs(n) === null ? "never" : `from level ${casterOf(m.jobNumber)!.needs(n)}`}`)
        .join(", ");
      levels.push({ level: n, needs, spells });
    }
    out.push({
      title: list === "sorcerer" ? "Sorcerer spells" : "Cleric spells",
      casters: who.map((m) => `${m.name}: ${m.sp} SP, ${m.gems} gems`),
      levels,
    });
  }
  return out;
}

/**
 * What the party's known spells would take from a foe now: the hit points at the caster's level, and how
 * often the spell works. A spell works when the caster's level and a roll of 1 to 90 reach the foe's
 * resistance to magic and it does not resist the kind; then, the higher the foe's number among the 256
 * kinds, the more often only a quarter goes through ($1E422).
 */
export function spellOdds(names: string[] | null, party: Caster[], foe: Target & { index: number }): Odds[] {
  const out: Odds[] = [];
  for (const m of party) {
    const list = casterOf(m.jobNumber)?.list;
    if (!list) continue;
    const rules = list === "sorcerer" ? SORCERER : CLERIC;
    for (const i of m.spells) {
      const strike = STRIKES[list][i];
      const rule = rules[i];
      if (!strike || !rule || rule.level > highestLevel(m.jobNumber, m.level)) continue;
      const times = strike.each ? m.level : 1;
      const [least, most] = [strike.least * times, strike.most * times];
      const resisted = !!strike.kind && foe.resists.includes(strike.kind);
      const works = foe.magic ? Math.max(0, Math.min(90, 90 - (foe.magic - m.level) + 1)) / 90 : 1;
      const whole = works * (1 - Math.min(191, foe.index) / 191);
      const short = m.sp < spCost(rule, m.level).points ? ", short of SP" : m.gems < rule.gems ? ", short of gems" : "";
      out.push({
        name: `${m.name}: ${names?.[(list === "sorcerer" ? 0 : 48) + i] ?? spellTag(i)}`,
        what: `${least === most ? least : `${least}-${most}`}${strike.foes > 1 ? ` to each of ${strike.foes}` : ""}${short}`,
        chance: resisted ? "resisted" : `${Math.round(whole * 100)}%`,
        tone: resisted ? -1 : 0,
      });
    }
  }
  return out;
}

/** What a spell does to a foe, as far as its name says so: damage of one kind, sleep, or harm to the undead. */
export type Effect = { kind: "element"; element: "Fire" | "Electricity" | "Acid" | "Cold" } | { kind: "sleep" } | { kind: "undead" };

/**
 * The spells whose names say what they do to a foe, by place in the class's list of 48 (the names
 * are the ROM's, text block $395; the test reads them from the ROM and checks each place). The
 * five kinds a foe's table record can resist are Fire, Electricity, Acid, Cold and Sleep (foes.ts).
 * Spells whose name does not say (Energy Blast, Super Shock, Disrupt, Implosion and the rest) are
 * left out: the Genesis ROM holds no spell descriptions to read them from.
 */
export const EFFECTS: { list: "sorcerer" | "cleric"; at: number; name: string; effect: Effect }[] = [
  { list: "sorcerer", at: 3, name: "Flame Arrow", effect: { kind: "element", element: "Fire" } },
  { list: "sorcerer", at: 6, name: "Sleep", effect: { kind: "sleep" } },
  { list: "sorcerer", at: 8, name: "Electric Arrow", effect: { kind: "element", element: "Electricity" } },
  { list: "sorcerer", at: 14, name: "Acid Stream", effect: { kind: "element", element: "Acid" } },
  { list: "sorcerer", at: 17, name: "Lightning Bolt", effect: { kind: "element", element: "Electricity" } },
  { list: "sorcerer", at: 20, name: "Cold Beam", effect: { kind: "element", element: "Cold" } },
  { list: "sorcerer", at: 22, name: "Fireball", effect: { kind: "element", element: "Fire" } },
  { list: "sorcerer", at: 33, name: "Fantas. Freeze", effect: { kind: "element", element: "Cold" } },
  { list: "sorcerer", at: 40, name: "Incinerate", effect: { kind: "element", element: "Fire" } },
  { list: "sorcerer", at: 41, name: "Mega Volts", effect: { kind: "element", element: "Electricity" } },
  { list: "sorcerer", at: 45, name: "Inferno", effect: { kind: "element", element: "Fire" } },
  { list: "cleric", at: 6, name: "Turn Undead", effect: { kind: "undead" } },
  { list: "cleric", at: 14, name: "Cold Ray", effect: { kind: "element", element: "Cold" } },
  { list: "cleric", at: 20, name: "Acid Spray", effect: { kind: "element", element: "Acid" } },
  { list: "cleric", at: 37, name: "Fiery Flail", effect: { kind: "element", element: "Fire" } },
  { list: "cleric", at: 45, name: "Holy Word", effect: { kind: "undead" } },
];

/** The foe facts a spell is weighed against (foes.ts, Foe). */
export interface Target {
  resists: string[];
  magic: number;
  undead: boolean;
}

/** How a spell fares against a foe: "suits", "resisted" (the foe's kind resists it), or "" when it has nothing to do with this foe. */
export function verdict(effect: Effect, foe: Target): "suits" | "resisted" | "" {
  if (effect.kind === "undead") return foe.undead ? "suits" : "";
  const kind = effect.kind === "sleep" ? "Sleep" : effect.element;
  return foe.resists.includes(kind) ? "resisted" : "suits";
}

/**
 * The lines of a foe card about the party's spells: which known fight spells suit this foe and
 * which it shrugs off, with who casts them. Only spells the caster's level allows and that may be
 * cast in a fight are named.
 */
export function suitLines(
  names: string[] | null,
  party: { name: string; jobNumber: number; level: number; sp: number; spells: number[] }[],
  foe: Target,
): string[] {
  const suits = new Map<string, string[]>();
  const resisted = new Map<string, string[]>();
  for (const m of party) {
    const c = casterOf(m.jobNumber);
    if (!c) continue;
    const list = c.list === "sorcerer" ? SORCERER : CLERIC;
    const highest = highestLevel(m.jobNumber, m.level);
    for (const e of EFFECTS) {
      if (e.list !== c.list || !m.spells.includes(e.at)) continue;
      const rule = list[e.at];
      if (!rule || rule.level > highest || rule.when === "peace") continue;
      const v = verdict(e.effect, foe);
      if (!v) continue;
      const spell = names?.[(c.list === "sorcerer" ? 0 : 48) + e.at] ?? e.name;
      const who = m.sp < spCost(rule, m.level).points ? `${m.name}, short of points` : m.name;
      const into = v === "suits" ? suits : resisted;
      into.set(spell, [...(into.get(spell) ?? []), who]);
    }
  }
  const words = (m: Map<string, string[]>) => [...m].map(([spell, who]) => `${spell} (${who.join(", ")})`).join("; ");
  const out: string[] = [];
  if (suits.size) out.push(`Spells that suit it: ${words(suits)}.${foe.magic ? ` It turns ${foe.magic}% of spells aside.` : ""}`);
  if (resisted.size) out.push(`Spells it resists: ${words(resisted)}.`);
  return out;
}
