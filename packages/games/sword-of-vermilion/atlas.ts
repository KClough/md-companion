// What stands where, read from the cartridge the player loaded (US/Europe): chests, locked doors, the
// stairs and ways out of the caves, the towns, and the foes of each region with their strength. Pure.
//
// Tables from the public disassembly (RAMPKORV/sword-of-vermilion-disassembly, addresses and formats
// only), each read again in the cartridge:
//   - what waits on the road: $200B6, a long for each column of sectors, then records of sector y, square
//     x and y, the sides it answers to (1 north, 2 west, 4 south, 8 east) and its routine;
//   - what waits in the caves: $20780, a long for each room, then square x and y, the sides, the routine;
//   - a chest's routine writes its kind, its thing and its "opened" byte ($C570, $C572, $C574);
//   - locked doors: $1DF86, room, x, y and the key's number;
//   - foes: a group for each sector ($23A7C) and room ($23AFC), four foes a group ($23B28), a foe's
//     record behind $23E70 + 12 n + 4: HP, harm of a hit, experience, kims, and a bit for each element
//     it resists.

import { u16, u32 } from "../shared/bytes.ts";
import { CAVE_ROOMS, SECTOR } from "./world.ts";
import type { World } from "./world.ts";

export type Side = "north" | "west" | "south" | "east";
const SIDES: Side[] = ["north", "west", "south", "east"];

/** A chest, a map or a thing on the ground, the hero standing on x, y and facing `side`. */
export interface Chest {
  /** Its cave room, or null on the road (x and y are then squares of the whole land). */
  room: number | null;
  x: number;
  y: number;
  side: Side;
  name: string;
  /** Work RAM byte set once it is taken. */
  flag: number;
  /** Work RAM byte that must be set before it is there at all. */
  needs?: number;
}
export interface Door {
  room: number;
  x: number;
  y: number;
  key: string;
}
export interface Foe {
  id: number;
  name: string;
  hp: number;
  hit: number;
  exp: number;
  kims: number;
  /** A bit for each element an eighth of whose harm gets through. */
  resists: number;
}
export interface Atlas {
  chests: Chest[];
  doors: Door[];
  foes: Foe[];
  /** Foe numbers met in each sector of the road, then in each cave room. */
  roads: number[][];
  caves: number[][];
  /** The element of each battle book. */
  elements: number[];
}

const [ROAD_THINGS, CAVE_THINGS, DOORS] = [0x200b6, 0x20780, 0x1df86];
const [ROAD_GROUPS, CAVE_GROUPS, GROUPS, FOES, ELEMENTS] = [0x23a7c, 0x23afc, 0x23b28, 0x23e70, 0x226c8];
const FOE_KINDS = 85;
/** Shared ends of the chests' routines: goods, a piece, kims. */
const ENDS: Record<number, number> = { 0x2141e: 0, 0x21428: 1, 0x21432: 3 };
const RINGS = ["Wisdom", "Sky", "Wind", "Fire", "Water", "Earth", "Sun", "Power"];
export const RINGS_HELD = 0xc818;
const CAVE_OPEN = 0xc8b0;

/** The disassembly's names for the foes: the game itself never writes them. */
const FOE_NAMES =
  "Green Slime,Blue Jelly,Red Glunk,Gold Pudding,Black Glop,Gray Ooze,Skeleton,Zombie,Ghoul,Cryptmaster,Dog Kobold,Coyote Kobold,Hyena Kobold,Wolf Kobold,Fruit Bat,Cave Bat,Killer Bat,Vampire Bat,Eyeball,Red Eye,Zap Eye,Killer Eye,Needler,Stinger,Injector,Poisoner,Basher,Smasher,Crusher,Obliterator,Puffball,Toadstool,Fungo,Morel,Neophyte,Conjurer,Mage,Wizard,Neophyte,Conjurer,Mage,Wizard,Gargoyle,Gargoyle,Gargoyle,Gargoyle,Orb Shield,Orb Shield,Orb Shield,Orb Shield,Eyeball,Red Eye,Zap Eye,Killer Eye,Rattler,Python,Cobra,Anaconda,Flamer,Melter,Scorcher,Incinerator,Creeper,Oozer,Slimer,Slurper,Neophyte,Conjurer,Mage,Wizard,Neophyte,Conjurer,Mage,Wizard,Multi Orb,Multi Orb,Multi Orb,Multi Orb,Orb Ring,Orb Ring,Orb Ring,Orb Ring,Killer Eye,Killer Eye,Zombie".split(
    ",",
  );

