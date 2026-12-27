// The levels and the ways between them, read from the player's own cartridge: where each flag and teleporter leads, and
// how many levels are left from there to the last one. And what the level on screen still holds: teleporters, hidden
// blocks, helmets and the other prizes, from the lists the game keeps in work RAM. Pure.
//
// The formats are those of the public disassembly (sonicretro/kid-chameleon-disasm: its notes on the block layout, the
// routine that unpacks it and the tables it fills), checked against the running game's own lists.
import { u16, u32 } from "../shared/bytes.ts";
import { flagPlace, LEVEL, MAP_ORDER } from "./wideview.ts";

/** By the game's own number, 0 the first. The names on the title cards. */
export const NAMES: readonly string[] = [
  ...["Blue Lake Woods I", "Blue Lake Woods II", "Highwater Pass I", "Highwater Pass II"],
  ...["Under Skull Mountain I", "Under Skull Mountain II", "Under Skull Mountain III", "Isle of the Lion Lord"],
  ...["Hills of the Warrior I", "Hills of the Warrior II", "Windy City", "Sinister Sewers"],
  ...["The Crystal Crags I", "The Crystal Crags II", "Dragonspike", "Stormwalk Mountain", "Shishkaboss"],
  ...["The Whispering Woods I", "The Whispering Woods II", "Devil's Marsh I", "Devil's Marsh II"],
  ...["Knight's Isle", "Whale Grotto", "Hoverboard Beach", "Pyramids of Peril", "Madmaze Mountain"],
  ...["The Deadly Skyscrapers", "Skydragon Castle I", "Skydragon Castle II", "Coral Blade Grotto"],
  ...["Boomerang Bosses", "Woods of Despair I", "Woods of Despair II", "Forced Entry", "The Cliffs of Illusion"],
  ...["Lion's Den", "Wind Castles I", "Wind Castles II", "Blizzard Mountain", "Caves of Ice"],
  ...["The Nightmare Peaks I", "The Nightmare Peaks II", "Bagel Brothers", "Diamond Edge", "The Hills Have Eyes"],
  ...["Secrets in the Rocks", "Ice God's Vengeance", "Beneath the Twisted Hills", "Alien Isle", "The Land Below"],
  ...["The Final Marathon", "Plethora"],
  // Off the way of the flags.
  ...["The Pinnacle", "Hidden Canyon", "The Caged Beasts", "Crab Cove", "The Crypt", "The Forbidden Tombs"],
  ...["Stairway to Oblivion", "The Valley of Life", "The Black Pit", "Frosty Doom", "Bloody Swamp", "Scorpion Isle"],
  ...["Towers of Blood", "The Crypt", "Alien Twilight", "Tunnels Beneath the Woods", "Hills of Forever"],
  ...["Monster Island", "The Shimmering Caves", "The Crypt", "Sky Fortress"],
  // Small rooms between two levels.
  ...[1, 2, 3, 4, 5, 6, 7, 8, 10, 9, 11, 12, 13, 14, 32, 16, 15, 17, 19, 18, 22, 20, 21].map((n) => "Elsewhere " + n),
  ...[23, 24, 25, 26, 27, 28, 29, 30, 31].map((n) => "Elsewhere " + n),
];
/** The last level, the first off the way of the flags, and the first of the small rooms. */
export const LAST = 0x33;
export const SIDE = 0x34;
export const ELSEWHERE = 0x49;
/** Copies of The Crypt nothing leads to. */
export const UNUSED: readonly number[] = [0x38, 0x47];
/** Two ways that stand in no list: a crouch at one place, and a score. */
export const SECRET = { from: 1, x: 0x9d3, y: 0x5f, to: LAST };
export const SCORE_WAY = { from: 4, to: 0x1f };

const HEADERS = 0x4033a;
const HEADER_INDEX = 0x40342;
const NO_FLAG = 0xffb0;
const END_OF_KINDS = 31;

export interface Pad {
  /** Block across and down, and the level and block it leads to. */
  x: number;
  y: number;
  hidden: boolean;
  to: number;
  toX: number;
  toY: number;
}

class Bits {
  private bit: number;
  private readonly rom: Uint8Array;
  constructor(rom: Uint8Array, at: number) {
    this.rom = rom;
    this.bit = at * 8;
  }
  take(count: number): number {
    let value = 0;
    for (let i = 0; i < count; i++, this.bit++) value = value * 2 + ((this.rom[this.bit >> 3] >> (7 - (this.bit & 7))) & 1);
    return value;
  }
  skip(count: number): void {
    this.bit += count;
  }
}

