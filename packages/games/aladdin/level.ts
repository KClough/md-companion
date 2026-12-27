// What the second-screen pages know of a level beyond the figures in status.ts: the whole level in the game's own
// art, what still lies in it and where, the foes near Aladdin and what they take, the guardian's hits, the pedlar's
// prices, the Genie's bonus. All of it from work RAM and the cartridge; nothing is written.
//
// Read from the game's code (USA ROM) and counted again on the running game:
//   - each block of the layout has a mark byte at $FFAE86 + (layout word >> 1) and the thing waiting there in the
//     next byte (sleeping.ts). A thing taken clears its byte; one that is awake keeps the block's number at +$32
//     and its kind at +$34 of its slot. A used restart pot is kind $FF.
//   - marks $1B, $1C, $1D and $1F, touched, set $FFF16F to $FFF172: hidden hearts, gems, apples and lives
//     (kinds $AB, $AC, $AD, $AF) are made from then on.
//   - $FF7E26 the stage, $FF7E21 the difficulty (0 practice), $FF7E0A to $FF7E11 where a lost life starts again.
//   - a foe's slot holds at +1 the hits it takes before the last one.
import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { ART_MAP_EVENT, artMapWatch } from "../shared/artmap.ts";
import { u16 } from "../shared/bytes.ts";
import { frameTiles, kindArt, WAITING } from "./sleeping.ts";
import { aladdinView, LEVELS, RAM } from "./status.ts";
import { cellEntry, freeLevel, GAME_STATE, type Layout, layoutOf } from "./wideview.ts";

const SLOTS = 0x7e40;
const SLOT = 0x42;
const STAGE = 0x7e26;
const DIFFICULTY = 0x7e21;
const TOKENS = 0xf003;
/** The state while the Genie's bonus runs. */
const BONUS = 0x9832;
/** Object places: the layout's plus these. */
const [OFF_X, OFF_Y] = [-16, 240];

/** Two places of the code these facts were read from: the pedlar's price for a life, the first hidden-things mark. */
export function knownCode(rom: Uint8Array): boolean {
  return rom.length > 0x1b7700 && u16(rom, 0x1afe46) === 0x0c79 && u16(rom, 0x1afe48) === 0x3035 && u16(rom, 0x1b744a) === 0x4a39;
}

/** What a kind is on the map. `secret`: shown once asked for. */
export type FindId =
  | "apple"
  | "gem"
  | "heart"
  | "pot"
  | "pedlar"
  | "genie"
  | "life"
  | "abu"
  | "flute"
  | "scarab"
  | "lamp"
  | "carpet"
  | "spare";
const SECRET = new Set<FindId>(["genie", "life", "abu", "flute", "scarab", "lamp", "carpet", "spare"]);
const FINDS: Record<number, FindId> = {
  0x60: "apple",
  0x51: "gem",
  0x50: "heart",
  0x40: "pot",
  0x80: "pedlar",
  0x53: "genie",
  0x55: "life",
  0xc8: "abu",
  0xea: "lamp",
  0x61: "spare",
  0x5f: "scarab",
  0x41: "scarab",
  0x42: "scarab",
};
for (const k of [0x09, 0xb1, 0xb2, 0xb3, 0xb4, 0xb5]) FINDS[k] = "flute";
for (const k of [0x82, 0xe0, 0xe1, 0xe2, 0xe4, 0xe8, 0xe9, 0xf9, 0xfb]) FINDS[k] = "carpet";
/** Kinds that are made only once their mark was touched: what they are, and the byte that says so. */
const HIDDEN: Record<number, [find: FindId, flag: number]> = {
  0xab: ["heart", 0xf16f],
  0xac: ["gem", 0xf170],
  0xad: ["apple", 0xf171],
  0xaf: ["life", 0xf172],
};
const CALLS: Record<number, number> = { 0x1b: 0xab, 0x1c: 0xac, 0x1d: 0xad, 0x1f: 0xaf };
/** The kind whose first frame stands for each find. */
const PICTURES: Record<FindId, number> = {
  apple: 0x60,
  gem: 0x51,
  heart: 0x50,
  pot: 0x40,
  pedlar: 0x80,
  genie: 0x53,
  life: 0x55,
  abu: 0xc8,
  flute: 0x09,
  scarab: 0x5f,
  lamp: 0xea,
  carpet: 0x82,
  spare: 0x60,
};

