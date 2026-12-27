// The family through the generations and the seven worlds: whom each marriage gives and what the child
// starts with, and which way between two worlds is open. Pure, from work RAM and the ROM.
//
// Read from the cartridge (US addresses; found by the code round them, so the other copies' too):
//   - at a wedding the game writes new records ($3240) for the child and the two companions who join
//     later, from a table of three offsets a generation ($1E0A2): character bits, HP, TP, attack,
//     defence, speed, six bytes of name, luck, skill, two offsets, the bag's length and its items as
//     compare.ts reads them, and 32 bytes of techniques. Mieu's and Wren's records and bags are left as
//     they are but for the story's own things ($32CE), and so is the money;
//   - event flags $15/$16, $35/$36 and $55/$56 are the weddings (ROM $17E66), $D01E the generation; the
//     question itself is up in scenes $392, $204 and $39C while $D284 is $C, the bride at $D28D (0 or 4);
//   - a way out of a world is 16 bytes at ROM $34E4A's lists: place, the scene it leads to, and what it
//     is: 1 is a door that opens with a byte of the chests' own flags ($278A: 3 the Sapphire, $5C the
//     Twins' Ruby, $56 the Dragon's Tear, $5D the Mystery Star; nothing in the game ever sets $5F);
//   - a scene has other numbers in other generations ($3EF86: generation, event flag, the other number).
// What each line of the family lives through is in our own words, from the cartridge's own scenes.

import { findBytes } from "../../machine/src/game.ts";
import { u16, u32 } from "../shared/bytes.ts";
import { findPattern } from "../shining-force-2/text.ts";
import { pieceOf, tablesOf } from "./compare.ts";
import { storyFlag } from "./goals.ts";
import { CHEST_FLAGS, SCENE, WINDOW_ROUTINE } from "./panels.ts";

const GENERATION = 0xd01e;
const HEROES = ["Rhys", "Ayn", "Nial", "Sean", "Crys", "Adan", "Aron"];
/** Who may be married in each of the first two generations, the flag of that wedding and the generation it leads to. */
const WEDDINGS: Record<number, readonly [bride: string, flag: number, child: number][]> = {
  0: [
    ["Maia", 0x15, 1],
    ["Lena", 0x16, 2],
  ],
  1: [
    ["Thea", 0x35, 3],
    ["Sari", 0x36, 4],
  ],
  2: [
    ["Laya", 0x55, 5],
    ["Alair", 0x56, 6],
  ],
};
const ASKED: Record<number, number> = { 0: 0x392, 1: 0x204, 2: 0x39c };
/** Who joins each child besides Mieu and Wren, and what the child's story is about. */
const LIVES: Record<number, { joins: string; story: string }> = {
  1: { joins: "Thea, Sari", story: "Cyborgs attack Cille. Ayn seeks help in Draconia and on the moon Azura." },
  2: { joins: "Ryan, Laya", story: "Monsters overrun Satera. Nial goes to Elysium, Frigidia and the moon Dahlia." },
  3: { joins: "Laya, Kara", story: "Azura is destroyed. Sean escapes to find out why." },
  4: { joins: "Laya, Kara", story: "Landen is attacked and the world is sent towards the sun." },
  5: { joins: "Gwyn, Kara", story: "Earthquakes, and his twin sister Gwyn dreams of a dark pit." },
  6: { joins: "Kara, Laya", story: "From Dahlia, Aron and Kara see another ship fire on theirs." },
};
/** How each of the four stories closes, after the same last battles. */
const ENDINGS: Record<number, string> = {
  3: "They meet another ship just like theirs.",
  4: "They nearly fall into the sun, and turn away in time.",
  5: "Aerone's people pull them away from a black hole.",
  6: "They fall through a black hole into another time.",
};

export interface Side {
  bride: string;
  child: string;
  /** A line for each figure, both sides in the same order. */
  figures: [label: string, value: string][];
  story: string;
  /** What the choice leads to later: the grandchildren, or how it ends. */
  after: string;
}
export interface FamilyView {
  /** The heroes so far and whom each married; "" for not yet. */
  line: { hero: string; bride: string }[];
  now: number;
  /** The marriage still to come in this generation; null in the last. */
  choice: { asked: boolean; on: number; sides: Side[] } | null;
  /** How this line ends; the last generation only. */
  ending: string;
}