/** Reads a chest's routine: what it writes before its common end. Null for people, traps and empty chests. */
function chestAt(rom: Uint8Array, world: World, at: number, room: number | null): Pick<Chest, "name" | "flag" | "needs"> | null {
  let [kind, thing, flag] = [-1, -1, 0];
  const tested: number[] = [];
  for (let a = at; a < at + 80; a += 2) {
    const op = u16(rom, a);
    if (op === 0x4e75) break;
    if (op === 0x4a38) tested.push(u16(rom, a + 2));
    else if (op === 0x31fc && u16(rom, a + 4) === 0xc570) kind = u16(rom, a + 2);
    else if (op === 0x31fc && u16(rom, a + 4) === 0xc572) thing = u16(rom, a + 2);
    else if (op === 0x21fc && u16(rom, a + 6) === 0xc574) flag = u16(rom, a + 4);
    else if (op === 0x6100) kind = ENDS[a + 2 + ((u16(rom, a + 2) << 16) >> 16)] ?? kind;
  }
  if (kind === 5 && room !== null) return { name: "Map of this floor", flag: CAVE_OPEN + room };
  if (thing < 0 || !flag) return null;
  const id = thing & 0xff;
  const name =
    kind === 0
      ? world.items[id]
      : kind === 1
        ? world.equipment[id]
        : kind === 2
          ? world.spells[id]
          : kind === 3
            ? `${Number(thing.toString(16)).toLocaleString("en")} kims`
            : kind === 4
              ? `Ring of ${RINGS[id]}`
              : undefined;
  const needs = tested.find((a) => a !== flag);
  return name ? { name, flag, ...(needs ? { needs } : {}) } : null;
}

const sidesOf = (bits: number): Side => SIDES[[1, 2, 4, 8].findIndex((b) => bits & b)] ?? "north";

export function readAtlas(rom: Uint8Array, world: World): Atlas {
  const chests: Chest[] = [];
  const add = (table: number, count: number, road: boolean) => {
    for (let i = 0; i < count; i++) {
      const size = road ? 12 : 10;
      for (let p = u32(rom, table + i * 4), n = 0; u16(rom, p) < 0x100 && n < 16; p += size, n++) {
        const q = road ? p + 2 : p;
        const what = chestAt(rom, world, u32(rom, q + 6), road ? null : i);
        if (!what) continue;
        const [x, y] = [u16(rom, q), u16(rom, q + 2)];
        chests.push({
          room: road ? null : i,
          x: road ? i * SECTOR + x : x,
          y: road ? u16(rom, p) * SECTOR + y : y,
          side: sidesOf(u16(rom, q + 4)),
          ...what,
        });
      }
    }
  };
  add(ROAD_THINGS, 16, true);
  add(CAVE_THINGS, CAVE_ROOMS, false);
  const doors: Door[] = [];
  for (let p = DOORS; u16(rom, p) < CAVE_ROOMS && doors.length < 32; p += 8)
    doors.push({ room: u16(rom, p), x: u16(rom, p + 2), y: u16(rom, p + 4), key: world.items[u16(rom, p + 6) & 0xff] ?? "" });
  const foes = Array.from({ length: FOE_KINDS }, (_, id): Foe => {
    const at = u32(rom, FOES + id * 12 + 4);
    return {
      id,
      name: FOE_NAMES[id]!,
      hp: u16(rom, at + 0x0c),
      hit: u16(rom, at + 0x0e),
      exp: u16(rom, at + 0x10),
      kims: u16(rom, at + 0x12),
      resists: rom[at + 0x19]!,
    };
  });
  const group = (n: number) => [...new Set([0, 2, 4, 6].map((k) => u16(rom, u32(rom, GROUPS + n * 4) + k)))];
  return {
    chests,
    doors,
    foes,
    roads: Array.from({ length: 128 }, (_, i) => group(rom[ROAD_GROUPS + i]!)),
    caves: Array.from({ length: CAVE_ROOMS }, (_, i) => group(rom[CAVE_GROUPS + i]!)),
    elements: [...rom.subarray(ELEMENTS, ELEMENTS + 14)],
  };
}

/** The towns in the order the game remembers them ($C508, a byte each once he has been there), and their gates on the land. */
export const TOWNS_SEEN = 0xc508;
export const TOWNS: { name: string; x: number; y: number }[] = [
  { name: "Wyclif", x: 8, y: 108 },
  { name: "Parma", x: 23, y: 69 },
  { name: "Watling", x: 104, y: 83 },
  { name: "Deepdale", x: 68, y: 119 },
  { name: "Stow", x: 186, y: 116 },
  { name: "Keltwick", x: 228, y: 68 },
  { name: "Malaga", x: 196, y: 37 },
  { name: "Barrow", x: 233, y: 4 },
  { name: "Tadcaster", x: 154, y: 21 },
  { name: "Helwig", x: 102, y: 14 },
  { name: "Swaffham", x: 23, y: 6 },
  { name: "Excalabria", x: 90, y: 36 },
  { name: "Hastings", x: 149, y: 35 },
  { name: "Cartahena", x: 168, y: 87 },
];
/** The game's town number ($C40C, $C126): Stow and Hastings have two each, before and after their story. */
export const townOf = (id: number): number => (id >= 15 ? 13 : id >= 14 ? 12 : id >= 6 ? id - 1 : id === 5 ? 4 : id);

