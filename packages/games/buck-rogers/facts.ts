// Buck Rogers: Countdown to Doomsday (Sega Genesis): where the game keeps what the companion shows.
// Pure, and it only reads: work RAM in, plain values out. Addresses are offsets into work RAM
// ($FF0000); each was found and checked in the running game.
//
// The walked areas are 16 by 16 squares. The game keeps the area it is in as four planes of 256
// bytes (row x 16 + column): walls north and east, walls south and west, the square's own number,
// and two door bits a side. An area often holds several decks or caves; the game walls off all but
// the part the party is in and keeps that part's rectangles beside the map.

import { u16, u32 } from "../shared/bytes.ts";

/** Which screen the game shows (`Screen`). */
export const SCREEN = 0x9bbc;
export const Screen = { menu: 0, fight: 2, afterFight: 3, picture: 7, walking: 8, member: 9, team: 11, treasure: 12 } as const;
/** The area whose script is loaded, and the last area whose opening has run (0 before the first). */
export const AREA = 0xb9f0;
export const LAST_AREA = 0x97e8;
/** Which map the planes hold. */
export const MAP = 0x9bd4;
export const ROW = 0x9af6;
export const COLUMN = 0x9af7;
/** 0 north, 1 east, 2 south, 3 west. */
export const FACING = 0x9afa;
export const WALLS_NE = 0xb5a4;
export const WALLS_SW = 0xb6a4;
export const DOORS = 0xb8a4;
/** The kind of wall the game puts round the part in use. */
export const PART_WALL = 0x9bc5;
/** How many rectangles the part of the map in use has, and the rectangles (words: left, top, right, bottom, all one outside). */
export const PARTS = 0x9bd5;
export const PART_RECTS = 0x9bd6;
/** Set while an area is walked square by square (clear in space and in the wilderness). */
export const BY_SQUARES = 0xba5d;
/** Set while the game plays itself after the title. */
const DEMO = 0xba5a;
/** Not 0 after a fight that was not simply won ($FF: everyone got away). */
export const FIGHT_RESULT = 0x9dbd;
/** The deck of the derelict ship, its floor in the Venus base, the port last visited, and the site in the asteroid belt. */
export const DECK = 0x9840;
export const FLOOR = 0x98ae;
export const PORT = 0x9827;
export const SITE = 0x979b;
/** The team's money (a long). */
export const CREDITS = 0x9bd0;
/** In the menus for saving and restoring: the number of the slot, as the letter shown on screen. */
export const SAVE_SLOT = 0xd5ae;
/** The game's own check sums of the state it last saved or loaded: 17 bytes, one a page of the saved state. */
export const SAVE_SUMS = 0xd5e6;
export const SAVE_SUMS_LENGTH = 17;

// Where the game waits, from the return addresses at the foot of its stack (found by reading the
// main loop at $4140): the loop itself, the wait for the pad, and the script of the square just entered.
const LOOP_AT = 0xfff2;
const LOOP = 0x3d0;
const CALL_AT = 0xffee;
const WAITING = 0x41ba;
const SQUARE_SCRIPT = 0x41ec;
const PAD_AT = 0xffe2;
const PAD = 0x4a62;

/** True once a game is under way, every screen of it included, the team's own too (training, and the team shown after a restore); false at the title and behind it. */
export function underWay(ram: Uint8Array): boolean {
  return ram[DEMO] === 0 && ram[AREA] !== 0;
}

/** True while the game's main loop runs, its menus and fights included. */
export function begun(ram: Uint8Array): boolean {
  return underWay(ram) && u32(ram, LOOP_AT) === LOOP;
}

/** True while the player's own game runs: not the title, a menu, a loading screen or the demonstration. */
export function inGame(ram: Uint8Array): boolean {
  return begun(ram) && ram[SCREEN] !== Screen.menu;
}

/** True when the area's opening has run, so its number, place and map belong together. */
export function settled(ram: Uint8Array): boolean {
  return inGame(ram) && ram[AREA] === ram[LAST_AREA];
}

/** True when the game waits for the player to walk. */
export function waiting(ram: Uint8Array): boolean {
  return (
    settled(ram) && ram[SCREEN] === Screen.walking && ram[BY_SQUARES] !== 0 && u32(ram, CALL_AT) === WAITING && u32(ram, PAD_AT) === PAD
  );
}

/** True while the script of the square the party has just stepped on runs. */
export function onSquare(ram: Uint8Array): boolean {
  return settled(ram) && ram[SCREEN] === Screen.walking && ram[BY_SQUARES] !== 0 && u32(ram, CALL_AT) === SQUARE_SCRIPT;
}

export type Side = "open" | "wall" | "door";
/** A rectangle of squares, both corners included. */
export type Rect = readonly [x0: number, y0: number, x1: number, y1: number];

/** The part of the map in use: the rectangles the game itself walls round (the whole map when it names none). */
export function partRects(ram: Uint8Array): Rect[] {
  const n = ram[PARTS];
  if (n === 0 || n > 10) return [[0, 0, 15, 15]];
  const at = (i: number) => {
    const v = u16(ram, PART_RECTS + i * 2);
    return v > 0x7fff ? v - 0x10000 : v;
  };
  const clamp = (v: number) => Math.max(0, Math.min(15, v));
  return Array.from(
    { length: n },
    (_, i): Rect => [clamp(at(i * 4) + 1), clamp(at(i * 4 + 1) + 1), clamp(at(i * 4 + 2) - 1), clamp(at(i * 4 + 3) - 1)],
  );
}