/** Where each stage ends, in the layout: the way out the code waits for, the thing or the foe that ends it. */
const ENDS: Record<number, [x: number, y: number]> = {
  0: [2416, 64],
  1: [4760, 200],
  3: [7104, 192],
  4: [2281, 190],
  5: [3296, 304],
  7: [10197, 300],
  9: [7086, 420],
  10: [3162, 960],
  11: [816, 752],
};

export interface Foe {
  name: string;
  /** Swings and apples it takes; null: that does nothing. */
  sword: number | null;
  apple: number | null;
  note: string;
}
const PARRY = "May parry your sword";
const KNIFE = "Strike the knife: it flies back";
const foe = (name: string, sword: number | null, apple: number | null, note = ""): Foe => ({ name, sword, apple, note });
const THIN = foe("Thin guard", 2, 2, PARRY);
const BIG = foe("Big guard", 2, 2, PARRY);
const ROUND = foe("Round guard", 1, 1, KNIFE);
const CHARMER = foe("Snake charmer", 1, 2);
const BAT = foe("Bat", 1, 2);
/** By kind. Guards parry with the blade out; on Practice one swing is enough for the thin and the big one. */
export const FOES: Record<number, Foe> = {
  0x10: THIN,
  0x19: THIN,
  0x63: THIN,
  0x11: BIG,
  0x1a: BIG,
  0x64: BIG,
  0x12: ROUND,
  0x1b: ROUND,
  0x65: ROUND,
  0x13: foe("Man in a basket", null, null, "Nothing hurts him"),
  0x14: foe("Knife juggler", 1, 2, KNIFE),
  0x16: CHARMER,
  0x26: CHARMER,
  0x1c: foe("Skeleton", 1, 2, "Bursts by itself: keep away"),
  0x23: BAT,
  0x24: BAT,
  0x25: foe("Bat", 1, 1),
  0x2f: foe("Flying turban", 1, 1),
  0x3c: foe("Statue", null, null, "Apples bounce off"),
  0x45: foe("Snake", 2, 3),
  0x46: foe("Parrot", 1, 1),
};
const GUARDS = new Set([THIN, BIG]);

export interface NearFoe extends Foe {
  /** Its picture's kind on the level's picture. */
  kind: number;
}
export interface Guardian {
  name: string;
  left: number;
  all: number;
  /** What the hits are: "apples", "blows" or both. */
  with: string;
  /** What comes after this one, or "". */
  after: string;
  how: string;
}
export interface LevelMap {
  key: string;
  width: number;
  height: number;
  /** Each thing: x, y of its middle in the level, then its find by place in FIND_IDS. */
  things: number[];
  /** Those not there yet, the same way, and the marks that call them up: x, y, find. */
  hidden: number[];
  calls: number[];
  /** Statues to hit in the cave. */
  statues: number[];
  /** Scarab halves still to find in the Desert. */
  halves: number;
  end: [number, number] | null;
  again: [number, number];
  x: number;
  y: number;
  view: [number, number];
}
export const FIND_IDS = Object.keys(PICTURES) as FindId[];
export const isSecret = (id: FindId): boolean => SECRET.has(id);

