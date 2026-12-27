// ToeJam & Earl (Sega Genesis, US revision 00): the Earthlings of a level, who is near a player, and the
// food that lies about. Pure.
//
// The game keeps two levels' Earthlings at $FFDE72: twice 20 records of 18 bytes (+0 kind, $FF none;
// +1 the entity it is now, 0 while far away; +2 level; +3 state; +6 X; +8 Y; +$10 hits left), with the
// levels at $FFE1AC. A kind's harm and hits come from the cartridge's own table (ROM $025F82, 38 bytes
// each: +$1C harm, +$24 hits), and who lives where from another (ROM $0263CE, 20 for each level 0 to 25).

import { s8, u16 } from "../shared/bytes.ts";
import { CELL_H, CELL_W, RAM, SCREEN_W } from "./level.ts";
import { MAIL_ORDER, NAMING_COST } from "./status.ts";

export const FOLK_TABLE = 0xde72;
export const FOLK_STRIDE = 18;
const FOLK_BANK = 20;
const FOLK_LEVELS = 0xe1ac;
/** Two mailbox records of 6 bytes: +0 bites (else it sells), +1 level. */
const MAILBOXES = 0xe226;
const KIND_TABLE = 0x025f82;
const KIND_STRIDE = 38;
const LEVEL_TABLE = 0x0263ce;
const ENTITIES = 0xa25a;
/** The console's picture above its status bar. */
const VIEW_H = 184;

export const SHIP_PIECE = 0;
export const MAILBOX = 9;
export const SANTA = 20;
const CUPID = 7;
const KINDS = 25;

export interface Folk {
  name: string;
  /** Someone who does you good, rather than harm. */
  friend?: true;
  what: string;
}

/** What each kind does and how to deal with it. Speeds against a walk were measured in the running game. */
export const FOLK: readonly Folk[] = [
  { name: "Ship piece", friend: true, what: "" },
  { name: "Little devil", what: "Slower than you: walk away" },
  { name: "Hamster ball", what: "Rolls over you. Slower than you" },
  { name: "Shopper", what: "Slower than you: walk away" },
  { name: "Dentist", what: "Faster than you when he lunges: keep far off" },
  { name: "Hula dancer", what: "Near her you must dance along" },
  { name: "Bees", what: "Fly over gaps. Slower than you" },
  { name: "Cupid", what: "His arrow mixes up your directions" },
  { name: "Tornado", what: "Carries you off and drops you elsewhere" },
  { name: "Mailbox", what: "" },
  { name: "Wizard", friend: true, what: "Fills your health for 1 buck" },
  { name: "Wise man", friend: true, what: `Names a present for ${NAMING_COST} bucks` },
  { name: "Nerd herd", what: "A bit slower than you" },
  { name: "Lawn mower", what: "As fast as you: throw or stay away" },
  { name: "Shark", what: "Stays in the water" },
  { name: "Chickens", what: "Fire tomatoes from afar" },
  { name: "Boogie man", what: "Hard to see. As fast as you" },
  { name: "Opera singer", friend: true, what: "Sings for 3 bucks: harms all Earthlings in sight" },
  { name: "Mole", what: "Steals presents" },
  { name: "Ice cream truck", what: "Much faster than you" },
  { name: "Santa", friend: true, what: "Sneak up and touch him: 2 or 3 presents" },
  { name: "Mad dentist", what: "Faster than you when he lunges: keep far off" },
  { name: "Angry bees", what: "Fly over gaps. Slower than you" },
  { name: "Lemonade stand", friend: true, what: "A free drink gives a life" },
  { name: "Hot tub", friend: true, what: "Fills your health for free" },
];

const MAILBOX_SELLS = `Sells: three presents, ${MAIL_ORDER[0]} to ${MAIL_ORDER[1]} bucks each`;
const MAILBOX_BITES = "Bites when you come close";

export interface FolkKind {
  kind: number;
  count: number;
  name: string;
  what: string;
  friend: boolean;
  /** Health one touch costs. */
  harm: number;
  /** Tomatoes that drive one off; 0 when none do. */
  hits: number;
}

