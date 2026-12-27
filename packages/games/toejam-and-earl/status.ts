// ToeJam & Earl (Sega Genesis, US revision 00): player status, ship pieces and presents readers. Pure.

import { u16 } from "../shared/bytes.ts";
import { RAM } from "./level.ts";

/** Number of inventory slots per player. */
export const PRESENT_SLOTS = 16;
/** Number of regular discoverable present kinds (IDs 0..25). */
export const PRESENT_DISCOVERABLE = 26;
/** Present ID for the mystery box (always unknown; never identified). */
export const PRESENT_MYSTERY = 26;
/** Present ID for the starting sneakers (already identified at game start). */
export const PRESENT_STARTER = 27;
/** Sentinel byte marking an empty inventory slot. */
export const PRESENT_EMPTY = 0xff;
/** Total spaceship pieces to recover. */
export const SHIP_TOTAL = 10;
/** Highest rank index (0..8, displayed as Rank 1..9). */
export const MAX_RANK = 8;

/**
 * Cumulative points required to reach the next rank (from ROM $00B878).
 * Index is the current rank (0..8); null at max rank (8).
 */
export const RANK_NEXT_POINTS: readonly (number | null)[] = [40, 100, 180, 280, 400, 540, 700, 880, null];

/** The ranks' names in order, as the status bar spells them (the ROM's list at $0A9FAA). */
export const RANK_NAMES: readonly string[] = ["Wiener", "Dufus", "Poindexter", "Peanut", "Dude", "Bro", "Homey", "Rapmaster", "Funklord"];

/** Work-RAM addresses (offsets from $FF0000) for status, ship pieces and presents (US rev 00). */
export const STATUS_RAM = {
  p1Lives: RAM.p1Active, // $FFA248 i8 (>=0 active, <0 inactive)
  p2Lives: RAM.p2Active, // $FFA249 i8
  p1Bucks: 0xa24a, // u8
  p2Bucks: 0xa24b, // u8
  p1Points: 0xa24c, // u16
  p2Points: 0xa24e, // u16
  p1Rank: 0xa250, // u8 (0..8 when active)
  p2Rank: 0xa251, // u8
  p1Health: 0xa252, // i8
  p2Health: 0xa253, // i8
  p1Level: RAM.p1Level, // $FFA2A6 i8
  p2Level: RAM.p2Level, // $FFA326 i8
  presentTable: 0xda8a, // 28 x 2 bytes: +0 wrapper style, +1 identified flag
  p1Presents: 0xdac2, // 16 u8 slots
  p2Presents: 0xdad2, // 16 u8 slots
  activePresent: 0xde50, // 2 i8 (worn/active present ID per player, -1 if none)
  activeTimer: 0xde52, // 2 u16 (what is left of it: one off every fourth frame)
  swapped: 0x8030, // u8 (the game's other button setting: A and C change places, ROM $00043C)
  listOpen: 0x9364, // 2 u8 (the player's list of presents is open; 3: open at the wise man's)
  shipPieces: 0xe212, // 10 u8 (0 = found, 1..25 = level holding missing piece)
} as const;

/** Good to open, bad to open, or either way. */
export type Luck = "good" | "bad" | "mixed";

export interface PresentFacts {
  /** The name as the game's own list of presents has it. */
  name: string;
  luck: Luck;
  /** What it does, in plain words; {A} is the game's action button. */
  what: string;
  /** Seconds it lasts, where it lasts. */
  seconds?: number;
}

/**
 * What each kind (IDs 0..27) does. The figures are the cartridge's (ROM $016F40..$0174A0) and were
 * watched in the running game, opening each kind once; the time a present lasts goes down by one
 * every fourth frame.
 */