/** The caves in our words: a name, and the number of the room's floor where there is more than one. */
const CAVES: [name: string, first: number, floors: number][] = [
  ["Peak Cave", 0x00, 1],
  ["Cave of Troy", 0x01, 2],
  ["Verlin's Cave", 0x03, 2],
  ["Bremen's Cave", 0x05, 2],
  ["Sanguios Cave", 0x07, 2],
  ["Asti's Cave", 0x09, 2],
  ["Blazon's Cave", 0x0b, 2],
  ["Harmony Cave", 0x0d, 2],
  ["Cave of Burgandy", 0x0f, 3],
  ["Darmon's Cave, near part", 0x12, 1],
  ["Darmon's Cave, far part", 0x13, 1],
  ["Methuen's Cave", 0x14, 2],
  ["Ivory Cave", 0x16, 1],
  ["First cave to Excalabria", 0x17, 2],
  ["Second cave to Excalabria", 0x19, 1],
  ["Third cave to Excalabria", 0x1a, 2],
  ["Whisby Cave", 0x1e, 2],
  ["Thule Cave", 0x20, 3],
  ["Sapphire Cave", 0x23, 5],
  ["Ruby Cave", 0x28, 2],
  ["Secret Cave", 0x2a, 1],
  ["Cave to Malaga", 0x2b, 1],
];
export function caveOf(room: number): { name: string; floor: number; floors: number } | null {
  const c = CAVES.find(([, first, floors]) => room >= first && room < first + floors);
  return c ? { name: c[0], floor: room - c[1] + 1, floors: c[2] } : null;
}
export function caveName(room: number): string {
  const c = caveOf(room);
  return !c ? `Cave ${room}` : c.floors > 1 ? `${c.name}, floor ${c.floor}` : c.name;
}

/** A mark on the map and its line in the list beside it. */
export interface Sign {
  x: number;
  y: number;
  kind: "out" | "stairs" | "door" | "chest" | "seek";
  /** The mark's own letters: a number for a chest, the floor for stairs, a gate's key by its first letter. */
  mark: string;
  words: string;
}

/** Chests still shut and there to be had, in this room or (null) on the road. */
export const chestsLeft = (ram: Uint8Array, atlas: Atlas, room: number | null): Chest[] =>
  atlas.chests.filter((c) => c.room === room && !ram[c.flag] && (!c.needs || ram[c.needs]));

/** Every sign of a cave room, seen or not: the player asked for them. */
export function caveSigns(ram: Uint8Array, atlas: Atlas, squares: Uint8Array, room: number): Sign[] {
  const signs: Sign[] = [];
  squares.forEach((v, i) => {
    const at = { x: i % SECTOR, y: Math.floor(i / SECTOR) };
    if (v === 0xff) signs.push({ ...at, kind: "out", mark: "", words: "Way out" });
    else if (v >= 0x10) {
      const floor = caveOf((v & 0x7f) - 0x10)?.floor ?? 0;
      signs.push({ ...at, kind: "stairs", mark: `${floor}`, words: `Stairs to floor ${floor}` });
    }
  });
  chestsLeft(ram, atlas, room).forEach((c, i) => {
    signs.push({ x: c.x, y: c.y, kind: "chest", mark: `${i + 1}`, words: `${c.name} (${c.side})` });
  });
  for (const d of atlas.doors)
    if (d.room === room) signs.push({ x: d.x, y: d.y, kind: "door", mark: d.key[0] ?? "", words: `Gate: ${d.key}` });
  return signs;
}

/** Chests of the road, nearest first. */
export function roadSigns(ram: Uint8Array, atlas: Atlas, hero: { x: number; y: number } | null): Sign[] {
  const signs = chestsLeft(ram, atlas, null)
    // One lies where no way leads: every square of the land was walked from Wyclif's gate to see.
    .filter((c) => c.x !== 187 || c.y !== 33)
    .map((c) => ({ c, far: hero ? Math.abs(c.x - hero.x) + Math.abs(c.y - hero.y) : 0 }))
    .sort((a, b) => a.far - b.far);
  return signs.map(({ c }, i) => ({ x: c.x, y: c.y, kind: "chest" as const, mark: `${i + 1}`, words: `${c.name} (${c.side})` }));
}

/** Things buried in the streets, found with Seek: town, step, "found" byte, "told of" byte. */
const BURIED: { town: number; x: number; y: number; name: string; flag: number; needs?: number }[] = [
  { town: 8, x: 33, y: 15, name: "Mega Blast", flag: 0xc7c4 },
  { town: 11, x: 11, y: 21, name: "Rafael's Stick", flag: 0xc7c5 },
  { town: 12, x: 10, y: 23, name: "Titania's Mirror", flag: 0xc7c3, needs: 0xc7c2 },
];
export const townSigns = (ram: Uint8Array, id: number): Sign[] =>
  BURIED.filter((b) => b.town === id && !ram[b.flag] && (!b.needs || ram[b.needs])).map((b) => ({
    x: b.x,
    y: b.y,
    kind: "seek" as const,
    mark: "?",
    words: `${b.name}: stand here and choose Seek`,
  }));