/** The teleporters among the special blocks of a level. */
export function padsOf(rom: Uint8Array, level: number): Pad[] {
  const at = u32(rom, headerOf(rom, level) + 16);
  const pads: Pad[] = [];
  if (at < 0x200 || at >= rom.length || rom[at] !== 0x40) return pads;
  const bits = new Bits(rom, at + 1);
  const [across, down] = [bits.take(4), bits.take(4)];
  const end = 2 ** across - 1;
  for (let guard = 0; guard < 3000; ) {
    const hidden = bits.take(1) === 1;
    const kind = bits.take(5);
    if (kind === END_OF_KINDS) break;
    for (let x = bits.take(across); x !== end && guard++ < 3000; x = bits.take(across)) {
      const y = bits.take(down);
      if (kind === 4) {
        const to = levelOf(rom, bits.take(8));
        pads.push({ x, y, hidden, to, toY: bits.take(8) + 1, toX: bits.take(9) });
      } else if (kind === 3) bits.skip(3 + 1 + 27);
      else if (kind !== 11) {
        const count = bits.take(4) + 1;
        bits.skip(1 + count * (kind === 1 ? 5 : kind === 10 || kind === 12 ? 4 : kind === 16 ? 3 : 0));
      }
    }
  }
  return pads;
}

const headerOf = (rom: Uint8Array, level: number): number => HEADERS + u16(rom, HEADER_INDEX + rom[MAP_ORDER + level] * 2);

/** The first level that uses a map: that is the one a teleporter goes to. */
function levelOf(rom: Uint8Array, map: number): number {
  for (let level = 0; level < NAMES.length; level++) if (rom[MAP_ORDER + level] === map) return level;
  return -1;
}

export const flagOf = (rom: Uint8Array, level: number): boolean => u16(rom, headerOf(rom, level) + 8) !== NO_FLAG;

/** Levels from there to the last, by the shortest way; 0 is the last level itself, -1 unknown. */
export interface Place {
  to: number;
  left: number;
}
export interface Way {
  by: "flag" | "pad" | "secret" | "score";
  /** The small room it leads into first, or -1. */
  over: number;
  /** Where it leads in the end: more than one place where the small room has more than one way out. */
  ends: Place[];
}

/** The ways between all the levels of one cartridge. */
export class Chart {
  readonly pads: Pad[][];
  private readonly nexts: Way[][] = [];
  private readonly left: number[];

  constructor(rom: Uint8Array) {
    const all = NAMES.map((_, level) => level);
    this.pads = all.map((level) => padsOf(rom, level));
    const flags = all.map((level) => level !== LAST && flagOf(rom, level));
    // The small rooms count for nothing: they are a way, not a level. The two ways in no list are left out of the count.
    const steps = all.map((level) => {
      const to = this.pads[level].map((p) => p.to).filter((n) => n >= 0 && n !== level);
      if (flags[level]) to.push(level + 1);
      return to;
    });
    this.left = all.map((level) => (level === LAST ? 0 : 99));
    for (let round = 0, changed = true; changed && round < 120; round++) {
      changed = false;
      for (const level of all)
        for (const to of steps[level]) {
          const n = this.left[to] + (to >= ELSEWHERE ? 0 : 1);
          if (n < this.left[level]) {
            this.left[level] = n;
            changed = true;
          }
        }
    }
    for (const level of all) {
      const ways: Way[] = [];
      const add = (by: Way["by"], to: number): void => {
        const over = to >= ELSEWHERE ? to : -1;
        const first = over < 0 ? to : (this.beyond(to)[0] ?? to);
        if (ways.some((w) => w.by === by && w.over === over && w.ends[0].to === first)) return;
        ways.push({ by, over, ends: (over < 0 ? [to] : this.beyond(to)).map((n) => ({ to: n, left: this.leftFrom(n) })) });
      };
      if (level !== LAST && flagOf(rom, level)) add("flag", level + 1);
      for (const pad of this.pads[level]) if (pad.to >= 0 && pad.to !== level) add("pad", pad.to);
      if (level === SECRET.from) add("secret", SECRET.to);
      if (level === SCORE_WAY.from) add("score", SCORE_WAY.to);
      this.nexts.push(ways);
    }
  }

  /** The levels a small room leads to, through another one where it must be. */
  private beyond(room: number, depth = 0): number[] {
    const ends = this.pads[room].flatMap((p) =>
      p.to < 0 || p.to === room ? [] : p.to < ELSEWHERE || depth > 2 ? [p.to] : this.beyond(p.to, depth + 1),
    );
    return [...new Set(ends)];
  }

  ways(level: number): Way[] {
    return this.nexts[level] ?? [];
  }