export const inRects = (rects: readonly Rect[], x: number, y: number): boolean =>
  rects.some(([x0, y0, x1, y1]) => x >= x0 && x <= x1 && y >= y0 && y <= y1);

const DX = [0, 1, 0, -1];
const DY = [-1, 0, 1, 0];

/** The four sides of a square, north first: the walls the game draws there, and whether each has a way through. */
export function sidesOf(ram: Uint8Array, x: number, y: number, rects: readonly Rect[] = partRects(ram)): Side[] {
  const i = y * 16 + x;
  const ne = ram[WALLS_NE + i];
  const sw = ram[WALLS_SW + i];
  const kinds = [ne >> 4, ne & 15, sw >> 4, sw & 15];
  return kinds.map((kind, d) => {
    // The wall put round the part in use keeps whatever door bits the whole map has there; a way
    // out of the part (an airlock) keeps its own kind of wall and its door.
    const outside = !inRects(rects, x + DX[d], y + DY[d]);
    if (outside && (kind === 0 || kind === ram[PART_WALL])) return "wall";
    if (kind === 0) return "open";
    return ((ram[DOORS + i] >> (d * 2)) & 3) === 3 ? "door" : "wall";
  });
}

// The team: records of 214 bytes, and beside each its 26 bytes of state in play. The first eight
// places are the team's (six and two who may come along), the rest the creatures of a fight.
const RECORDS = 0xba68;
const RECORD = 214;
const STATES = 0xc470;
const STATE = 26;
export const TEAM_PLACES = 8;
const ALL_PLACES = 56;

export type Condition = "well" | "away" | "unconscious" | "dying" | "down" | "dead";

export interface Member {
  name: string;
  career: number;
  race: number;
  level: number;
  experience: number;
  hits: number;
  mostHits: number;
  armour: number;
  condition: Condition;
  /** The item numbers of the weapon and the armour in use (three words each, 0 for none; `itemName`). */
  weapon: number[];
  wears: number[];
}

export const CAREERS = ["Engineer", "Rocket jock", "Medic", "Warrior", "Rogue"];
export const RACES = ["", "Human", "Desert runner", "Tinker", "Robot", "Lowlander"];

/** Capitals to a name: "D.R. WARRIOR" to "D.R. Warrior". */
export const named = (text: string): string =>
  text.toLowerCase().replace(/(^|[\s.'-])([a-z])/g, (_, before: string, letter: string) => before + letter.toUpperCase());

function text(bytes: Uint8Array, at: number, most: number): string {
  let s = "";
  for (let i = 0; i < most && bytes[at + i]; i++) s += String.fromCharCode(bytes[at + i]);
  return s;
}

function condition(state: number): Condition {
  if (!(state & 0x80)) return state & 0x40 ? "away" : "well";
  if (state === 0x82) return "down";
  if (state === 0x83) return "dying";
  if (state === 0x84) return "unconscious";
  if (state === 0x85) return "away";
  return "dead";
}

/** One number for who is in the team, their levels, experience and conditions: `team` is worth asking again only when it changes. */
export function teamKey(ram: Uint8Array): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < TEAM_PLACES; i++) {
    const at = RECORDS + i * RECORD;
    h = Math.imul(h ^ ram[STATES + i * STATE], 0x01000193);
    for (let b = at; b < at + 34; b++) h = Math.imul(h ^ ram[b], 0x01000193);
  }
  return h >>> 0;
}

/** Everyone in the team, in its order. */
export function team(ram: Uint8Array): Member[] {
  const out: Member[] = [];
  for (let i = 0; i < TEAM_PLACES; i++) {
    const state = STATES + i * STATE;
    const at = RECORDS + i * RECORD;
    if (ram[state] === 0 || ram[at] < 0x20 || ram[at] > 0x7e) continue;
    out.push({
      name: named(text(ram, at, 16)),
      career: ram[at + 24],
      race: ram[at + 23],
      level: ram[at + 25],
      experience: u32(ram, at + 30),
      hits: ram[state + 14],
      mostHits: ram[at + 46],
      armour: 60 - ram[state + 4],
      condition: condition(ram[state]),
      weapon: [...ram.subarray(at + 0xaf, at + 0xb2)],
      wears: [...ram.subarray(at + 0xc3, at + 0xc6)],
    });
  }
  return out;
}

/** The names of the creatures standing against the team, most numerous first; with `fallen`, of all in the list, those of an earlier fight among them. */
export function foes(ram: Uint8Array, fallen = false): string[] {
  const count = new Map<string, number>();
  for (let i = TEAM_PLACES; i < ALL_PLACES; i++) {
    const state = STATES + i * STATE;
    // Bit 0 of the flags: on the team's side. The fallen of the last fight stay in the list.
    if (ram[state] === 0 || (!fallen && condition(ram[state]) !== "well") || ram[state + 1] & 1) continue;
    const record = RECORDS + ram[state + 2] * RECORD;
    if (record + 16 > STATES) continue;
    const name = named(text(ram, record, 16));
    if (name) count.set(name, (count.get(name) ?? 0) + 1);
  }
  return [...count].sort((a, b) => b[1] - a[1]).map(([name]) => name);
}

/** The cartridge's table of item words. */
const WORDS = 0x11dc4;

/** An item's name in the cartridge's own words, or "" for none. */
export function itemName(rom: Uint8Array | null, words: readonly number[]): string {
  if (!rom || rom.length < 0x14000) return "";
  const parts = [...words]
    .reverse()
    .filter((w) => w > 0)
    .map((w) => text(rom, WORDS + u16(rom, WORDS + w * 2), 24));
  const name = parts.join(" ").trim();
  return name && name[0].toUpperCase() + name.slice(1);
}