const START = "41F8 C080 43F9 ????????";
const starts = new WeakMap<Uint8Array, number>();
function startOf(rom: Uint8Array): number {
  let at = starts.get(rom);
  if (at === undefined) {
    const code = findPattern(rom, START);
    at = code < 0 ? -1 : u32(rom, code + 6);
    starts.set(rom, at);
  }
  return at;
}
const s16 = (b: Uint8Array, at: number) => (u16(b, at) << 16) >> 16;
const GROUPS = ["Melee", "Healing", "Time", "Order"];

/** The first figures of a generation's hero, gear and all. */
function firstFigures(rom: Uint8Array, generation: number): [string, string][] {
  const t = tablesOf(rom);
  const table = startOf(rom);
  if (!t || table < 0) return [];
  const at = table + generation * 6 + s16(rom, table + generation * 6);
  const bag = u16(rom, at + 18);
  let [attack, defence, speed] = [rom[at + 3]!, rom[at + 4]!, rom[at + 5]!];
  for (let i = 0; i < bag; i += 2) {
    // The game adds every item's figures; only what is worn has any.
    const piece = pieceOf(rom, t, u16(rom, at + 20 + i));
    attack += piece.attack;
    defence += piece.defence;
    speed += piece.speed;
  }
  const techniques = GROUPS.map((name, i) => {
    const first = at + 20 + bag + i * 8;
    return rom[first]! ? `${name} ${rom[first]! + rom[first + 1]! - 1}` : "";
  }).filter(Boolean);
  return [
    ["HP", String(rom[at + 1]!)],
    ["TP", techniques.length ? String(rom[at + 2]!) : "0"],
    ["Damage", String(attack)],
    ["Defence", String(defence)],
    ["Speed", String(speed & 255)],
    ["Techniques", techniques.join(", ") || "none"],
  ];
}

export function familyView(ram: Uint8Array, rom: Uint8Array | null | undefined): FamilyView | null {
  const now = u16(ram, GENERATION);
  // Before a game is loaded the start's flag is not set.
  if (!rom || now > 6 || !storyFlag(ram, 0)) return null;
  const parent = now === 0 ? -1 : now < 3 ? 0 : now < 5 ? 1 : 2;
  const line: FamilyView["line"] = [];
  const bride = (of: number, child: number) => WEDDINGS[of]!.find(([, , c]) => c === child)![0];
  if (parent > 0) line.push({ hero: HEROES[0]!, bride: bride(0, parent) });
  if (parent >= 0) line.push({ hero: HEROES[parent]!, bride: bride(parent, now) });
  const wed = WEDDINGS[now];
  line.push({ hero: HEROES[now]!, bride: wed?.find(([, flag]) => storyFlag(ram, flag))?.[0] ?? "" });
  if (!wed) return { line, now, choice: null, ending: ENDINGS[now]! };
  const asked = u16(ram, SCENE) === ASKED[now] && (now !== 1 || asking(ram));
  return {
    line,
    now,
    choice: {
      asked,
      on: asked && u16(ram, WINDOW_ROUTINE) === 0xc ? ram[0xd28d]! >> 2 : -1,
      sides: wed.map(([name, , child]) => ({
        bride: name,
        child: HEROES[child]!,
        figures: [...firstFigures(rom, child), ["Joined by", LIVES[child]!.joins]],
        story: LIVES[child]!.story,
        after: child < 3 ? `Later ${WEDDINGS[child]!.map(([, , c]) => HEROES[c]).join(" or ")}.` : ENDINGS[child]!,
      })),
    },
    ending: "",
  };
}
/** Ayn's question is asked over the scene of his menu: the menu's own step is set there, the question's is 0. */
const asking = (ram: Uint8Array) => u16(ram, 0xd282) === 0 && storyFlag(ram, 0x34) && !(u16(ram, WINDOW_ROUTINE) & 0x8000);