export interface NearFolk {
  /** Its place in the game's list. */
  slot: number;
  kind: number;
  name: string;
  friend: boolean;
  harm: number;
  /** How many touches from now cost a life; 0 without harm. */
  touches: number;
  /** Where from the player: "left", "up right" and so on. */
  side: string;
  /** Outside the console's picture. */
  outside: boolean;
  /** Outside it and nearer than a moment ago. */
  coming: boolean;
  /** Pixels away. */
  far: number;
}

export interface PlayerFolk {
  player: 1 | 2;
  level: number;
  near: NearFolk[];
}

export interface LevelFolk {
  level: number;
  kinds: FolkKind[];
}

export interface FolkView {
  players: PlayerFolk[];
  /** Who is on each level a player stands on; one when they share it. */
  levels: LevelFolk[];
  /** Who lives on the next level up, once asked for, and where the next helpers are. */
  above?: LevelFolk;
  helpers?: { name: string; level: number }[];
}

/** One Earthling as the game keeps it, where it stands now. */
export interface Found {
  slot: number;
  kind: number;
  level: number;
  /** It moves about now (the game keeps those far off standing still). */
  awake: boolean;
  x: number;
  y: number;
}

export function folkOf(ram: Uint8Array, level: number): Found[] {
  const out: Found[] = [];
  for (let bank = 0; bank < 2; bank++) {
    if (s8(ram, FOLK_LEVELS + bank) !== level) continue;
    for (let i = 0; i < FOLK_BANK; i++) {
      const slot = bank * FOLK_BANK + i;
      const a = FOLK_TABLE + slot * FOLK_STRIDE;
      const kind = ram[a];
      if (kind >= KINDS || s8(ram, a + 2) !== level) continue;
      const entity = ram[a + 1];
      const e = ENTITIES + entity * 0x80;
      const awake = entity > 1 && entity < 40;
      out.push({ slot, kind, level, awake, x: u16(ram, awake ? e : a + 6), y: u16(ram, awake ? e + 2 : a + 8) });
    }
    if (out.length) break;
  }
  return out;
}

/** Null when no mailbox is known on that level. */
export function mailboxBites(ram: Uint8Array, level: number): boolean | null {
  for (let i = 0; i < 2; i++) if (ram[MAILBOXES + i * 6 + 1] === level && level > 1) return ram[MAILBOXES + i * 6] === 1;
  return null;
}

function kindFacts(rom: Uint8Array, kind: number, count: number, bites: boolean | null): FolkKind {
  const at = KIND_TABLE + kind * KIND_STRIDE;
  const selling = kind === MAILBOX && bites !== true;
  const f = FOLK[kind];
  return {
    kind,
    count,
    name: f.name,
    what: kind === MAILBOX ? (bites === null ? "Sells or bites" : bites ? MAILBOX_BITES : MAILBOX_SELLS) : f.what,
    friend: f.friend === true || selling,
    // Cupid's touch takes nothing, whatever the table has for him (ROM $01B5EA).
    harm: selling || kind === CUPID ? 0 : s8(rom, at + 0x1c),
    // Santa, a mailbox that sells and what stands on Level 0 cannot be hit (ROM $018E3C).
    hits: selling || kind === SANTA || kind > 22 ? 0 : rom[at + 0x24],
  };
}

function grouped(rom: Uint8Array, kinds: number[], bites: boolean | null): FolkKind[] {
  const counts = new Map<number, number>();
  for (const k of kinds) if (k !== SHIP_PIECE) counts.set(k, (counts.get(k) ?? 0) + 1);
  return [...counts].map(([k, n]) => kindFacts(rom, k, n, bites)).sort((a, b) => Number(a.friend) - Number(b.friend) || b.harm - a.harm);
}

export const kindsOn = (rom: Uint8Array, ram: Uint8Array, level: number): LevelFolk => ({
  level,
  kinds: grouped(
    rom,
    folkOf(ram, level).map((f) => f.kind),
    mailboxBites(ram, level),
  ),
});