  leftFrom(level: number): number {
    const n = this.left[level] ?? 99;
    return n >= 99 ? -1 : n;
  }
}

export type MarkKind = "flag" | "pad" | "arrive" | "secret" | "hidden" | "helmet" | "prize";
export interface Mark {
  /** In pixels of the level: the middle of the block or blocks. */
  x: number;
  y: number;
  kind: MarkKind;
  sign: string;
}
/** One letter each, by helmet number. */
export const HELMET_SIGNS = ["", "S", "C", "R", "E", "J", "K", "B", "M", "X"];
/** What a prize block holds, by its number: 2 to 10 are the helmets. */
const PRIZE_SIGNS: Readonly<Record<number, string>> = { 11: "L", 12: "T", 13: "N" };

const PRIZES = 0xf8d4;
const PADS = 0xf8e0;
const HIDDEN = 0xf8ec;
/** What each of two players has taken for good: a count, then block and level. */
const TAKEN = [0xfc84, 0xfd26];
const PLAYER = 0xfc39;
const LISTS_FROM = 0x3b24;
const LISTS_TO = 0x43bc;

/** A list the game made when the level began: where it is, and how many entries of `size` it has. */
function list(ram: Uint8Array, pointer: number, size: number): number[] {
  const from = u32(ram, pointer) & 0xffff;
  const count = u16(ram, pointer - 2);
  if (from < LISTS_FROM || from + count * size > LISTS_TO) return [];
  return Array.from({ length: count }, (_, i) => from + i * size);
}

/** What the level on screen still holds and where its ways out are. */
export function marks(ram: Uint8Array, chart: Chart, rom: Uint8Array): Mark[] {
  const level = u16(ram, LEVEL);
  const found: Mark[] = [];
  const at = (x: number, y: number): { x: number; y: number } => ({ x: x * 16 + 8, y: y * 16 + 8 });
  const block = (entry: number): number => u16(ram, u16(ram, entry));
  // Not touched yet: the game empties a block's word when it is broken or found.
  const isHidden = (word: number): boolean => (word & 0xff00) === 0x2000;
  const seen = new Set<number>();
  for (const entry of list(ram, HIDDEN, 8)) {
    const kind = ram[entry + 6] & 31;
    if (!isHidden(block(entry)) || kind === 4) continue;
    seen.add(u16(ram, entry));
    found.push({ ...at(u16(ram, entry + 2), u16(ram, entry + 4)), kind: "hidden", sign: "" });
  }
  const taken = new Set<number>();
  const kept = TAKEN[ram[PLAYER] ? 1 : 0];
  for (let i = 0; i < 40; i++) if (u16(ram, kept + 4 + i * 4) === level) taken.add(u16(ram, kept + 2 + i * 4));
  for (const entry of list(ram, PRIZES, 8)) {
    const what = u16(ram, entry + 6) & 15;
    const word = block(entry);
    if ((word & 0xff00) !== 0xe100 && !(isHidden(word) && seen.has(u16(ram, entry)))) continue;
    const helmet = what >= 2 && what <= 10;
    const sign = helmet ? HELMET_SIGNS[what - 1] : PRIZE_SIGNS[what];
    // A life, a continue or points already taken here come out as a diamond the next time.
    if (!sign || (!helmet && taken.has(u16(ram, entry)))) continue;
    found.push({ ...at(u16(ram, entry + 2), u16(ram, entry + 4)), kind: helmet ? "helmet" : "prize", sign });
  }
  const ways = chart.ways(level).filter((w) => w.by === "pad");
  const inside = new Map<string, string>();
  for (const entry of list(ram, PADS, 10)) {
    const to = levelOf(rom, ram[entry + 6]);
    const place = at(u16(ram, entry + 2) + 0.5, u16(ram, entry + 4));
    if (to !== level) {
      const n = ways.findIndex((w) => (to >= ELSEWHERE ? w.over === to : w.over < 0 && w.ends[0].to === to));
      if (n >= 0) found.push({ ...place, kind: "pad", sign: String(n + 1) });
      continue;
    }
    // Pads that come out at one place are one way.
    const end = `${u16(ram, entry + 8)},${ram[entry + 7]}`;
    let sign = inside.get(end);
    if (!sign) {
      sign = String.fromCharCode(97 + (inside.size % 26));
      inside.set(end, sign);
      found.push({ ...at(u16(ram, entry + 8), ram[entry + 7] - 1), kind: "arrive", sign });
    }
    found.push({ ...place, kind: "pad", sign });
  }
  if (level === SECRET.from) found.push({ x: SECRET.x, y: SECRET.y, kind: "secret", sign: "!" });
  const flag = flagPlace(ram);
  if (flag) found.push({ x: flag[0], y: flag[1], kind: "flag", sign: "F" });
  return found;
}