/** The worlds as they lie: Aridia in the middle, the others in a ring round it. */
export const WORLDS = ["Landen", "Aquatica", "Draconia", "Terminus", "Frigidia", "Elysium", "Aridia"];
/** The world maps' first scenes in that order, and the two moons'. */
const ROOTS = [0x0, 0x4, 0x6, 0x8, 0xa, 0xc, 0x2, 0x14, 0x12];
const [LANDEN, AQUATICA, DRACONIA, TERMINUS, FRIGIDIA, ELYSIUM, ARIDIA] = [0, 1, 2, 3, 4, 5, 6];
const PENDANT = 0x2c;
const AERO = 0x42;
/** The tunnels: the two worlds, the byte of the chests' flags that opens the door (0 none, -1 nothing does) and what opens it. */
const TUNNELS: readonly [a: number, b: number, flag: number, what: string][] = [
  [LANDEN, AQUATICA, 0x03, "The Sapphire, from Lyle's chest in the Island Cave."],
  [LANDEN, ARIDIA, 0x5c, "The Twins' Ruby. Thea wears it, and in Nial's time Ryan."],
  [LANDEN, ELYSIUM, 0, "By bridges in the west of Landen, missing in Rhys's and Ayn's time."],
  [AQUATICA, ARIDIA, 0, ""],
  [ARIDIA, DRACONIA, 0x56, "The Dragon's Tear, from Lyle's chest in Wren's cave, in Ayn's time."],
  [ARIDIA, FRIGIDIA, 0x5d, "The Mystery Star. Laya wears it when she joins."],
  [AQUATICA, DRACONIA, -1, ""],
  [DRACONIA, TERMINUS, -1, ""],
  [TERMINUS, FRIGIDIA, -1, ""],
  [FRIGIDIA, ELYSIUM, -1, ""],
  [ELYSIUM, ARIDIA, -1, ""],
  [ARIDIA, TERMINUS, -1, ""],
];
/** The chests by the place they stand in (numbers from the list at ROM $180B6), the story's own four left out. */
const CHESTS: readonly [world: number, place: string, numbers: number[]][] = [
  [LANDEN, "Landen dungeon", [0, 1, 4, 5, 6, 7, 8, 0x5b]],
  [LANDEN, "Island Cave", [9, 0xa, 0xb, 0xc]],
  [LANDEN, "Aquatica tunnel", [0xd, 0xe]],
  [LANDEN, "Aridia tunnel", [0x52, 0x53, 0x54]],
  [LANDEN, "Elysium tunnel", [0x4f, 0x50, 0x51]],
  [AQUATICA, "Aridia tunnel", [0xf, 0x10, 0x11]],
  [AQUATICA, "Shusoran dungeon", [0x19, 0x1a, 0x1b]],
  [AQUATICA, "Cille dungeon", [0x1c, 0x1d, 0x1e]],
  [AQUATICA, "Sage Isle", [0x3b, 0x3c, 0x3d, 0x3e]],
  [ARIDIA, "Wren's cave", [0x12, 0x13]],
  [ARIDIA, "Weather tower", [0x14, 0x15, 0x16, 0x17, 0x18]],
  [ARIDIA, "Draconia tunnel", [0x48, 0x49, 0x4a]],
  [ARIDIA, "Frigidia tunnel", [0x4b, 0x4c, 0x4d, 0x4e]],
  [DRACONIA, "Lensol dungeon", [0x1f, 0x20, 0x21]],
  [DRACONIA, "Techna dungeon", [0x22]],
  [TERMINUS, "Lashute", [0x24, 0x25, 0x26, 0x27, 0x28, 0x29]],
  [FRIGIDIA, "Mystoke dungeon", [0x2a, 0x2b, 0x2c]],
  [FRIGIDIA, "Skyhaven", [0x2d, 0x2e, 0x2f, 0x30, 0x31, 0x32]],
  [ELYSIUM, "Divisia dungeon", [0x33, 0x34]],
  [ELYSIUM, "Rebel cave", [0x35, 0x36, 0x37, 0x38, 0x39, 0x3a]],
  [ELYSIUM, "Aerone dungeon", [0x3f]],
  [7, "Azura dungeon", [0x46, 0x47]],
  [8, "Dahlia dungeon", [0x40, 0x41, 0x42, 0x43, 0x44, 0x45]],
];