const homes = (rom: Uint8Array, level: number): number[] =>
  level < 0 || level > 25
    ? []
    : [...rom.subarray(LEVEL_TABLE + level * FOLK_BANK, LEVEL_TABLE + (level + 1) * FOLK_BANK)].filter((k) => k < KINDS);

/** Who lives on a level nobody has been to yet, by the cartridge's table (Level 1 has nobody). */
export const livesOn = (rom: Uint8Array, level: number): LevelFolk => ({
  level,
  kinds: level === 1 ? [] : grouped(rom, homes(rom, level).concat(level > 1 && level < 26 ? [MAILBOX] : []), null),
});

/** The next level above this one where each helper lives. */
export function helpersAbove(rom: Uint8Array, level: number): { name: string; level: number }[] {
  return [11, 10, 17, SANTA].flatMap((kind) => {
    for (let l = Math.max(2, level + 1); l < 26; l++) if (homes(rom, l).includes(kind)) return [{ name: FOLK[kind].name, level: l }];
    return [];
  });
}

/** Whoever moves about near a player, nearest first. `before` holds how far each was a moment ago. */
export function nearFolk(rom: Uint8Array, ram: Uint8Array, player: 0 | 1, level: number, before: Map<string, number>): NearFolk[] {
  const px = u16(ram, player ? RAM.p2X : RAM.p1X);
  const py = u16(ram, player ? RAM.p2Y : RAM.p1Y);
  const health = Math.max(0, s8(ram, 0xa252 + player));
  const bites = mailboxBites(ram, level);
  return folkOf(ram, level)
    .filter((f) => f.awake && f.kind !== SHIP_PIECE)
    .map((f) => {
      const dx = f.x - px;
      const dy = f.y - py;
      const far = Math.round(Math.hypot(dx, dy));
      const facts = kindFacts(rom, f.kind, 1, bites);
      const outside = Math.abs(dx) > SCREEN_W / 2 || dy < -VIEW_H * 0.6 || dy > VIEW_H * 0.45;
      const was = before.get(`${player}:${f.slot}`);
      const side =
        [dy < -24 ? "up" : dy > 24 ? "down" : "", dx < -24 ? "left" : dx > 24 ? "right" : ""].filter(Boolean).join(" ") || "here";
      return {
        slot: f.slot,
        kind: f.kind,
        name: facts.name,
        friend: facts.friend,
        harm: facts.harm,
        touches: facts.harm > 0 ? Math.max(1, Math.ceil(health / facts.harm)) : 0,
        side,
        outside,
        coming: outside && !facts.friend && was !== undefined && far < was - 3,
        far,
      };
    })
    .sort((a, b) => a.far - b.far);
}

/** What lies about to eat, item kinds $40 to $4F in order, with the health each gives or takes (ROM $0ABE28). */
export const FOOD_TABLE = 0x0abe28;
export const FIRST_FOOD = 0x40;
export const BUCK = 0x50;
export const TREE = 0x51;
export const PALM = 0x52;
export const CACTUS = 0x53;
export const FOODS: readonly string[] = [
  "hamburger",
  "fudge sundae",
  "fudge cake",
  "candy cane",
  "fries",
  "pancakes",
  "watermelon",
  "bacon and eggs",
  "cherry pie",
  "pizza",
  "cereal",
  "fish bones",
  "moldy cheese",
  "moldy bread",
  "slimy fungus",
  "old cabbage",
];

export interface FoodRow {
  health: number;
  names: string[];
}

/** The food by what it does, the best first. */
export function foodRows(rom: Uint8Array): FoodRow[] {
  const rows = new Map<number, string[]>();
  FOODS.forEach((name, i) => {
    const health = s8(rom, FOOD_TABLE + i);
    rows.set(health, [...(rows.get(health) ?? []), name]);
  });
  return [...rows].map(([health, names]) => ({ health, names })).sort((a, b) => b.health - a.health);
}

/** The square of the map a place is on, or -1 past its edge. */
export function cellAt(x: number, y: number, cols: number, rows: number): number {
  const c = Math.floor(x / CELL_W) - 1;
  const r = Math.floor(y / CELL_H) - 1;
  return c < 0 || r < 0 || c >= cols || r >= rows ? -1 : r * cols + c;
}