export const PRESENTS: readonly PresentFacts[] = [
  { name: "Icarus wings", luck: "good", what: "Hold {A} to fly over water and gaps", seconds: 33 },
  { name: "Spring shoes", luck: "good", what: "{A} for a big bounce, over gaps too. Not on Level 0", seconds: 67 },
  { name: "Innertube", luck: "good", what: "Cross water without losing health", seconds: 67 },
  { name: "Tomatoes", luck: "good", what: "Hold {A} and a direction to throw at Earthlings", seconds: 67 },
  { name: "Sling shot", luck: "good", what: "Hold {A} and a direction: tomatoes fly faster", seconds: 67 },
  { name: "Rocket skates", luck: "good", what: "Very fast, over water too. Hard to steer", seconds: 17 },
  { name: "Rose bushes", luck: "good", what: "Bushes grow behind you", seconds: 67 },
  { name: "Super hitops", luck: "good", what: "Hold {A} to run, up to 3 times as fast", seconds: 50 },
  { name: "Doorway", luck: "good", what: "A door to another place on this level" },
  { name: "Food", luck: "mixed", what: "+8 health 7 times in 10, else -8" },
  { name: "Rootbeer", luck: "good", what: "+4 health, then 12 to 18 burps. Santa hears them" },
  { name: "Promotion", luck: "good", what: "The next rank at once" },
  { name: "Togetherness", luck: "good", what: "Takes you to your partner" },
  { name: "Rain cloud", luck: "bad", what: "Follows you. Each strike -2 health", seconds: 30 },
  { name: "Fudge sundae", luck: "good", what: "+12 health" },
  { name: "Decoy", luck: "good", what: "Earthlings go for it, not you. Gone after 3 hits" },
  { name: "Total bummer", luck: "bad", what: "Costs a life" },
  { name: "Extra life", luck: "good", what: "One more life, 8 at most" },
  { name: "Randomizer", luck: "mixed", what: "Mixes up all wrappings: what you knew is unknown again" },
  { name: "Telephone", luck: "good", what: "Answer it to see more of this level's map" },
  { name: "Extra buck", luck: "good", what: "+1 buck" },
  { name: "Jackpot", luck: "good", what: "+5 bucks" },
  { name: "Tomato rain", luck: "bad", what: "Tomatoes fall on you, -4 health a hit" },
  { name: "Earthling", luck: "bad", what: "An Earthling jumps out" },
  { name: "School book", luck: "bad", what: "Puts you to sleep. Press buttons to wake" },
  { name: "Boombox", luck: "good", what: "Earthlings on the screen stand still", seconds: 20 },
  { name: "Mystery present", luck: "mixed", what: "May be any kind. Opening it tells you nothing about the others" },
  { name: "Bonus hitops", luck: "good", what: "Hold {A} to run, up to 3 times as fast", seconds: 50 },
];

/** How often each kind 0..26 turns up, of 84 presents (the cartridge's own table, ROM $0ABE38). */
export const PRESENT_ODDS: readonly number[] = [4, 5, 3, 4, 3, 4, 4, 3, 4, 4, 4, 1, 5, 4, 4, 4, 3, 1, 2, 2, 2, 1, 2, 2, 2, 2, 5];

/** What naming a present costs at the wise man, and how much a present costs from a mailbox that sells (ROM $009DF0; three offers). */
export const NAMING_COST = 2;
export const MAIL_ORDER = [3, 5] as const;
/** Points: for each new piece of the map walked onto, and for each present opened (ROM $000B9C, $0172D8). Nothing else gives any. */
export const POINTS_GROUND = 1;
export const POINTS_PRESENT = 2;

/** What an unknown present can still be: the kinds not known yet, counted by luck, with the chance of a good one in a hundred. */
export interface Unknowns {
  good: number;
  bad: number;
  mixed: number;
  /** Good ones in a hundred, by how often each kind turns up; food and the like count to neither side. */
  goodOdds: number;
  badOdds: number;
  /** The kinds still unknown, by name. */
  names: { good: string[]; bad: string[]; mixed: string[] };
}

export function unknownKinds(ram: Uint8Array, together: boolean): Unknowns {
  const names: Unknowns["names"] = { good: [], bad: [], mixed: [] };
  const odds = { good: 0, bad: 0, mixed: 0 };
  for (let id = 0; id < PRESENT_DISCOVERABLE; id++) {
    if (isPresentKnown(ram, id)) continue;
    const luck = PRESENTS[id].luck;
    names[luck].push(presentName(id, together));
    odds[luck] += PRESENT_ODDS[id];
  }
  const all = odds.good + odds.bad + odds.mixed || 1;
  return {
    good: names.good.length,
    bad: names.bad.length,
    mixed: names.mixed.length,
    goodOdds: Math.round((odds.good * 100) / all),
    badOdds: Math.round((odds.bad * 100) / all),
    names,
  };
}

/** What a present does for this player: alone, the one that joins two players lifts you instead. `action`: what the player has the action button under. */
export function presentWhat(id: number, together: boolean, action = "A"): string {
  return id === 12 && !together ? "Up one level, if you have been higher" : (PRESENTS[id]?.what ?? "").replace("{A}", action);
}

