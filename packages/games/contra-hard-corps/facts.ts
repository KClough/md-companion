// Contra: Hard Corps: the cartridges, where the game keeps what the pages show, and its own figures. Pure, looks only.
// The figures and the addresses in the cartridge are the US build's.
import type { GameIdentity } from "../../machine/src/game.ts";
import { identifyCartridge } from "../identify.ts";
import type { CartridgeFacts } from "../identify.ts";
import { u16 } from "../shared/bytes.ts";

/**
 * Verified US cartridge image: 2,097,152 bytes, header serial "GM T-95106-00", region "UJ",
 * valid header checksum $2E7C, no save memory.
 */
export const FACTS: CartridgeFacts = {
  title: "Contra: Hard Corps",
  productCodes: ["T-95106"],
  romSize: 0x200000,
  verified: {
    "68EA84146105BDA91F6056932FF4FB42AA3EB4A7": { version: "US", crc32: "C579F45E" },
    "69D905751FFA6A921586767263E45DDEB73333C2": { version: "Europe (Probotector)", crc32: "BC597D48" },
  },
};
export const identify = (rom: Uint8Array): GameIdentity => identifyCartridge(FACTS, rom);

/** Confirmed work-RAM offsets (68000 $FFxxxx minus $FF0000) for the verified US build. */
export const RAM = {
  camX: 0xa164,
  camY: 0xa166,
  camXMax: 0xa172,
  camYMax: 0xa176,
  p1Obj: 0xd700,
  p1X: 0xd706,
  p1Y: 0xd70a,
  p1Invincibility: 0xd758,
  p2Obj: 0xd780,
  p2X: 0xd786,
  p2Y: 0xd78a,
  p2Invincibility: 0xd7d8,
  p1Lives: 0xfa0c,
  p1HitPoints: 0xfa0d,
  p1Weapons: 0xfa0e,
  /** Bombs held, the number under the fifth box. */
  p1Bombs: 0xfa11,
  /** Most hit points (3): the pip count of the Life bar Tweak. */
  p1MaxHitPoints: 0xfa12,
  p1Character: 0xfa15,
  p2Lives: 0xfa2c,
  p2HitPoints: 0xfa2d,
  p2Weapons: 0xfa2e,
  p2Bombs: 0xfa31,
  p2MaxHitPoints: 0xfa32,
  p2Character: 0xfa35,
  stage: 0xfa48,
  /** Continues left plus one: 6 at the start in the US build (5 in Probotector), one less as each continue screen opens. */
  continuesWord: 0xfa44,
  /** The starting-lives setting (3), copied into a player's lives at the start; not the continues. */
  startingLives: 0xfa52,
} as const;

/** The game's main step, a word every change of scene sets (ROM $69E): $0D is play, $0A the choice of a hero. */
export const GAME_STEP = 0xa002;
/** 1 while a demo plays, 2 as it ends, 0 in a game. */
export const DEMO = 0xa008;
/** Bits 0 and 1: which players are in the game. */
export const PLAYERS = 0xa081;
/** 3 while a player chooses a hero for a new life after the last one was lost; one byte a player. */
export const CHOOSES = 0xfa16;

