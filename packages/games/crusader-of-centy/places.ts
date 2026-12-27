// Where the hero is: the area or room, what of it has been seen, the ways out and where they lead, and what lies
// hidden there. The layout, the ways and the flags come from the running game and the cartridge's own tables; only the
// names are ours. Read only.
import { type PictureView, screenRect } from "../shared/artmap.ts";
import { s16, u16, u32 } from "../shared/bytes.ts";
import type { Explored, MapCells } from "../shared/explored.ts";

export const flag = (ram: Uint8Array, n: number): boolean => ((ram[0xc500 + (n >> 3)] >> (n & 7)) & 1) === 1;
/** The animals that ever joined, by the game's own numbers. */
export const joined = (ram: Uint8Array, animal: number): boolean => ((u32(ram, 0xfe6a) >>> animal) & 1) === 1;

const WORLD = 0xffff;
/** The same place under another number, once the story has moved on (the cartridge's own list of replacements). */
const SAME: Record<number, number> = {
  49: 50,
  ...{ 82: 24, 83: 25, 84: 29, 85: 30, 86: 31, 87: 32, 89: 62, 90: 63, 91: 76, 92: 72, 93: 73, 94: 74, 95: 75, 96: 77, 97: 79 },
  ...{ 102: 27, 138: 18, 139: 1, 140: 88 },
};
/** The same place long ago. */
const LONG_AGO: Record<number, number> = {
  ...{ 98: 25, 99: 31, 103: 35, 104: 40, 105: 41, 106: 42, 109: 26, 110: 48, 111: 53, 112: 54, 113: 55, 114: 56, 115: 20 },
  ...{ 116: 65, 117: 66, 118: 108, 119: 1, 131: 30, 133: 7, 134: 38, 135: 43, 136: 44 },
};
/** One number for a place that has several: what is seen of it is kept under this. */
export const canon = (area: number): number => (area === WORLD ? 0 : (SAME[area] ?? area));
/** One number for a place now and long ago: the ways out are listed by it. */
export const placeOf = (area: number): number => LONG_AGO[canon(area)] ?? canon(area);

const NAMES: Record<number, string> = {
  0: "World map",
  1: "Soleil Town",
  4: "Rafflesia School",
  6: "Home",
  7: "Church",
  8: "Neighbours",
  9: "Old man",
  10: "House",
  13: "House",
  16: "Sealed room",
  17: "The Shuffler",
  18: "Root Temple",
  19: "Side course",
  20: "Dahlia Valley",
  21: "Middle course",
  22: "Middle course, end",
  23: "Expert course, end",
  24: "Iris, north road",
  25: "Iris village",
  26: "Anemone Beach",
  27: "Race track",
  28: "Cape Anemone",
  29: "Slimes' wood",
  30: "Iris, middle road",
  31: "Medium Lily",
  32: "Great hole",
  33: "Expert course",
  34: "Hot Daisy",
  35: "Desert town",
  36: "Babel, the top",
  38: "Soleil Castle",
  39: "Place of Peace, end",
  40: "Camellia, north",
  41: "Camellia, south",
  42: "Camellia, middle",
  43: "Castle, upstairs",
  44: "Castle, cells",
  45: "Flower garden",
  46: "Old lady's house",
  47: "Camellia Palace",
  48: "Water Lily",
  50: "Plaza",
  51: "Sword thrower",
  52: "Palace, upstairs",
  53: "Animals for hire",
  54: "Shady's hut",
  55: "Elephant's hut",
  56: "Monkey's hut",
  57: "Octopus pool",
  58: "Fortune teller",
  59: "Mermaid",
  60: "Giant vine",
  61: "Peace, halls",
  62: "Witch",
  63: "Klin",
  64: "Peace, sky paths",
  65: "Burn Daisy, caves",
  66: "Burn Daisy, hall",
  67: "Castle Freesia",
  68: "Penguins' hall",
  69: "Freesia",
  70: "Tower of Babel",
  71: "Babel, outside",
  72: "Boy's house",
  73: "Grandma's house",
  74: "Animals for hire",
  75: "Brownie's hut",
  76: "Squirrels' hut",
  77: "Slimes' hut",
  78: "Slimes' wood",
  79: "Slimes' hut",
  80: "Prison",
  81: "Aroma's hut",
  88: "Leviathan",
  100: "House",
  101: "House",
  107: "Treasure room",
  108: "Burn Daisy",
  120: "Baron",
  121: "Black Night",
  122: "Sight",
  123: "Touch",
  124: "Hearing",
  125: "Taste",
  126: "Smell",
  127: "Middle door",
  128: "Inside the valley",
  129: "The valley's heart",
  130: "Animals for hire",
  132: "Old home",
  137: "House for sale",
};
export const nameOf = (area: number): string => NAMES[placeOf(area)] ?? "";
export const longAgo = (area: number): boolean => LONG_AGO[canon(area)] !== undefined;
/** The name for the head of a page: the past says so. */
export const titleOf = (area: number): string => nameOf(area) + (longAgo(area) ? ", long ago" : "");