/** Where a frame's middle lies from its object's place, and its size. */
export interface Drawn {
  width: number;
  height: number;
  /** From the object's place to the picture's top-left. */
  left: number;
  top: number;
  /** One colour number (0 to 15) a pixel. */
  dots: Uint8Array;
}
/** A frame put together from its pieces, unmirrored; null where it does not read. */
export function frameDots(rom: Uint8Array, frame: number): Drawn | null {
  const tiles = frameTiles(rom, frame);
  if (!tiles.length) return null;
  const pieces: { x: number; y: number; wide: number; high: number; tile: number }[] = [];
  const count = u16(rom, frame) + 1;
  for (let k = 0, p = frame + 6, tile = 0; k < count; k++, p += 12) {
    const size = rom[u16(rom, p) + 6]!;
    pieces.push({ x: rom[p + 2]! - 128, y: rom[p + 3]! - 128, wide: ((size >> 2) & 3) + 1, high: (size & 3) + 1, tile });
    tile += u16(rom, p + 10);
  }
  const left = Math.min(...pieces.map((p) => p.x));
  const top = Math.min(...pieces.map((p) => p.y));
  const width = Math.max(...pieces.map((p) => p.x + p.wide * 8)) - left;
  const height = Math.max(...pieces.map((p) => p.y + p.high * 8)) - top;
  const dots = new Uint8Array(width * height);
  // The first piece stands in front.
  for (const p of pieces.reverse())
    for (let x = 0; x < p.wide * 8; x++)
      for (let y = 0; y < p.high * 8; y++) {
        const at = (p.tile + (x >> 3) * p.high + (y >> 3)) * 32 + (y & 7) * 4 + ((x & 7) >> 1);
        const dot = x & 1 ? tiles[at]! & 15 : tiles[at]! >> 4;
        if (dot) dots[(p.y - top + y) * width + p.x - left + x] = dot;
      }
  return { width, height, left, top, dots };
}

const known = new WeakMap<Uint8Array, Map<number, [number, number]>>();
/** From a kind's block to the middle of its picture. */
function middle(rom: Uint8Array, kind: number): [number, number] {
  let all = known.get(rom);
  if (!all) known.set(rom, (all = new Map()));
  let at = all.get(kind);
  if (!at) {
    const id = FINDS[kind] ?? HIDDEN[kind]?.[0];
    const art = kindArt(rom, id ? PICTURES[id] : kind);
    const drawn = art && frameDots(rom, art.frame);
    at = art && drawn ? [art.dx + drawn.left + (drawn.width >> 1), art.dy + drawn.top + (drawn.height >> 1)] : [0, 0];
    all.set(kind, at);
  }
  return at;
}

/** Every block that holds a thing or calls some up: its place, what waits there, and its mark. */
function* blocks(ram: Uint8Array, romLength: number): Generator<{ x: number; y: number; kind: number; mark: number }> {
  const layout = layoutOf(ram, romLength);
  if (!layout) return;
  const awake = new Map<number, number>();
  for (let at = SLOTS + SLOT, n = 1; n < 32; n++, at += SLOT)
    if (ram[at] && ram[at + 0x34]) awake.set(u16(ram, at + 0x32), ram[at + 0x34]!);
  const across = layout.stride >> 1;
  for (let n = 0, end = (across * layout.rows) >> 1; n < end; n++) {
    const block = u16(ram, n * 2) >> 1;
    if (!block || WAITING + block > 0xffff) continue;
    const kind = ram[WAITING + block] || awake.get(block) || 0;
    const mark = ram[WAITING - 1 + block]!;
    if (kind || CALLS[mark]) yield { x: (n % across) * 16, y: Math.floor(n / across) * 16, kind, mark };
  }
}

export const levelKey = (ram: Uint8Array): string => `stage ${ram[STAGE]}`;