export interface Helmet {
  name: string;
  /** What it does by itself, and what the Special button does; "" for none. */
  does: string;
  special: string;
  hits: number;
  powers: { cost: number; name: string; does: string }[];
}
const CIRCLE = { cost: 20, name: "Circle of Doom", does: "A ring that kills what it touches." };
const SNAKE = { cost: 50, name: "Death Snake", does: "Seeks and kills enemies. 20 seconds." };
const SAFE = { cost: 20, name: "Invulnerability", does: "Nothing hurts you. 8 seconds." };
/** By helmet number. The hits and costs are the game's own figures; what a move does is from the manual. */
export const HELMETS: readonly Helmet[] = [
  { name: "No helmet", does: "At a ledge, Jump again to flip up onto it.", special: "", hits: 2, powers: [CIRCLE, SNAKE] },
  {
    name: "Skycutter",
    does: "The board rides safely over spikes.",
    special: "In a jump, flip and ride the ceiling. Again to come down.",
    hits: 3,
    powers: [SAFE, SNAKE],
  },
  {
    name: "Cyclone",
    does: "Flies, and drills through blocks and enemies.",
    special: "In a jump, tap it fast to fly.",
    hits: 3,
    powers: [
      { cost: 20, name: "Slashing Rain", does: "Diamonds fall on enemies. 12 seconds." },
      { cost: 50, name: "Tracking Rain", does: "The rain seeks enemies. 30 seconds." },
    ],
  },
  {
    name: "Red Stealth",
    does: "Jumps higher than all the others.",
    special: "Sword. In a jump, strike down and break blocks.",
    hits: 3,
    powers: [{ cost: 20, name: "Samurai Haze", does: "Enemies are slow. 8 seconds." }, SNAKE],
  },
  {
    name: "Eyeclops",
    does: "",
    special: "Light that shows hidden blocks for a moment.",
    hits: 3,
    powers: [{ cost: 2, name: "Fatal Beam", does: "One beam. It hurts every enemy in it." }],
  },
  {
    name: "Juggernaut",
    does: "A tank, too big for tight places.",
    special: "Fire skull bombs.",
    hits: 3,
    powers: [{ cost: 5, name: "5 Way Shot", does: "Five shots at once." }],
  },
  {
    name: "Iron Knight",
    does: "A jump on some blocks breaks them.",
    special: "At a wall, tap it fast to climb.",
    hits: 5,
    powers: [CIRCLE, { cost: 50, name: "Extra Hit Point", does: "One more hit. 4 more at most." }],
  },
  {
    name: "Berzerker",
    does: "Run a little and he charges, breaks rock and pushes iron.",
    special: "",
    hits: 3,
    powers: [SAFE, { cost: 50, name: "Wall of Death", does: "Clears enemies and obstacles. 20 seconds." }],
  },
  {
    name: "Maniaxe",
    does: "",
    special: "Throw an axe, also in a jump.",
    hits: 3,
    powers: [CIRCLE, { cost: 50, name: "Extra Life", does: "One more life." }],
  },
  {
    name: "Micromax",
    does: "Small. Fits tight places. Jump at a wall to stick to it.",
    special: "",
    hits: 3,
    powers: [
      { cost: 20, name: "Mini Snake", does: "Seeks and kills enemies. 8 seconds." },
      { cost: 50, name: "Swift Mini Snake", does: "The same, but faster. 20 seconds." },
    ],
  },
];

/** What the power button buys with these diamonds: the dear one as soon as it can be paid. null: nothing. */
export function buys(helmet: Helmet, diamonds: number): number | null {
  let best: number | null = null;
  helmet.powers.forEach((p, i) => {
    if (diamonds >= p.cost) best = i;
  });
  return best;
}

/** The console's buttons for running, jumping and the special move, by the game's own Controls option (0 to 5). */
export const CONTROLS: readonly (readonly ["A" | "B" | "C", "A" | "B" | "C", "A" | "B" | "C"])[] = [
  ["A", "B", "C"],
  ["A", "C", "B"],
  ["B", "A", "C"],
  ["C", "A", "B"],
  ["B", "C", "A"],
  ["C", "B", "A"],
];
/** The words on the on-screen buttons. They keep their places when the option is changed. */
export const TOUCH_NAMES = { A: "Run", B: "Jump", C: "Move", Start: "Start" };
/** The number of that option, and the hits a power has added. */
export const CONTROL_CHOICE = 0xfdca;
export const EXTRA_HITS = 0xfc4a;
