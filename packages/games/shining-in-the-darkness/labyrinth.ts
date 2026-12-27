// Where things lead and what they hold: the stairs, holes, doors and chests of the floor on show, the
// way from the party to its goal over all the floors, what lies unopened behind the party, and what the
// smith makes of MITHRIL ORE. Pure: work RAM and the cartridge in, views out; nothing is ever written.
//
// From the cartridge (US/Europe, SHA-1 4E10C901...09EC), read in its code: the floors by its own loader
// at $4AEA, given the saved records, so that opened chests and doors are as they stand; the stairs'
// pairs at $6144; the chests' contents at $84C6, floor by floor in reading order, and which are opened
// at $FF1620; the smith's list at $2004C, four pieces for each member.

import { u16 } from "../shared/bytes.ts";
import { scratchCpu } from "../shared/scratchcpu.ts";
import { DARK_BLOCK, bagOf, cartridgeTables, change, itemOf, nameOf, party, putOn } from "./compare.ts";
import {
  BARRED,
  FACING_ADDR,
  FLOOR_ADDR,
  FLOOR_NAMES,
  FLOOR_NUMBERS,
  GRID_SIZE,
  MAP_RAM,
  POS_X_ADDR,
  POS_Y_ADDR,
  SECRET_WALLS,
  inDungeon,
  isVisited,
} from "./panels.ts";
import type { MapChoices } from "./options.ts";
import { wayBack, wayWords } from "../shared/crawlmap.ts";
import type { CrawlSquare } from "../shared/crawlmap.ts";
import { ITEM, TRIALS, carries, flag, reached } from "./goals.ts";
import type { Spot } from "./goals.ts";

const LOADER = 0x4aea;
const RECORDS = [0x1600, 0x2000] as const;
const STAIRS = 0x6144;
const STAIR_COUNT = 19;
const CONTENTS = 0x84c6;
const OPENED = 0x1620;
const SMITH = 0x2004c;
const FLOORS = 13;
/** Floors that share another's map and are never walked. */
const UNUSED = [7, 12];

const GOLD = [50, 100, 200, 300, 500, 1000, 2000];
const CHEST = 0x86;

/** "Level 3" in the Labyrinth, the cave's name elsewhere. */
export const placeName = (floor: number): string => {
  const level = FLOOR_NUMBERS[floor] ?? floor + 1;
  if (floor < 5) return `Level ${level}`;
  return `${FLOOR_NAMES[floor] ?? "Cave"}${level > 1 ? `, Level ${level}` : ""}`;
};

/** As short as the list beside the map needs it: "Level 3", "Wisdom", "Strength 2". */
const shortName = (floor: number): string => {
  if (floor < 5) return placeName(floor);
  const name = (FLOOR_NAMES[floor] ?? "Cave").replace("Cave of ", "").replace(" / Courage", "");
  const level = FLOOR_NUMBERS[floor] ?? 1;
  return level > 1 ? `${name} ${level}` : name;
};

const drawn = new WeakMap<Uint8Array, { key: string; maps: Uint8Array[] }>();
/** Every floor's squares as they stand by the saved records; the one the party is on, as it is now. */
export function floorsOf(ram: Uint8Array, rom: Uint8Array): Uint8Array[] {
  // A fight marks the first byte for as long as it stands: that opens nothing.
  const key = [ram[0x1600]! & ~4, ...ram.subarray(0x1601, 0x1650), carries(ram, ITEM.orb)].join();
  let kept = drawn.get(rom);
  if (kept?.key !== key) {
    const maps = Array.from({ length: FLOORS }, (_, floor) => {
      const { cpu, bytes, ok } = scratchCpu(rom);
      bytes.set(ram.subarray(...RECORDS), RECORDS[0]);
      bytes[FLOOR_ADDR] = floor;
      bytes.set([0x00, 0xff, 0xff, 0xe0], 0xf000);
      cpu.r[0] = floor;
      cpu.r[15] = 0xfffff000 | 0;
      cpu.pc = LOADER;
      let steps = 0;
      while ((cpu.pc & 0xffffff) !== 0xffffe0 && ok() && steps++ < 60000) cpu.step();
      return bytes.slice(MAP_RAM, MAP_RAM + 1024);
    });
    kept = { key, maps };
    drawn.set(rom, kept);
  }
  if (!inDungeon(ram)) return kept.maps;
  return kept.maps.map((m, floor) => (floor === ram[FLOOR_ADDR] ? ram.subarray(MAP_RAM, MAP_RAM + 1024) : m));
}