/** What the next rank gives (rank index 0..7): health, and a life at every third rank from the third on (ROM $016540). */
export const rankGivesLife = (nextRank: number): boolean => (nextRank - 2) % 3 === 0;

export interface PresentEntry {
  /** Present kind ID (0..27) when identified, or null while unknown so the panel never leaks it. */
  id: number | null;
  /** Wrapper style number (1..26) for an unopened regular kind, or null for known/mystery. */
  wrap: number | null;
  /** Plain name when identified, or "?????" when still unknown. */
  name: string;
  /** True when this present kind has been identified. */
  known: boolean;
  /** True for the mystery box (always unknown). */
  mystery: boolean;
  /** Number of copies held by this player. */
  count: number;
  /** Which wrapping it is in (0..27), for its picture. */
  look?: number;
  /** What is inside an unknown one: only once the player asked to be told. */
  inside?: number;
}

export interface PlayerPresents {
  player: 1 | 2;
  slotsUsed: number;
  slotsMax: number;
  items: PresentEntry[];
}

export interface PresentsView {
  /** Number of regular present kinds (0..25) identified so far this run. */
  knownKinds: number;
  /** Total regular discoverable present kinds (26). */
  totalKinds: number;
  /** Active players' present inventories. */
  players: PlayerPresents[];
  /** What the unknown ones can still be. */
  unknown?: Unknowns;
}

export interface PlayerStatus {
  player: 1 | 2;
  level: number;
  lives: number;
  health: number;
  maxHealth: number;
  /** Human-readable rank number (1..9). */
  rank: number;
  rankName: string;
  points: number;
  nextRankPoints: number | null;
  bucks: number;
  /** Plain name of the currently active/worn present, or null if none. */
  activePresent: string | null;
  /** Seconds left of it. */
  activeSeconds?: number;
  /** True when a missing spaceship piece sits on this player's current level. */
  pieceOnLevel: boolean;
}

export interface StatusView {
  shipFound: number;
  shipTotal: number;
  /** The level holding each missing piece, lowest first (a level may hold more than one). */
  pieceLevels: number[];
  players: PlayerStatus[];
}

function i8(ram: Uint8Array, addr: number): number {
  return (ram[addr] << 24) >> 24;
}

/** Name of a present ID (0..27) as the game's list has it; ID 12 has another name when a player is alone. */
export function presentName(id: number, otherPlayerActive: boolean): string {
  if (id === 12 && !otherPlayerActive) return "Un-fall";
  return PRESENTS[id]?.name ?? `Present #${id}`;
}

/** Maximum health bar length for player `0` (P1) or `1` (P2) at rank index `0..8` (ROM $00AECC..$00AEFE). */
export function maxHealthFor(playerIndex: 0 | 1, rankIndex: number): number {
  const base = playerIndex === 0 ? 23 : 31;
  const clamped = Math.max(0, Math.min(MAX_RANK, rankIndex));
  return base + clamped * 4;
}

/** True when present kind `id` (`0..27`) is marked identified in work RAM; never for the mystery box. */
export function isPresentKnown(ram: Uint8Array, id: number): boolean {
  if (id < 0 || id > PRESENT_STARTER) return false;
  if (id === PRESENT_MYSTERY) return false;
  return ram[STATUS_RAM.presentTable + id * 2 + 1] !== 0;
}

/** Count of regular discoverable present kinds (`0..25`) identified so far this run. */
export function knownKindCount(ram: Uint8Array): number {
  let count = 0;
  for (let id = 0; id < PRESENT_DISCOVERABLE; id++) {
    if (ram[STATUS_RAM.presentTable + id * 2 + 1] !== 0) count++;
  }
  return count;
}

function readPlayerPresents(ram: Uint8Array, playerIndex: 0 | 1, otherPlayerActive: boolean, inside: boolean): PlayerPresents {
  const base = playerIndex === 0 ? STATUS_RAM.p1Presents : STATUS_RAM.p2Presents;
  const items: PresentEntry[] = [];
  const byKey = new Map<string, PresentEntry>();
  let slotsUsed = 0;

  for (let s = 0; s < PRESENT_SLOTS; s++) {
    const id = ram[base + s];
    if (id === PRESENT_EMPTY || id > PRESENT_STARTER) continue;
    slotsUsed++;

    const mystery = id === PRESENT_MYSTERY;
    const known = !mystery && isPresentKnown(ram, id);
    const wrapRaw = ram[STATUS_RAM.presentTable + id * 2];
    const key = known ? `k:${id}` : mystery ? "m" : `u:${wrapRaw}`;
    const existing = byKey.get(key);
    if (existing) {
      existing.count++;
      continue;
    }

    const entry: PresentEntry = known
      ? { id, wrap: null, name: presentName(id, otherPlayerActive), known: true, mystery: false, count: 1 }
      : mystery
        ? { id: null, wrap: null, name: "?????", known: false, mystery: true, count: 1 }
        : { id: null, wrap: wrapRaw + 1, name: "?????", known: false, mystery: false, count: 1 };
    entry.look = wrapRaw < 28 ? wrapRaw : undefined;
    if (inside && !known && !mystery) entry.inside = id;
    byKey.set(key, entry);
    items.push(entry);
  }

  return { player: playerIndex === 0 ? 1 : 2, slotsUsed, slotsMax: PRESENT_SLOTS, items };
}

