// What the second-screen pages know of a round: Ristar himself, the round's ground and everything placed in it, the
// bonus stages, their treasures, and a guardian's strength. All of it from work RAM; nothing is written.
//
// Found by reading the US/Europe cartridge's own code and checked on the running game. A placed thing: kind times four,
// flags, picture, x, y, then eight bytes of its own (what is in it), 26 bytes in all; $C200 keeps four bytes of state
// for each, $FFFF once it is taken.
import type { Genesis } from "../../machine/src/genesis.ts";
import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import { artMapWatch, bytesToBase64 } from "../shared/artmap.ts";
import { u16 } from "../shared/bytes.ts";
import { FRONT, word } from "./map.ts";

const MODE = 0xea00,
  STEP = 0xea02,
  ROUND = 0xe57d,
  PLACED = 0x9002,
  PLACED_BYTES = 26,
  STATE = 0xc200,
  PLAYER = 0xc000,
  HEALTH = 0xc038,
  LIVES = 0xe578,
  SCORE = 0xe574,
  NEXT_LIFE = 0xe570,
  LEVEL = 0xfe02,
  CONTINUES = 0xfe3b,
  /** A byte for each round: bit 0, the treasure of its bonus stage. */
  TREASURES = 0xfe16,
  /** A byte for the first two rounds of each planet: a bit for each hidden find. */
  FINDS = 0xfe2c,
  /** 0: A and C jump, B grabs; 1: the other way round. */
  BUTTONS = 0xfe01,
  /** Seconds and hundredths, two words each: the best time in each bonus stage. */
  BEST = 0xfecc,
  /** Not zero once a bonus stage has been entered in this round: its handle is gone. */
  BONUS_USED = 0xe5bd,
  SECONDS = 0xe62c,
  FIGHT = 0xe5b8,
  OBJECTS = 0xc600,
  OBJECT_BYTES = 80,
  OBJECT_COUNT = 83;
/** Round 6-2 is made of rooms with numbers of their own, from here to the first of the twelve bonus stages. */
const ROOMS_6_2 = 21,
  ROUND_6_2 = 16,
  BONUS = 0x28,
  SLIDE_ROUND = 12,
  SLIDE = 0xff2e;

const CHEST = 0xb4,
  STAR_HANDLE = 0x100,
  WAY_OUT = 0x154,
  FIND = 0x3b0,
  BONUS_HANDLE = 0x64c,
  TREASURE = 0x658;

export const PLANETS = ["Flora", "Undertow", "Scorch", "Sonata", "Freon", "Automaton", "Castle Greedy"] as const;
const long = (ram: Uint8Array, at: number): number => word(ram, at) * 0x10000 + word(ram, at + 2);

/** 0 to 11: a bonus stage or the round it belongs to, two to a planet. */
const roundOfBonus = (n: number): number => (n >> 1) * 3 + (n & 1);
export const roundName = (round: number): string => `${Math.floor(round / 3) + 1}-${(round % 3) + 1}`;
export const bonusName = (n: number): string => roundName(roundOfBonus(n));

export interface Place {
  key: string;
  /** From 0: 1-1, 1-2, 1-3, 2-1. */
  round: number;
  /** The bonus stage he is in, or null. */
  bonus: number | null;
  title: string;
}
/** The round being played, or null: menus, the demo, the card before a round. */
export function place(ram: Uint8Array): Place | null {
  const step = word(ram, STEP);
  const number = ram[ROUND]!;
  if (word(ram, MODE) !== 0x0c || (step !== 5 && step !== 0x10)) return null;
  if (number >= BONUS + 12) return null;
  const bonus = number >= BONUS ? number - BONUS : null;
  const round = bonus !== null ? roundOfBonus(bonus) : number >= ROOMS_6_2 ? ROUND_6_2 : number;
  const planet = PLANETS[Math.floor(round / 3)]!;
  // The slide that opens 5-1 is a map of its own.
  const slide = number === SLIDE_ROUND && ram[SLIDE] !== 0 ? " slide" : "";
  return {
    key: `round ${number}${slide}`,
    round,
    bonus,
    title: bonus !== null ? `Bonus stage ${roundName(round)}` : `${planet} ${roundName(round)}`,
  };
}