/** The other end of each pair of stairs. */
function stairsOf(rom: Uint8Array): Map<string, Spot> {
  const out = new Map<string, Spot>();
  for (let i = 0; i < STAIR_COUNT; i++) {
    const [ax, ay, af, bx, by, bf] = rom.subarray(STAIRS + i * 6, STAIRS + i * 6 + 6) as unknown as number[];
    out.set([af, ax, ay].join(), [bf!, bx!, by!]);
    out.set([bf, bx, by].join(), [af!, ax!, ay!]);
  }
  return out;
}
/** A hole drops to the level before in the Labyrinth and to the next in a cave; the rope climbs the other way. */
const under = (floor: number) => (floor < 5 ? floor - 1 : floor + 1);
const above = (floor: number) => (floor < 5 ? floor + 1 : floor - 1);
const isHole = (t: number) => t === 7 || t === 8;
const ROPE = 0x14;

/** What lies in each chest of a floor still shut, by its square. */
function chestsOf(ram: Uint8Array, rom: Uint8Array, map: Uint8Array, floor: number): { at: number; id: number }[] {
  let p = CONTENTS;
  for (let f = 0; f < floor; f++) {
    while (rom[p] !== 0xff) p++;
    p++;
  }
  const out: { at: number; id: number }[] = [];
  let n = 0;
  for (let at = 0; at < 1024; at++) {
    if (map[at] !== CHEST && map[at] !== 0x8d) continue;
    const id = rom[p + n]!;
    if (id === 0xff) break;
    if (map[at] === CHEST && !((u16(ram, OPENED + floor * 2) >> n) & 1)) out.push({ at, id });
    n++;
  }
  return out;
}
const title = (words: string) => words.toLowerCase().replace(/(^|[ -])[a-z]/g, (c) => c.toUpperCase());
const contents = (rom: Uint8Array, id: number) =>
  id < 0x80 ? title(itemOf(rom, id)!.name) : GOLD[id - 0x80] ? `${GOLD[id - 0x80]} gold` : "A foe hides";

export type MarkKind = "way" | "hole" | "door" | "wall" | "chest" | "place" | "foe";
export interface MapMark {
  x: number;
  y: number;
  kind: MarkKind;
  /** The letter it has on the map and in the list; things that say the same share one. */
  letter: string;
  words: string;
}
const DOORS: Record<number, string> = { 0x81: "Dwarf's Key", 0x82: "Rune Key", 0x83: "Cell Key" };
const PLACES: Record<number, string> = { 0x8f: "Fountain", 0x90: "Gold Fountain", 0x96: "Altar", 0x98: "Fairy Fountain" };
/** Those who stand in the way until they are beaten: the flag set then. */
const GUARDS: { at: Spot; name: string; beaten: readonly [number, number] }[] = [
  { at: [0, 11, 18], name: "Kaiser Krab", beaten: [0x163f, 1] },
  { at: [11, 28, 15], name: "Tortolyde", beaten: [0x163f, 2] },
  { at: [8, 23, 9], name: "Doppler", beaten: [0x1608, 2] },
  { at: [3, 7, 14], name: "Dark Knight", beaten: [0x163d, 2] },
  { at: [4, 15, 11], name: "Dark Sol", beaten: [0x1607, 7] },
];
const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";

/**
 * What the player asked to have named on the party's floor, found or not, each by its own choice: the
 * places and where they lead, the secret walls, what the shut chests hold. Nothing else is in the list.
 */