export interface Weapon {
  name: string;
  does: string;
  /** Its place in the game's table of harm; for the one weapon whose harm its own code sets, `at` says where. */
  shot: number;
  at?: number;
  /**
   * Harm a second with fire held, one player and two: close to a big enemy, and a third of the screen away. Measured
   * on the running game, since beams and flames hit on every turn and shots wait for one another.
   */
  one: readonly [number, number];
  two: readonly [number, number];
}
export interface Hero {
  name: string;
  size: string;
  moves: string;
  /** By the game's own number: the gun of the start, then boxes A to D. */
  weapons: readonly Weapon[];
}
const START: Weapon = { name: "Machine gun", does: "15 shots a second", shot: 1, one: [149, 149], two: [119, 119] };
export const HEROES: readonly Hero[] = [
  {
    name: "Ray",
    size: "Normal",
    moves: "One jump",
    weapons: [
      START,
      { name: "Vulcan laser", does: "15 shots a second", shot: 0x07, one: [180, 178], two: [150, 148] },
      { name: "Crash gun", does: "Bursts, 6 a second", shot: 0x06, one: [156, 171], two: [104, 114] },
      { name: "Spread gun", does: "5 at once in a fan", shot: 0x05, one: [321, 188], two: [229, 135] },
      { name: "Homing gun", does: "Finds the enemy itself", shot: 0x08, one: [75, 74], two: [45, 44] },
    ],
  },
  {
    name: "Sheena",
    size: "Normal",
    moves: "One jump",
    weapons: [
      START,
      { name: "Genocide vulcan", does: "15 shots a second", shot: 0x1e, one: [180, 178], two: [150, 148] },
      { name: "Shower crash", does: "Bursts, 6 a second", shot: 0x1f, one: [173, 170], two: [115, 113] },
      { name: "Break laser", does: "A steady beam", shot: 0x20, one: [281, 218], two: [187, 145] },
      { name: "Axe laser", does: "Many blades in a fan", shot: 0x21, one: [96, 72], two: [48, 36] },
    ],
  },
  {
    name: "Fang",
    size: "Taller and wider",
    moves: "One jump",
    weapons: [
      START,
      { name: "Beast shooter", does: "40 shots a second", shot: 0x0b, one: [240, 238], two: [160, 159] },
      { name: "Power punch", does: "Strong, short reach", shot: 0x0c, one: [295, 84], two: [177, 50] },
      { name: "Flame thrower", does: "A steady flame", shot: 0x0d, one: [180, 178], two: [60, 59] },
      { name: "Psychic blaster", does: "Hold 1.5 seconds, let go", shot: 0x0e, one: [300, 165], two: [200, 110] },
    ],
  },
  {
    name: "Browny",
    size: "Half as high",
    moves: "Jumps twice, hovers",
    weapons: [
      START,
      { name: "Victory laser", does: "Goes through enemies", shot: 0x10, one: [180, 179], two: [120, 119] },
      { name: "Gemini scatter", does: "7 big shots a second", shot: 0x11, one: [165, 163], two: [143, 141] },
      { name: "Electric yo-yo", does: "Strong, short reach", shot: 0x12, one: [343, 23], two: [268, 18] },
      { name: "Shield chaser", does: "6 balls fly around you", shot: 0x14, at: 0x4a3b, one: [15, 0], two: [15, 0] },
    ],
  },
];
/** The bomb: harm on one big target, one player and two. */
export const BOMB = { slot: 5, shot: 0x15, one: 750, two: 640 } as const;

/** Probotector's code is the same at another place: the routine that changes the weapon, as both have it. */
const CHANGES = [0xcbc6, 0xce94];
export const knownCode = (rom: Uint8Array): boolean =>
  CHANGES.some((at) => u16(rom, at) === 0x0202 && u16(rom, at + 2) === 7 && u16(rom, at + 8) === 0x0801 && u16(rom, at + 10) === 6);

/** What one hit takes, by shot: the table for one player, and the weaker one for two. */
const HARM = 0x5342;
const HARM_TWO = 0x5364;
export const hitOf = (rom: Uint8Array, w: Pick<Weapon, "shot" | "at">, both: boolean): number =>
  rom[w.at ?? (both ? HARM_TWO : HARM) + w.shot];

/** The game's list of moving things. */
const THINGS = 0xb000;
const THINGS_END = 0xd700;
const THING_SIZE = 0x80;
/** A thing's place in the picture, 128 more than on the screen. */
const X = 6;
const Y = 0x0a;
const onScreen = (ram: Uint8Array, at: number, edge: number): boolean => {
  const [x, y] = [((u16(ram, at + X) - 128) << 16) >> 16, ((u16(ram, at + Y) - 128) << 16) >> 16];
  return x > -edge && x < 320 + edge && y > -edge && y < 224 + edge;
};

/** The five kinds of flying case, A to D and the bomb, and what lies there once one is shot open: its word at $40 is 1 to 5. */
const FIRST_CASE = 0x1d;
const LIES = 0x0c;
const KIND = 0x40;

/**
 * The enemies that keep a strength of their own from 300 up, by the thing's number: what they start with. Each one's own code
 * sets it at $36, takes the harm of a hit from it and ends the enemy at 0. The game says no names.
 */