/** The places on the world map, by the area one enters first: name and pixel, from the cartridge's list of entrances. */
const ON_WORLD: [area: number, name: string, x: number, y: number][] = [
  [1, "Soleil Town", 292, 412],
  [4, "Rafflesia School", 276, 236],
  [20, "Dahlia Valley", 132, 360],
  [26, "Anemone Beach", 84, 184],
  [34, "Hot Daisy", 236, 84],
  [108, "Burn Daisy", 324, 104],
  [24, "Iris", 388, 140],
  [40, "Camellia Desert", 388, 260],
  [69, "Castle Freesia", 404, 444],
  [18, "Root Temple", 180, 484],
  [71, "Tower of Babel", 468, 316],
  [121, "Black Night", 292, 300],
];
/** Which of the places on the world map an area belongs to. */
const REGIONS: [first: number, areas: number[]][] = [
  [1, [1, 6, 7, 8, 9, 10, 13, 38, 43, 44, 50, 58, 59, 132, 137]],
  [4, [4, 19, 21, 22, 23, 33, 51]],
  [20, [20, 46, 128, 129]],
  [26, [26, 28, 48, 53, 54, 55, 56, 57, 120]],
  [34, [34]],
  [108, [108, 65, 66, 17]],
  [24, [24, 25, 27, 29, 30, 31, 32, 62, 63, 72, 73, 74, 75, 76, 77, 78, 79, 100, 101]],
  [40, [40, 41, 42, 35, 47, 52, 16, 80, 81, 130]],
  // The temple under the sea is first reached from the castle's own hall.
  [69, [69, 67, 68, 107, 18, 88]],
  [71, [71, 70, 36, 60, 45, 64, 61, 39]],
  [121, [121, 122, 123, 124, 125, 126, 127]],
];
export const regionOf = (area: number): number => REGIONS.find(([, all]) => all.includes(placeOf(area)))?.[0] ?? 0;
export const regionName = (area: number): string => ON_WORLD.find(([a]) => a === regionOf(area))?.[1] ?? "";

interface Tables {
  /** Every area's ways in and out: 32 bytes each. */
  ways: number;
  /** Every area's people and things with a script: 8 bytes each. */
  people: number;
  /** Where each area's ways end, for the areas in order: the cartridge keeps no count. The people's table follows the last. */
  ends: number[];
}
const AREAS = 141;
/** The two tables, wherever this version of the cartridge keeps them: the code that reads them names them. */
export function tables(rom: Uint8Array): Tables | null {
  const find = (before: number, after: number[]): number => {
    for (let at = 0x200; at < 0x40000; at += 2)
      if (u16(rom, at) === before && after.every((word, i) => u16(rom, at + 6 + i * 2) === word)) return u32(rom, at + 2);
    return 0;
  };
  const ways = find(0x47f9, [0x3038, 0xfe76, 0xd040, 0xd040, 0x2673, 0, 0xd6c4]);
  const people = find(0x4df9, [0x3638, 0xfe76, 0xd643, 0xd643]);
  if (!ways || !people || ways >= rom.length || people >= rom.length) return null;
  const starts = Array.from({ length: AREAS }, (_, area) => u32(rom, ways + area * 4));
  const ends = starts.map((start) => Math.min(rom.length - 32, start + 32 * 32, ...[people, ...starts].filter((other) => other > start)));
  return { ways, people, ends };
}

const MAP = 0x2c04;
const PLACED = 0x2800;
const WAY = 1;
const SCRIPTED = 0x16;
const MONEY_BAG = 0x75;
/** The picture number of the Apple of Life among the scripted things. */
const APPLE = 0x70;