export function levelMap(rom: Uint8Array, ram: Uint8Array): LevelMap | null {
  const layout = layoutOf(ram, rom.length);
  if (!layout) return null;
  const out: LevelMap = {
    key: levelKey(ram),
    width: layout.columns * 8,
    height: layout.rows * 8,
    things: [],
    hidden: [],
    calls: [],
    statues: [],
    halves: ram[STAGE] === 3 ? (ram[0xf177] ? 0 : 1) + (ram[0xf178] ? 0 : 1) : 0,
    end: ENDS[ram[STAGE]!] ?? null,
    again: [u16(ram, 0x7e0a) + u16(ram, 0x7e0e) - OFF_X, u16(ram, 0x7e0c) + u16(ram, 0x7e10) - OFF_Y],
    x: u16(ram, SLOTS + 2) - OFF_X,
    y: u16(ram, SLOTS + 4) - OFF_Y,
    view: [u16(ram, 0x7df6) + 16, u16(ram, 0x7df8) + 16],
  };
  const called = new Map<number, number[]>();
  for (const { x, y, kind, mark } of blocks(ram, rom.length)) {
    const calls = CALLS[mark];
    const hidden = HIDDEN[kind];
    if (calls && !ram[HIDDEN[calls]![1]]) {
      const at = called.get(calls);
      if (at) at.push(x + 8, y + 8);
      else called.set(calls, [x + 8, y + 8]);
    }
    if (kind >= 0x35 && kind <= 0x37 && !ram[0xf10e + kind - 0x35]) out.statues.push(x + 16, y);
    const id = hidden?.[0] ?? FINDS[kind];
    if (!id) continue;
    // The second half is made only once the first is found, the gold scarab once both are.
    if (id === "scarab" && kind !== (!ram[0xf177] ? 0x5f : !ram[0xf178] ? 0x41 : 0x42)) continue;
    const [dx, dy] = middle(rom, kind);
    (hidden && !ram[hidden[1]] ? out.hidden : out.things).push(x + dx, y + dy, FIND_IDS.indexOf(id));
  }
  // What no mark of this level calls up never comes.
  const comes = new Set([...called.keys()].map((kind) => FIND_IDS.indexOf(HIDDEN[kind]![0])));
  out.hidden = out.hidden.filter((_, i, all) => comes.has(all[i - (i % 3) + 2]!));
  // A mark is a row or a column of blocks: one sign in its middle, where there is still something to call up.
  for (const [kind, at] of called) {
    const id = FIND_IDS.indexOf(HIDDEN[kind]![0]);
    if (!out.hidden.some((v, i) => i % 3 === 2 && v === id)) continue;
    const mean = (from: number) => {
      const all = at.filter((_, i) => i % 2 === from);
      return Math.round(all.reduce((a, b) => a + b, 0) / all.length);
    };
    out.calls.push(mean(0), mean(1), id);
  }
  return out;
}

/** The foes on the console's picture or just beside it, nearest first, one line a sort. */
export function nearFoes(ram: Uint8Array): NearFoe[] {
  const [left, top, x] = [u16(ram, 0x7df6), u16(ram, 0x7df8), u16(ram, SLOTS + 2)];
  const seen: [number, NearFoe][] = [];
  for (let at = SLOTS + SLOT, n = 1; n < 32; n++, at += SLOT) {
    const kind = ram[at] ? ram[at + 0x34]! : 0;
    const what = FOES[kind];
    if (!what) continue;
    const [fx, fy] = [u16(ram, at + 2), u16(ram, at + 4)];
    if (fx < left - 64 || fx > left + 400 || fy < top + 240 || fy > top + 540) continue;
    const easy = ram[DIFFICULTY] === 0 && GUARDS.has(what);
    seen.push([Math.abs(fx - x), { ...what, sword: easy ? 1 : what.sword, kind }]);
  }
  seen.sort((a, b) => a[0] - b[0]);
  return seen.map((s) => s[1]).filter((f, i, all) => all.findIndex((g) => g.name === f.name && g.apple === f.apple) === i);
}