export interface Self {
  health: number;
  lives: number;
  score: number;
  /** Points still wanted for the next life, or null where the game gives none (its hardest level). */
  toLife: number | null;
  continues: number;
}
export const self = (ram: Uint8Array): Self => ({
  health: Math.min(4, ram[HEALTH]!),
  lives: ram[LIVES]!,
  score: long(ram, SCORE),
  toLife: ram[LEVEL] === 2 || ram[0xfe04]! & 0x40 || ram[LIVES]! >= 99 ? null : Math.max(0, long(ram, NEXT_LIFE) - long(ram, SCORE)),
  continues: ram[CONTINUES]!,
});

/** For each bonus stage the time to beat for a Continue, then the time for 100000 points: seconds, then hundredths. */
const TIMES = 0x101fa,
  TIMES_POINTS = 0x1022a,
  /** The places the game itself shows before a bonus stage begins, from the start to the treasure. */
  TOUR = 0x1029c;
export interface Prizes {
  life: number;
  points: number;
  tour: number[];
}
/** What the cartridge says of the twelve bonus stages; null for a build that keeps it elsewhere. */
export function prizes(rom: Uint8Array): Prizes[] | null {
  if (u16(rom, TIMES) !== 8 || u16(rom, TIMES + 4) !== 12 || u16(rom, TIMES_POINTS) !== 3) return null;
  return Array.from({ length: 12 }, (_, n) => {
    const tour: number[] = [];
    for (let at = TOUR + u16(rom, TOUR + n * 2); u16(rom, at) < 0x8000 && tour.length < 24; at += 4)
      tour.push(u16(rom, at), u16(rom, at + 2));
    return { life: u16(rom, TIMES + n * 4), points: u16(rom, TIMES_POINTS + n * 4) + rom[TIMES_POINTS + n * 4 + 2]! / 100, tour };
  });
}
export const swapped = (ram: Uint8Array): boolean => ram[BUTTONS] === 1;
export interface Treasures {
  had: boolean[];
  /** The best time in seconds where the treasure is had. */
  best: (number | null)[];
  /** Hidden finds taken in this round, of six, or null where there are none. */
  finds: number | null;
}
export function treasures(ram: Uint8Array, at: Place): Treasures {
  const had = Array.from({ length: 12 }, (_, n) => (ram[TREASURES + roundOfBonus(n)]! & 1) !== 0);
  const bits = ram[FINDS + Math.floor(at.round / 3) * 2 + (at.round % 3)]! & 63;
  return {
    had,
    best: had.map((yes, n) => (yes ? word(ram, BEST + n * 4) + ram[BEST + n * 4 + 2]! / 100 : null)),
    finds: at.round < 18 && at.round % 3 < 2 ? [0, 1, 2, 3, 4, 5].filter((b) => bits & (1 << b)).length : null,
  };
}
/** Time left in a bonus stage, in whole seconds; null before the clock runs. */
export function timeLeft(ram: Uint8Array): number | null {
  const left = word(ram, SECONDS);
  return left > 0 && left <= 60 ? left : null;
}

/** What a chest or a hidden spot holds. */
export type Holds = "life" | "points" | "star" | "all" | "statue" | "maybe";
const IN_CHEST: Record<number, Holds> = { 1: "life", 2: "points", 7: "statue", 8: "star", 9: "all" };
/** By the game's level: Normal, Hard and Super, whose spots mostly hold a foe ($500AE). */
const IN_SPOT: readonly (readonly Holds[])[] = [
  ["points", "star", "life", "maybe", "all"],
  ["points", "star", "life", "maybe", "star"],
  ["maybe", "maybe", "maybe", "maybe", "maybe"],
];
export type MarkKind = "end" | "handle" | "chest" | "bonus" | "find" | "treasure";
export interface Mark {
  x: number;
  y: number;
  kind: MarkKind;
  holds?: Holds;
  /** Points in a chest of them. */
  points?: number;
}
/** What gives something away: shown once asked for. */
export const secret = (m: Mark): boolean => m.kind === "bonus" || m.kind === "find";