export interface WorldsView {
  /** Where the party is: a number of WORLDS, 7 Azura, 8 Dahlia, -1 not known yet. */
  here: number;
  /** `what`: how a shut one opens; empty when nothing opens it. */
  tunnels: { a: number; b: number; open: boolean; what: string }[];
  /** Laya's Pendant is found: her palaces carry the party to the neighbouring worlds. */
  palaces: boolean;
  /** Wren can fly. */
  air: boolean;
  /** The chests not opened yet, by place. */
  chests: { world: number; place: string; of: number; left: string[] }[];
}

const CHEST_LIST = Uint8Array.of(0x02, 0x70, 0x01, 0x50, 0x01, 0x30, 0x03, 0x70, 0x01, 0x50, 0x00, 0x70);
interface Places {
  worldOf: Map<number, number>;
  chests: number;
}
const placesOf = new WeakMap<Uint8Array, Places>();
/** Every scene's world: from each world's map through its doors, and the numbers a scene has in other generations. */
function places(rom: Uint8Array): Places {
  const got = placesOf.get(rom);
  if (got) return got;
  const worldOf = new Map<number, number>();
  const doorsCode = findPattern(rom, "3038 D022 41F9 ???????? D0C0 D0D0 3218 6B?? 4EB9 ???????? 42");
  const othersCode = findPattern(rom, "41F9 ???????? 43F8 BF00 3038 D022");
  if (doorsCode >= 0 && othersCode >= 0) {
    const doors = u32(rom, doorsCode + 6);
    const others = u32(rom, othersCode + 2);
    const queue: [number, number][] = ROOTS.map((scene, world) => [scene, world]);
    for (let next = queue.shift(); next; next = queue.shift()) {
      const [scene, world] = next;
      if (scene & 1 || scene > 0x382 || worldOf.has(scene)) continue;
      worldOf.set(scene, world);
      let at = others + scene + s16(rom, others + scene);
      for (let n = 0; n < 24 && rom[at]! < 0x80; n++, at += 4) queue.unshift([u16(rom, at + 2), world]);
      at = doors + scene + s16(rom, doors + scene);
      const count = s16(rom, at) + 1;
      for (let n = 0; n < Math.min(count, 24); n++) queue.push([u16(rom, at + 2 + n * 16 + 4), world]);
    }
  }
  const found = { worldOf, chests: findBytes(rom, CHEST_LIST) };
  placesOf.set(rom, found);
  return found;
}

/** The world this scene belongs to; -1 for a menu, a battle or a palace between two worlds. */
export const worldOf = (rom: Uint8Array, scene: number): number => places(rom).worldOf.get(scene) ?? -1;

/** `here`: the world the party was last known to be in. */
export function worldsView(ram: Uint8Array, rom: Uint8Array | null | undefined, here: number): WorldsView | null {
  const t = tablesOf(rom);
  if (!rom || !t || !storyFlag(ram, 0)) return null;
  const { chests } = places(rom);
  const opened = (n: number) => ram[CHEST_FLAGS + n] !== 0;
  const inside = (n: number) => {
    const word = u16(rom, chests + n * 6 + 4);
    return word & 0x8000 ? `${word & 0x7fff} meseta` : pieceOf(rom, t, word).name;
  };
  const bridges = u16(ram, GENERATION) >= 2;
  return {
    here,
    tunnels: TUNNELS.map(([a, b, flag, what]) => ({
      a,
      b,
      open: flag > 0 ? opened(flag) : flag === 0 && (b !== ELYSIUM || bridges),
      what,
    })),
    palaces: opened(PENDANT),
    air: opened(AERO),
    chests:
      chests < 0
        ? []
        : CHESTS.map(([world, place, numbers]) => ({
            world,
            place,
            of: numbers.length,
            left: numbers.filter((n) => !opened(n)).map(inside),
          })),
  };
}