interface Fight {
  name: string;
  all: number;
  with: string;
  after?: string;
  how: string;
}
const BY_KIND: Record<number, Fight> = {
  0x28: {
    name: "Little swordsman",
    all: 11,
    with: "blows or apples",
    how: "Every hit counts, from the sword or an apple. Throw from a distance and stay out of reach of his blade.",
  },
  0x18: {
    name: "Chief guard",
    all: 10,
    with: "blows or apples",
    how: "He stands high up and throws knives. Every hit counts, and a knife you strike flies back.",
  },
};
const BY_TYPE: Record<number, Fight> = {
  0x04: {
    name: "Iago",
    all: 11,
    with: "apples",
    how: "The sword does nothing to him. Throw apples up at him and strike the turbans that come at you.",
  },
  0x12: {
    name: "Jafar",
    all: 11,
    with: "apples",
    after: "Then he turns into a snake: 21 apples more.",
    how: "Only apples hurt him. When you have none left, walk away and back: four new ones wait on each side of him.",
  },
  0x11: {
    name: "Jafar the snake",
    all: 21,
    with: "apples",
    how: "Only apples hurt him. Jump over the flames. When you have none left, walk away and back: four new ones wait on each side.",
  },
};
const GOLD: Fight = {
  name: "Golden statue",
  all: 10,
  with: "blows",
  how: "Apples bounce off. Strike it from in front. After each blow it sinks and comes up again, here or on the other pedestal.",
};
/** The guardian that is awake, or null. */
export function guardian(ram: Uint8Array): Guardian | null {
  const as = (f: Fight, left: number): Guardian => ({ after: "", ...f, left: Math.min(f.all, left) });
  let gold = false;
  for (let at = SLOTS + SLOT, n = 1; n < 32; n++, at += SLOT) {
    if (!ram[at]) continue;
    const kind = ram[at + 0x34]!;
    const fight = BY_KIND[kind] ?? (kind === 0 || kind === 0x4d ? BY_TYPE[ram[at]!] : undefined);
    if (fight) return as(fight, ram[at + 1]! + 1);
    if (kind === 0xf5 || kind === 0xf6) gold = true;
  }
  return gold && !ram[0xf112] ? as(GOLD, 10 - ram[0xf125]!) : null;
}

export interface Trade {
  gems: number;
  lives: number;
  wishes: number;
  /** Lives a used wish starts with at this difficulty. */
  again: number;
  tokens: number;
  /** The Genie's bonus is on the screen. */
  bonus: boolean;
}
export const PRICES = { life: 5, wish: 10 } as const;
/** What the pedlar and the Genie work with; null outside a game. */
export function trade(ram: Uint8Array): Trade | null {
  const bonus = u16(ram, GAME_STATE) === BONUS;
  const digit = (at: number) => ram[at]! - 0x30;
  const [gems, lives] = [digit(RAM.gems) * 10 + digit(RAM.gems + 1), digit(RAM.lives)];
  if ((!bonus && !LEVELS[u16(ram, RAM.state)]) || gems < 0 || gems > 99 || lives < 0 || lives > 9) return null;
  return { gems, lives, wishes: ram[RAM.continues]!, again: [5, 3, 2][ram[DIFFICULTY]!] ?? 3, tokens: ram[TOKENS]!, bonus };
}
export const inLevel = (ram: Uint8Array): boolean => aladdinView(ram).on;

/** Dark blue behind the level: the far background moves at a speed of its own and cannot be in a map. */
const BEHIND = 0x620;
/** Rows of cells under the level that hold the pictures. */
const SHELF = 11;
/** A picture on the shelf, in pixels of the level's picture. */
export type Sign = [x: number, y: number, width: number, height: number];