export interface Room {
  area: number;
  /** The whole area in blocks of 16 pixels. */
  columns: number;
  rows: number;
  /** The part of it the camera keeps to, in pixels. */
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The area under the hero and the room of it the camera keeps to, or null while none is up. */
export function roomNow(ram: Uint8Array): Room | null {
  const area = u16(ram, 0xfe76);
  const columns = u16(ram, 0xa518) >> 1;
  const rows = u16(ram, 0xa51c) + 1;
  if (!u16(ram, 0xac00) || u16(ram, 0xa4d6) || area >= AREAS || columns < 20 || rows < 14 || columns * rows > 0x4000 >> 1) return null;
  // The world map keeps no room of its own: all of it is one.
  if (area === 0) return { area, columns, rows, x: 0, y: 0, width: columns * 16, height: rows * 16 };
  const held = u16(ram, 0xa4de) !== 0;
  const x = held ? s16(ram, 0xa4f2) : s16(ram, 0xa4fa);
  const y = held ? s16(ram, 0xa4f6) : s16(ram, 0xa4fe);
  const width = held ? 320 : s16(ram, 0xa4fc) - x + 320;
  const height = held ? 224 : s16(ram, 0xa500) - y + 224;
  if (x < 0 || y < 0 || width < 320 || height < 224 || x + width > columns * 16 || y + height > rows * 16) return null;
  return { area, columns, rows, x, y, width, height };
}

const block = (ram: Uint8Array, r: Room, column: number, row: number): number => u16(ram, MAP + (row * r.columns + column) * 2) & 0x3ff;

/** Marks what the picture shows now. */
export function look(ram: Uint8Array, r: Room, seen: Explored, picture: PictureView | null): boolean {
  const p = screenRect(s16(ram, 0xa4f2), s16(ram, 0xa4f6), picture);
  const rect = {
    x0: Math.max(0, Math.floor(p.x / 16)),
    y0: Math.max(0, Math.floor(p.y / 16)),
    x1: Math.min(r.columns - 1, Math.floor((p.x + p.width - 1) / 16)),
    y1: Math.min(r.rows - 1, Math.floor((p.y + p.height - 1) / 16)),
  };
  return rect.x0 <= rect.x1 && rect.y0 <= rect.y1 && seen.mark(canon(r.area), r.columns, r.rows, rect) > 0;
}

/** The room's blocks as text, a character each: a space is land not seen yet, so an unseen layout never leaves here. */
export function cells(ram: Uint8Array, r: Room, seen: MapCells | undefined): string {
  let text = "";
  for (let y = r.y >> 4; y < (r.y + r.height) >> 4; y++)
    for (let x = r.x >> 4; x < (r.x + r.width) >> 4; x++)
      text += seen?.cells[y * r.columns + x] ? String.fromCharCode(256 + block(ram, r, x, y)) : " ";
  return text;
}

export interface Way {
  x: number;
  y: number;
  /** Where it leads (placeOf), 0 for the world map. */
  to: number;
  name: string;
}
const inside = (r: Room, x: number, y: number): boolean => x >= r.x && y >= r.y && x < r.x + r.width && y < r.y + r.height;
function* placed(ram: Uint8Array, type: number): Generator<{ x: number; y: number; index: number }> {
  const last = Math.min(127, u16(ram, 0xb558));
  for (let i = 0; i <= last; i++) {
    const at = PLACED + i * 8;
    if (u16(ram, at) === type) yield { x: u16(ram, at + 2), y: u16(ram, at + 4), index: u16(ram, at + 6) };
  }
}

/** The ways out of the room, from the pixel of the room's own corner. */
export function ways(rom: Uint8Array, ram: Uint8Array, t: Tables, r: Room): Way[] {
  if (r.area === 0) return [];
  const list = u32(rom, t.ways + r.area * 4);
  const out: Way[] = [];
  for (const { x, y, index } of placed(ram, WAY)) {
    const at = list + index * 32;
    const [width, height, to] = [u16(rom, at + 6), u16(rom, at + 8), u16(rom, at + 12)];
    if (!width || !height || !inside(r, x, y)) continue;
    const place = placeOf(to);
    out.push({
      x: Math.min(x + width / 2, r.x + r.width) - r.x,
      y: Math.min(y + height / 2, r.y + r.height) - r.y,
      to: place,
      // A stair or a cave mouth to another part of the same area has no name of its own.
      name: place === placeOf(r.area) ? "" : nameOf(to),
    });
  }
  return out;
}

/** The first place to go for `goal`, from the cartridge's own ways between areas; 0: out to the world map; -1: not known. */
export function firstStep(rom: Uint8Array, t: Tables, from: number, goal: number): number {
  if (regionOf(from) !== regionOf(goal)) return 0;
  const start = placeOf(from);
  const end = placeOf(goal);
  if (start === end) return -1;
  const before = new Map<number, number>([[start, -1]]);
  const line = [start];
  for (let area = line.shift(); area !== undefined; area = line.shift()) {
    for (let at = u32(rom, t.ways + area * 4); at < t.ends[area]; at += 32) {
      const to = placeOf(u16(rom, at + 12));
      if (!u16(rom, at + 6) || to === 0 || to >= AREAS || before.has(to)) continue;
      before.set(to, area);
      if (to !== end) {
        line.push(to);
        continue;
      }
      let step = to;
      while (before.get(step) !== start) step = before.get(step)!;
      return step;
    }
  }
  return -1;
}

export type Kind = "apple" | "bag" | "chest" | "animal";
export interface Thing {
  kind: Kind;
  x: number;
  y: number;
  name: string;
}
type Fixed = [area: number, x: number, y: number, done: number, name: string];
const CHESTS: Fixed[] = [
  [4, 584, 168, 22, "Bronze medal"],
  [22, 440, 368, 139, "Silver medal"],
  [23, 1832, 200, 140, "Gold medal"],
  [107, 248, 72, 104, "Giant seed"],
  [98, 384, 168, 174, "Magic Shoes"],
  [47, 552, 704, 185, "Awakening powder"],
];
/** Where each animal joins; the number is the animal's. The ones for hire come back each time. */
const ANIMALS: Fixed[] = [
  [1, 1864, 416, 6, "Mac"],
  [57, 160, 144, 9, "Chilly"],
  [65, 1872, 800, 15, "Cecil"],
  [27, 480, 112, 10, "Flash"],
  [62, 216, 320, 16, "Pieces"],
  [41, 1008, 528, 11, "Dippy"],
  [69, 464, 352, 8, "Inferno"],
  [88, 168, 40, 13, "Leviathan"],
  [99, 472, 360, 17, "Rio"],
  [16, 160, 40, 7, "Moa"],
  [116, 1792, 320, 12, "Dodo"],
  [137, 160, 104, 14, "Wong"],
];

/** Its cases in order, each with the one flag it waits for: the last one before the end is the apple, not taken yet. */
function appleThere(rom: Uint8Array, ram: Uint8Array, script: number): boolean {
  for (let at = script; u16(rom, at) === 1; at += 10)
    if (Number(flag(ram, u16(rom, at + 2))) === u16(rom, at + 4)) return u16(rom, at + 10) === 0xffff;
  return false;
}

/** What the room still hides, from the room's own corner. */
export function things(rom: Uint8Array, ram: Uint8Array, t: Tables, r: Room): Thing[] {
  if (r.area === 0) return [];
  const out: Thing[] = [];
  const add = (kind: Kind, x: number, y: number, name: string): void => {
    if (inside(r, x, y)) out.push({ kind, x: x - r.x, y: y - r.y, name });
  };
  const people = u32(rom, t.people + r.area * 4);
  for (const { x, y, index } of placed(ram, SCRIPTED)) {
    const entry = people + index * 8;
    if ((u32(rom, entry + 4) & 0xff) !== APPLE) continue;
    // Until its trick is done, the cartridge parks one of them in the area's corner.
    if (x <= 16 && y <= 16) continue;
    if (appleThere(rom, ram, u32(rom, entry))) add("apple", x, y, "Apple of Life");
  }
  for (const { x, y, index } of placed(ram, MONEY_BAG))
    if (!((ram[0xfe8a + (index >> 3)] >> (index & 7)) & 1)) add("bag", x, y, "30 malins");
  const area = canon(r.area);
  for (const [a, x, y, done, name] of CHESTS) if (a === area && !flag(ram, done)) add("chest", x, y, name);
  for (const [a, x, y, animal, name] of ANIMALS) if (a === area && !joined(ram, animal)) add("animal", x, y, name);
  if (area === 71 && flag(ram, 113) && !flag(ram, 115)) add("animal", 256, 704, "Pieces");
  return out;
}

/** The names on the world map, where the hero has seen the land. */
export const worldNames = (ram: Uint8Array, seen: MapCells | undefined): Way[] =>
  ON_WORLD.filter(([to, , x, y]) => seen?.cells[(y >> 4) * seen.width + (x >> 4)] && (to !== 121 || flag(ram, 293))).map(
    ([to, name, x, y]) => ({
      x,
      y,
      to,
      name,
    }),
  );

/** Where on the world map the place of an area lies. */
export const onWorld = (area: number): { x: number; y: number } | null => {
  const spot = ON_WORLD.find(([a]) => a === regionOf(area));
  return spot ? { x: spot[2], y: spot[3] } : null;
};

/** The golden apples and the money bags still out there: found and all of them. */
const APPLE_FLAGS = [60, 119, 357, 365, 366, 367, 369, 370, 371, 372, 373, 374, 375, 376, 377];
const BAGS = 28;
export function found(ram: Uint8Array): { apples: number; allApples: number; bags: number; allBags: number } {
  let bags = 0;
  for (let i = 0; i < BAGS; i++) bags += (ram[0xfe8a + (i >> 3)] >> (i & 7)) & 1;
  return { apples: APPLE_FLAGS.filter((f) => flag(ram, f)).length, allApples: APPLE_FLAGS.length, bags, allBags: BAGS };
}