export function marks(ram: Uint8Array): Mark[] {
  const out: Mark[] = [];
  for (let n = 0, at = PLACED; n < 200 && word(ram, at); n++, at += PLACED_BYTES) {
    const kind = word(ram, at) & 0x7ffc;
    const spot = { x: word(ram, at + 4), y: word(ram, at + 6) };
    const taken = word(ram, STATE + n * 4) === 0xffff;
    if (kind === WAY_OUT) out.push({ ...spot, kind: "end" });
    else if (kind === STAR_HANDLE) out.push({ ...spot, kind: "handle" });
    else if (kind === TREASURE) out.push({ ...spot, kind: "treasure" });
    else if (kind === BONUS_HANDLE && !ram[BONUS_USED]) out.push({ ...spot, kind: "bonus" });
    else if (kind === CHEST && !taken && IN_CHEST[ram[at + 3]!]) {
      const holds = IN_CHEST[ram[at + 3]!]!;
      out.push({ ...spot, kind: "chest", holds, ...(holds === "points" ? { points: ram[at + 8]! * 100 } : {}) });
    } else if (kind === FIND && !taken) {
      const which = word(ram, at + 8);
      out.push({ ...spot, kind: "find", holds: IN_SPOT[Math.min(2, ram[LEVEL]!)]![which] ?? "maybe" });
    }
  }
  return out;
}

/** A chunk of the ground: 256 pixels a side. The plan has 64 to a row and eight rows. */
export const CHUNK = 256;
const PLAN = 0xa400,
  ACROSS = 64,
  DOWN = 8;
/** The chunks' picture: 8 by 8 of them, then a row with a chest, a life, a gem and a star. */
export const ATLAS = CHUNK * 8;
const SIGN_ROW = 32;
/** Where a sign lies in that picture: x, y, side. */
export const SIGN_AT = { chest: [0, ATLAS, 32], life: [32, ATLAS, 16], points: [48, ATLAS, 16], star: [64, ATLAS, 16] } as const;
/** First of each sign's tiles, with the display's colours; a sprite's tiles run downwards first. */
const SIGN_TILES = [
  [0, 0x4592, 4],
  [4, 0x4052, 2],
  [6, 0x407c, 2],
  [8, 0x406c, 2],
] as const;
/** Dark blue behind the ground: the far layer moves at a speed of its own and cannot be in a map. */
const BEHIND = 0x420;

export function atlasCell(ram: Uint8Array, x: number, y: number): number {
  if (y >= ATLAS / 8) {
    const row = y - ATLAS / 8;
    const sign = SIGN_TILES.find(([from, , side]) => x >= from && x < from + side && row < side);
    return sign ? 0x8000 | (sign[1] + (x - sign[0]) * sign[2] + row) : 0;
  }
  const at = ((y >> 5) * 8 + (x >> 5)) * 512 + ((y >> 1) & 15) * 32 + ((x >> 1) & 15) * 2;
  // Past the chunks lie the plan and the far layer's own.
  if (at >= PLAN) return 0;
  const block = word(ram, at);
  const [fx, fy] = [(block >> 10) & 1, (block >> 11) & 1];
  const cell = word(ram, word(ram, FRONT + 0x1a) + (block & 0x1ff) * 8 + (((y & 1) ^ fy) << 2) + (((x & 1) ^ fx) << 1));
  return cell ^ (fx << 11) ^ (fy << 12);
}