export function marksOf(
  ram: Uint8Array,
  rom: Uint8Array | null | undefined,
  show: Pick<MapChoices, "names" | "walls" | "chests">,
): MapMark[] {
  if (!rom || !cartridgeTables(rom) || !inDungeon(ram)) return [];
  const floor = ram[FLOOR_ADDR]!;
  const map = floorsOf(ram, rom)[floor]!;
  const stairs = stairsOf(rom);
  const found: Omit<MapMark, "letter">[] = [];
  const add = (at: number, kind: MarkKind, words: string) => found.push({ x: at % GRID_SIZE, y: at >> 5, kind, words });
  const guards = new Set<number>();
  for (const g of GUARDS)
    if (g.at[0] === floor && !flag(ram, ...g.beaten)) {
      const at = g.at[2] * GRID_SIZE + g.at[1];
      // The Tortolyde stands on the square beside its own.
      guards.add(at).add(at + GRID_SIZE);
      add(at, "foe", g.name);
    }
  for (let at = 0; at < 1024; at++) {
    const t = map[at]!;
    const [x, y] = [at % GRID_SIZE, at >> 5];
    if (t === 0x84 || t === 0x85) {
      const to = stairs.get([floor, x, y].join());
      if (to) add(at, "way", `To ${shortName(to[0])}`);
    } else if (isHole(t)) add(at, "hole", `Hole, ${shortName(under(floor)).replace("Level", "Lv")}`);
    else if (t === ROPE) add(at, "way", `Rope, ${shortName(above(floor)).replace("Level", "Lv")}`);
    else if (floor === 0 && x === 16 && y === 31) add(at, "way", "Way out");
    else if (DOORS[t]) add(at, "door", DOORS[t]!);
    else if (SECRET_WALLS.includes(t)) add(at, "wall", t === 0xdb ? "Orb's wall" : "False wall");
    else if (BARRED.includes(t) && !guards.has(at)) add(at, "foe", "Foe on guard");
    else if (PLACES[t]) {
      const altar = t === 0x96 && floor === 0;
      add(at, "place", altar ? "Altar, Lv 2" : PLACES[t]!);
    }
  }
  for (const { at, id } of chestsOf(ram, rom, map, floor)) add(at, "chest", contents(rom, id));
  const order: MarkKind[] = ["way", "hole", "door", "wall", "place", "foe", "chest"];
  found.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
  return lettered(found.filter((m) => (m.kind === "chest" ? show.chests === "what" : m.kind === "wall" ? show.walls : show.names)));
}
function lettered(found: Omit<MapMark, "letter">[]): MapMark[] {
  const letters = new Map<string, string>();
  return found.map((m) => {
    if (!letters.has(m.words)) letters.set(m.words, LETTERS[letters.size] ?? "");
    return { ...m, letter: letters.get(m.words)! };
  });
}

export interface WayView {
  /** The squares to walk on this floor, from the party on. */
  path: { x: number; y: number }[];
  /** Where they end. */
  words: string;
}

/** The altar of Level 1 carries the party to Level 2 once the four trials are passed, and back. */
function altars(ram: Uint8Array): Map<string, Spot> {
  const out = new Map<string, Spot>([["1,13,11", [0, 12, 12]]]);
  if ((ram[TRIALS]! & 15) === 15) out.set("0,12,12", [1, 13, 11]);
  return out;
}

/** The way to the goal, or in words why none is drawn; a secret wall is never drawn through unless those are shown or it was found. */
export function goalWay(ram: Uint8Array, rom: Uint8Array | null | undefined, goals: readonly Spot[], walls: boolean): WayView {
  const way = wayTo(ram, rom, goals, walls);
  if (way) return way;
  const hidden = !walls && wayTo(ram, rom, goals);
  return { path: [], words: hidden ? "No open way to the goal: Secret walls may show one" : "No way to the goal from here yet" };
}

/**
 * The shortest way from the party to one of these squares (or beside it, where it cannot be stood on).
 * Without `walls`, a secret wall not yet walked through is a wall.
 */