/** Reads both active players' held presents and overall identification progress from work RAM. `inside`: the player asked what is in the unknown ones. */
export function readPresents(ram: Uint8Array, p1Active: boolean, p2Active: boolean, inside = false): PresentsView {
  const players: PlayerPresents[] = [];
  if (p1Active) players.push(readPlayerPresents(ram, 0, p2Active, inside));
  if (p2Active) players.push(readPlayerPresents(ram, 1, p1Active, inside));
  return {
    knownKinds: knownKindCount(ram),
    totalKinds: PRESENT_DISCOVERABLE,
    players,
    unknown: unknownKinds(ram, p1Active && p2Active),
  };
}

function readPlayerStatus(ram: Uint8Array, playerIndex: 0 | 1, otherPlayerActive: boolean, missingLevels: Set<number>): PlayerStatus {
  const lives = i8(ram, playerIndex === 0 ? STATUS_RAM.p1Lives : STATUS_RAM.p2Lives);
  const bucks = ram[playerIndex === 0 ? STATUS_RAM.p1Bucks : STATUS_RAM.p2Bucks];
  const points = u16(ram, playerIndex === 0 ? STATUS_RAM.p1Points : STATUS_RAM.p2Points);
  const rankIdx = Math.max(0, Math.min(MAX_RANK, ram[playerIndex === 0 ? STATUS_RAM.p1Rank : STATUS_RAM.p2Rank]));
  const maxHealth = maxHealthFor(playerIndex, rankIdx);
  // A new life starts at 100, and the game brings it down to the bar's length a little later.
  const health = Math.max(0, Math.min(maxHealth, i8(ram, playerIndex === 0 ? STATUS_RAM.p1Health : STATUS_RAM.p2Health)));
  const level = i8(ram, playerIndex === 0 ? STATUS_RAM.p1Level : STATUS_RAM.p2Level);
  const activeId = i8(ram, STATUS_RAM.activePresent + playerIndex);
  const activePresent = activeId >= 0 && activeId <= PRESENT_STARTER ? presentName(activeId, otherPlayerActive) : null;
  const seconds = activePresent ? { activeSeconds: Math.ceil(u16(ram, STATUS_RAM.activeTimer + playerIndex * 2) / 15) } : {};
  return {
    player: playerIndex === 0 ? 1 : 2,
    level,
    lives,
    health,
    maxHealth,
    rank: rankIdx + 1,
    rankName: RANK_NAMES[rankIdx] ?? "",
    points,
    nextRankPoints: RANK_NEXT_POINTS[rankIdx] ?? null,
    bucks,
    activePresent,
    ...seconds,
    pieceOnLevel: level > 0 && missingLevels.has(level),
  };
}

/** Reads active players' lives, health, rank, points, bucks, level and spaceship piece progress. */
export function readStatus(ram: Uint8Array, p1Active: boolean, p2Active: boolean): StatusView {
  let shipFound = 0;
  const missingLevels = new Set<number>();
  const pieceLevels: number[] = [];
  for (let i = 0; i < SHIP_TOTAL; i++) {
    const lvl = ram[STATUS_RAM.shipPieces + i];
    if (lvl === 0) shipFound++;
    else {
      missingLevels.add(lvl);
      pieceLevels.push(lvl);
    }
  }
  pieceLevels.sort((a, b) => a - b);
  const players: PlayerStatus[] = [];
  if (p1Active) players.push(readPlayerStatus(ram, 0, p2Active, missingLevels));
  if (p2Active) players.push(readPlayerStatus(ram, 1, p1Active, missingLevels));
  return { shipFound, shipTotal: SHIP_TOTAL, pieceLevels, players };
}