/** The level's picture, once a level, with the finds and foes that are in it on a shelf underneath. */
export function levelWatch(machine: Genesis, sink: WatchFeed): GameWatch {
  if (!knownCode(machine.rom)) return { afterFrame() {}, reset() {} };
  const vram = new Uint8Array(0x10000);
  const cram = new Uint16Array(64);
  const regs = new Uint8Array(32);
  let shelf = new Map<number, number>();
  let signs: Record<string, Sign> = {};
  let layout: Layout | null = null;
  const vdp = Object.create(machine.vdp, {
    vram: { get: () => vram },
    cram: {
      get: () => {
        cram.set(machine.vdp.cram);
        cram[0] = BEHIND;
        return cram;
      },
    },
    reg: {
      get: () => {
        regs.set(machine.vdp.reg);
        regs[7] = 0;
        return regs;
      },
    },
  });
  const seen = Object.create(machine, { vdp: { value: vdp } }) as Genesis;
  const feed: WatchFeed = Object.create(sink, {
    push: {
      value: (kind: string, fields: Record<string, string>, data?: ArrayLike<number>) =>
        sink.push(
          kind,
          kind === ART_MAP_EVENT ? { ...fields, signs: JSON.stringify(signs), rows: String(layout?.rows ?? 0) } : fields,
          data,
        ),
    },
  });
  /** Puts the pictures into tiles the level does not use, and notes where they stand on the shelf. */
  const fill = (): boolean => {
    const { rom, ram } = machine;
    layout = layoutOf(ram, rom.length);
    if (!layout) return false;
    vram.set(machine.vdp.vram);
    shelf = new Map();
    signs = {};
    const used = new Uint8Array(0x800);
    for (let y = 0; y < layout.rows; y++) for (let x = 0; x < layout.columns; x++) used[cellEntry(ram, rom, layout, x, y) & 0x7ff] = 1;
    used[0] = 1;
    const wanted = new Map<string, number>();
    for (const { kind } of blocks(ram, rom.length)) {
      const id = HIDDEN[kind]?.[0] ?? FINDS[kind];
      if (id) wanted.set(id, PICTURES[id]);
      const same = Object.entries(FOES).find(([, f]) => FOES[kind] && f.name === FOES[kind]!.name);
      if (same) wanted.set(FOES[kind]!.name, Number(same[0]));
    }
    let next = 1;
    let column = 0;
    for (const [name, kind] of wanted) {
      const art = kindArt(rom, kind);
      const drawn = art && frameDots(rom, art.frame);
      if (!drawn) continue;
      const [wide, high] = [Math.ceil(drawn.width / 8), Math.min(SHELF, Math.ceil(drawn.height / 8))];
      if (column + wide > layout.columns) break;
      let whole = true;
      for (let cy = 0; cy < high && whole; cy++)
        for (let cx = 0; cx < wide; cx++) {
          while (next < 0x800 && used[next]) next++;
          if (next >= 0x800) {
            whole = false;
            break;
          }
          for (let py = 0; py < 8; py++)
            for (let px = 0; px < 8; px += 2) {
              const dot = (x: number) => (x < drawn.width && cy * 8 + py < drawn.height ? drawn.dots[(cy * 8 + py) * drawn.width + x]! : 0);
              vram[next * 32 + py * 4 + (px >> 1)] = (dot(cx * 8 + px) << 4) | dot(cx * 8 + px + 1);
            }
          shelf.set(cy * 0x1000 + column + cx, (art!.attr & 0x6000) | next++);
        }
      if (!whole) break;
      signs[name] = [column * 8, layout.rows * 8, drawn.width, Math.min(high * 8, drawn.height)];
      column += wide;
    }
    return true;
  };
  return artMapWatch({
    areaSize: (rom, ram) => {
      const l = layoutOf(ram, rom.length);
      return l && [l.columns * 8, (l.rows + SHELF) * 8];
    },
    areaKey: (_rom, ram) => levelKey(ram),
    inPlay: ({ ram }) => freeLevel(machine) !== null && aladdinView(ram).on,
    prepare: fill,
    cell: (rom, ram, layer, x, y) => {
      if (layer || !layout) return 0;
      return y < layout.rows ? cellEntry(ram, rom, layout, x, y) : (shelf.get((y - layout.rows) * 0x1000 + x) ?? 0);
    },
  })(seen, feed);
}