export function wayTo(ram: Uint8Array, rom: Uint8Array | null | undefined, goals: readonly Spot[], walls = true): WayView | null {
  if (!rom || !cartridgeTables(rom) || !inDungeon(ram) || !goals.length) return null;
  const maps = floorsOf(ram, rom);
  const stairs = stairsOf(rom);
  const carried = altars(ram);
  const keys: Record<number, boolean> = { 0x81: carries(ram, ITEM.dwarf), 0x82: carries(ram, ITEM.rune), 0x83: carries(ram, ITEM.cell) };
  const orb = carries(ram, ITEM.orb);
  const rope = carries(ram, ITEM.rope);
  const wanted = new Set(goals.map(([f, x, y]) => f * 1024 + y * GRID_SIZE + x));
  const start = ram[FLOOR_ADDR]! * 1024 + ram[POS_Y_ADDR]! * GRID_SIZE + ram[POS_X_ADDR]!;
  // A door that swings one way is taken only when there is no other way.
  for (const swings of [false, true]) {
    const open = (square: number): boolean => {
      const t = maps[square >> 10]![square & 1023]!;
      if (!walls && SECRET_WALLS.includes(t) && !isVisited(ram, square >> 10, square % GRID_SIZE, (square >> 5) & 31)) return false;
      return passes(t);
    };
    const passes = (t: number): boolean =>
      t === 0xd3 ||
      BARRED.includes(t) ||
      (t === 0xdb && orb) ||
      t === 0x84 ||
      t === 0x85 ||
      (t === 0x8b && swings) ||
      (keys[t] ?? (t < 0x80 && !(t & 0x40)));
    const from = new Map<number, number>([[start | HELD_UP, -1]]);
    const queue = [start | HELD_UP];
    for (const at of queue) {
      const square = at & (HELD_UP - 1);
      const floor = square >> 10;
      const map = maps[floor]!;
      const x = square % GRID_SIZE;
      const y = (square >> 5) & 31;
      const beside = [square - GRID_SIZE, square + 1, square + GRID_SIZE, square - 1].filter((_, i) => [y > 0, x < 31, y < 31, x > 0][i]);
      if (wanted.has(square) || beside.some((n) => wanted.has(n) && !open(n))) {
        const back: number[] = [];
        for (let p = at; p >= 0; p = from.get(p)!) back.unshift(p & (HELD_UP - 1));
        return wayView(back, maps);
      }
      const next: number[] = [];
      const t = map[square & 1023]!;
      const jump = ([f, jx, jy]: Spot) => f * 1024 + jy * GRID_SIZE + jx;
      const to = ((t === 0x84 || t === 0x85) && stairs.get([floor, x, y].join())) || carried.get([floor, x, y].join());
      if (isHole(t) && !(at & HELD_UP)) next.push(jump([under(floor), x, y]) | HELD_UP);
      else {
        if (to) next.push(jump(to));
        if (t === ROPE && rope) next.push(jump([above(floor), x, y]) | HELD_UP);
        for (const n of beside) if (open(n)) next.push(n);
      }
      for (const n of next)
        if (!from.has(n)) {
          from.set(n, at);
          queue.push(n);
        }
    }
  }
  return null;
}
/** Marks a square come to by the rope or a fall: its own hole does not take the party. */
const HELD_UP = 1 << 14;

function wayView(back: number[], maps: Uint8Array[]): WayView {
  const floor = back[0]! >> 10;
  const leaves = back.findIndex((at) => at >> 10 !== floor);
  const here = leaves < 0 ? back : back.slice(0, leaves);
  const path = here.map((at) => ({ x: at % GRID_SIZE, y: (at >> 5) & 31 }));
  if (leaves < 0) return { path, words: "Green: goal" };
  const t = maps[floor]![here.at(-1)! & 1023]!;
  const how = t === 0x84 || t === 0x85 ? "stairs to" : isHole(t) ? "drop to" : t === ROPE ? "rope to" : "altar to";
  return { path, words: `Green: ${how} ${shortName(back[leaves]! >> 10)}` };
}

/**
 * The way back to the stairs the party has used, or out of the labyrinth, over squares it has walked and
 * no others: every square and every end of it is one of those. Never over a hole, and by a door that
 * swings one way only when there is no other way.
 */