/** Makes the chunks' picture once for each round, in the round's colours. */
export function roundWatch(machine: Genesis, sink: WatchFeed): GameWatch {
  const cram = new Uint16Array(64);
  const regs = new Uint8Array(32);
  const vdp = Object.create(machine.vdp, {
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
  return artMapWatch({
    areaSize: () => [ATLAS, ATLAS + SIGN_ROW],
    areaKey: (_rom, ram) => place(ram)?.key ?? "",
    inPlay: ({ ram }) => place(ram) !== null,
    cell: (_rom, ram, layer, x, y) => (layer ? 0 : atlasCell(ram, x, y)),
    // The rooms of 6-2 follow each other within the round: a new plan says that the next one is there.
    layoutStamp: (_rom, ram) => ram.subarray(PLAN, PLAN + ACROSS * DOWN).reduce((sum, id, i) => (sum * 31 + id + (id ? i : 0)) | 0, 0),
    // The display's own line holds still where water, lava and lights cycle.
    settleSum: (colours) => colours.subarray(34, 40).reduce((a, b) => a + b, 0),
  })(Object.create(machine, { vdp: { value: vdp } }) as Genesis, sink);
}

export interface RoundMap {
  key: string;
  /** The round's part of the plan, in pixels. */
  top: number;
  width: number;
  height: number;
  /** Chunks: eight rows of 64, as base64. */
  chunks: string;
  marks: Mark[];
  x: number;
  y: number;
  view: { x: number; y: number };
}
const signed = (v: number): number => (v << 16) >> 16;
export function roundMap(ram: Uint8Array, at: Place): RoundMap {
  const chunks = ram.slice(PLAN, PLAN + ACROSS * DOWN);
  let [columns, first, rows] = [1, DOWN, 1];
  for (let i = 0; i < chunks.length; i++) {
    if (!chunks[i]) continue;
    columns = Math.max(columns, (i % ACROSS) + 1);
    first = Math.min(first, Math.floor(i / ACROSS));
    rows = Math.floor(i / ACROSS) + 1;
  }
  const top = first === DOWN ? 0 : first * CHUNK;
  return {
    key: at.key,
    top,
    width: columns * CHUNK,
    height: rows * CHUNK - top,
    chunks: bytesToBase64(chunks),
    marks: marks(ram),
    x: signed(word(ram, PLAYER + 0x20)),
    y: signed(word(ram, PLAYER + 0x24)),
    view: { x: signed(word(ram, FRONT + 0x20)), y: signed(word(ram, FRONT + 0x24)) },
  };
}

export interface Guardian {
  name: string;
  left: number;
  all: number;
  how: string;
}
/** By kind of object: the blows left stand at +$36, one off for each that counts. */
const GUARDIANS: Record<number, [name: string, all: number, how: string]> = {
  0x510: ["Riho", 3, "He rides on the elder’s back. Grab up at him from below until he is off it. Keep clear of what he drops."],
  0x5b8: [
    "Ohsat",
    5,
    "He rams at you. Grab him at the opening after a charge. When he strikes a wall, stones fall. Each time he goes down, water runs out.",
  ],
  0x90: ["Adahan", 6, "Grab him as he comes down to land. The ground opens and you fall together: strike him before his claws reach you."],
  0x550: ["Awaueck", 8, "Grab him while he sits and sings. Keep clear of his notes, his dives and what falls from the ceiling."],
  0x408: [
    "Itamor",
    5,
    "The small one brings a hot dish. Take it and throw it into Itamor’s open mouth. His breath freezes you. Weakened, he can be knocked back.",
  ],
  0x590: ["Uranim", 40, "Stay close and grab him again and again: close by, his shots miss you. Later a claw comes: make it strike him."],
  0x5d8: ["Inonis", 5, "Most of the time his shield holds. Grab him when he rises out of his seat or comes down to mend the eye."],
  0x570: ["Greedy", 10, "Grab him as he appears. When his black hole pulls, grab a small foe and hold on until it closes."],
};
/** The guardian under way: the game sets a mark of its own when the fight begins. */
export function guardian(ram: Uint8Array): Guardian | null {
  if (ram[FIGHT] !== 1) return null;
  for (let n = 0, at = OBJECTS; n < OBJECT_COUNT; n++, at += OBJECT_BYTES) {
    const known = GUARDIANS[word(ram, at) & 0x7ffc];
    const left = ram[at + 0x36]!;
    if (known && left <= known[1]) return { name: known[0], left, all: known[1], how: known[2] };
  }
  return null;
}