const GUARDIANS: ReadonlyMap<number, number> = new Map([
  [0x081, 300],
  [0x08c, 2250],
  [0x08e, 750],
  [0x08f, 2250],
  [0x091, 2250],
  [0x095, 2250],
  [0x097, 1050],
  [0x09a, 750],
  [0x09c, 2400],
  [0x0ab, 600],
  [0x0ac, 900],
  [0x0ad, 1200],
  [0x0b5, 450],
  [0x0b6, 450],
  [0x0b7, 2100],
  [0x0bf, 1500],
  [0x0e5, 3000],
  [0x0f1, 2500],
  [0x0f8, 450],
  [0x0f9, 750],
  [0x101, 1500],
  [0x107, 800],
  [0x108, 1000],
  [0x109, 1200],
  [0x112, 350],
  [0x116, 1800],
  [0x131, 800],
  [0x144, 3000],
  [0x286, 1000],
  [0x28a, 1000],
  [0x293, 1024],
  [0x295, 1000],
  [0x296, 800],
  [0x29e, 600],
  [0x2a1, 800],
  [0x3a5, 640],
  [0x3ad, 640],
  [0x3b2, 768],
  [0x3b7, 640],
]);
const STRENGTH = 0x36;

export interface Guardian {
  left: number;
  full: number;
}
/** What is in the picture now: the weapons that can be picked up, by slot, and the strong enemies, the strongest first. */
export function inPicture(ram: Uint8Array): { cases: number[]; guardians: Guardian[] } {
  const cases = new Set<number>();
  const guardians: Guardian[] = [];
  for (let at = THINGS; at < THINGS_END; at += THING_SIZE) {
    const id = u16(ram, at);
    if (!id) continue;
    const slot = id === LIES ? u16(ram, at + KIND) : id - FIRST_CASE + 1;
    if (slot >= 1 && slot <= 5 && onScreen(ram, at, 0)) cases.add(slot);
    const full = GUARDIANS.get(id);
    const left = u16(ram, at + STRENGTH);
    if (full && left > 0 && left <= full && onScreen(ram, at, 64)) guardians.push({ left, full });
  }
  return { cases: [...cases].sort(), guardians: guardians.sort((a, b) => b.full - a.full || b.left - a.left).slice(0, 3) };
}

/** The parts of the game, for the page of its ways. */
export type Part = "city" | "highway" | "research" | "junkyard" | "arena" | "jungle" | "nest" | "station" | "train" | "base";
const PARTS: readonly [Part, readonly number[]][] = [
  ["city", [0x30, 0x0c, 0x0d, 0x0e, 0x0f, 0x10]],
  ["highway", [0x11, 0x12, 0x44]],
  ["research", [0x13, 0x14]],
  ["junkyard", [0x31, 0x01, 0x02, 0x2d, 0x03, 0x04, 0x05]],
  ["arena", [0x2c, 0x41, 0x42]],
  ["jungle", [0x32, 0x06, 0x07, 0x09, 0x0a, 0x0b, 0x08]],
  ["nest", [0x20, 0x21, 0x22, 0x23, 0x24, 0x25, 0x3b, 0x3c, 0x3d]],
  ["station", [0x26, 0x27, 0x28, 0x29, 0x2a, 0x2b, 0x3e, 0x3f, 0x40]],
  ["train", [0x15, 0x16, 0x17, 0x18, 0x2e, 0x45, 0x46, 0x2f, 0x35, 0x36]],
  ["base", [0x33, 0x19, 0x1a, 0x1b, 0x1c, 0x1d, 0x1e, 0x1f, 0x37, 0x38, 0x39, 0x3a, 0x43, 0x34]],
];
/** Bit 0: the research centre was chosen, not the highway. It is set as that part begins. */
const CHOSEN = 0xa088;
export interface Way {
  part: Part;
  /** The first choice, once it is made. */
  first: "highway" | "research" | null;
}
export function wayOf(ram: Uint8Array): Way | null {
  const part = PARTS.find(([, stages]) => stages.includes(ram[RAM.stage]))?.[0];
  if (!part) return null;
  return { part, first: part === "city" ? null : ram[CHOSEN] & 1 ? "research" : "highway" };
}