export function backWay(ram: Uint8Array): WayView | null {
  if (!inDungeon(ram)) return null;
  const floor = ram[FLOOR_ADDR]!;
  const party = { x: ram[POS_X_ADDR]!, y: ram[POS_Y_ADDR]!, facing: ram[FACING_ADDR]! & 3 };
  // The way out of Level 1 is at the map's edge, beside the square every adventure begins on.
  const ends: [number, number][] = floor === 0 ? [[16, 31]] : [];
  const walked: (CrawlSquare & { swings: boolean })[] = [];
  for (let y = 1; y <= 30; y++)
    for (let x = 1; x <= 30; x++) {
      const here = x === party.x && y === party.y;
      if (!here && !isVisited(ram, floor, x, y)) continue;
      const t = ram[MAP_RAM + y * GRID_SIZE + x]!;
      if (t === 0x84 || t === 0x85) ends.push([x, y]);
      const shut = isHole(t) || DOORS[t] || ((t & 0x40) !== 0 && !SECRET_WALLS.includes(t));
      if (here || !shut) walked.push({ x, y, how: "walked", swings: !here && t === 0x8b });
    }
  for (const swings of [false, true]) {
    const squares = walked.filter((s) => swings || !s.swings);
    const way = wayBack({ w: GRID_SIZE, h: GRID_SIZE, squares, party, stairs: ends, pins: [], letters: [] });
    if (!way) continue;
    const y = way.path.at(-1)![1];
    const words = wayWords(way, y === 31 ? "the way out" : "the stairs");
    return {
      path: way.path.map(([px, py]) => ({ x: px, y: py })),
      words: swings ? `${words.replace(/\.$/, "")}, by a door that may swing one way only` : words,
    };
  }
  return { path: [], words: "No way back over the squares you have walked" };
}

/** Rare pieces and MITHRIL ORE still in their chests on the floors walked, floor by floor. */
export function leftBehind(ram: Uint8Array, rom: Uint8Array | null | undefined): { place: string; things: string[] }[] {
  const t = cartridgeTables(rom);
  if (!t || !rom) return [];
  const maps = floorsOf(ram, rom);
  return maps.flatMap((map, floor) => {
    if (UNUSED.includes(floor) || !reached(ram, floor)) return [];
    const things = chestsOf(ram, rom, map, floor)
      .filter(({ id }) => id < 0x80 && (id === ITEM.ore || (t.items[id]!.kind < 4 && !t.listed.has(id)) || RARE.includes(id)))
      .map(({ at, id }) => `${contents(rom, id)} (${at % GRID_SIZE},${at >> 5})`);
    return things.length ? [{ place: placeName(floor), things }] : [];
  });
}
/** Things worth a detour that are not worn: the seeds that raise IQ are in the shops' lists or not at all. */
const RARE: readonly number[] = [ITEM.rope];

export interface OrderRow {
  name: string;
  price: number;
  /** "Wpn" for a blow's factor, "Amr" for armour's. */
  what: "Wpn" | "Amr";
  now: number;
  after: number;
  worn: boolean;
}
export interface OrdersView {
  ores: number;
  dark: boolean;
  gold: number;
  /** The smith opens once the Trial of Wisdom is passed. */
  open: boolean;
  members: { name: string; rows: OrderRow[] }[];
  /** Ores still in their chests on every floor, and where; null until the player asks. */
  left: { place: string; at: string }[] | null;
}

/** What MITHRIL ORE becomes in the smith's hands, before and after for each member. */
export function ordersView(ram: Uint8Array, rom: Uint8Array | null | undefined, gold: number): OrdersView | null {
  if (!rom || !cartridgeTables(rom) || ram.length < 0x10000 || !u16(ram, 0x16b4)) return null;
  const slots = party(ram);
  const bags = slots.map((slot) => bagOf(ram, slot));
  const count = (id: number) => bags.flat().filter((b) => (b & 0x7f) === id).length;
  const maps = floorsOf(ram, rom);
  return {
    ores: count(ITEM.ore),
    dark: count(DARK_BLOCK) > 0,
    gold,
    open: flag(ram, TRIALS, 3),
    members: slots.map((slot, i) => ({
      name: nameOf(ram, slot),
      rows: [0, 1, 2, 3].map((n) => {
        const item = itemOf(rom, rom[SMITH + slot * 4 + n]!)!;
        const bag = bags[i]!;
        const c = change(ram, rom, slot, bag, putOn(rom, bag, item.kind, item.id));
        const what = item.kind === 0 ? "attack" : "defense";
        return {
          name: title(item.name),
          price: item.price,
          what: item.kind === 0 ? "Wpn" : "Amr",
          now: c.now[what],
          after: c.after[what],
          worn: bag.includes(item.id | 0x80),
        };
      }),
    })),
    left: maps.flatMap((map, floor) =>
      UNUSED.includes(floor)
        ? []
        : chestsOf(ram, rom, map, floor)
            .filter(({ id }) => id === ITEM.ore)
            .map(({ at }) => ({ place: placeName(floor), at: `(${at % GRID_SIZE},${at >> 5})` })),
    ),
  };
}
