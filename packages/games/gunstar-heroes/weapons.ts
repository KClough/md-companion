// The four weapons and the ten pairs they make: what one hit takes, how often each lands, how it flies, what the one on
// the ground would make of the two in hand, and the button that switches between them. Read from work RAM and the
// cartridge, never written.
import { buttonMask } from "../../machine/src/genesis.ts";
import { u16 } from "../shared/bytes.ts";
import { ACTIVE, playing, SCENE } from "./wideview.ts";

export const FORCE = 1,
  LIGHTNING = 2,
  CHASER = 3,
  FIRE = 4;
export const NAMES = ["", "Force", "Lightning", "Chaser", "Fire"];
/** As the marks in the top strip are coloured. */
export const COLOURS = [0, 0xe8663c, 0x5aa0ff, 0x6fe03c, 0xffb02e];

const FIRST = 0xa46e;
const SECOND = 0xa470;
const FIRING = 0xa472;
/** 0 Easy to 6 Expert. */
const DIFFICULTY = 0xa20a;
/** Which button has which use, as set on the options screen: the switch of weapons, the shot. */
const SWITCH_BUTTON = 0xff20;
const SHOT_BUTTON = 0xff22;
/** The room before the first stage: what the cursor is on there (8 a weapon, 4 the way of shooting), and that way. */
const ROOM = 0x20;
const ROOM_STEP = 0xa286;
const CURSOR = 0xa4c8;
const FIXED = 0xa4ca;
/** Everything but the players and their shots, and the first of the four weapons that lie about. */
const THINGS = 0xc800;
const THINGS_END = 0xe000;
const THING_SIZE = 0x60;
const LYING = 0x58;

export interface Shot {
  /** The one or two weapons, the lower number first. */
  of: readonly number[];
  /** Four words in the cartridge, by difficulty: what one hit takes. */
  harm: number;
  /** Hits a second on something as wide as a guardian that stands still, counted on the running game: near, and most of a screen away. */
  near: number;
  far: number;
  /** Pixels ahead of the player, whether it turns to an enemy, and whether walls let it through. */
  reach: number;
  seeks: boolean;
  walls: boolean;
  does: string;
}
export const SHOTS: readonly Shot[] = [
  {
    of: [1],
    harm: 0x19ea2,
    near: 40,
    far: 40,
    reach: 320,
    seeks: false,
    walls: false,
    does: "Fast shots straight ahead, across the whole screen.",
  },
  {
    of: [2],
    harm: 0x19f06,
    near: 21,
    far: 21,
    reach: 320,
    seeks: false,
    walls: true,
    does: "A beam that goes through walls and through everyone in its way.",
  },
  {
    of: [3],
    harm: 0x19ea2,
    near: 40,
    far: 23,
    reach: 320,
    seeks: true,
    walls: false,
    does: "Each shot finds an enemy by itself. Far away fewer land.",
  },
  {
    of: [4],
    harm: 0x19f54,
    near: 60,
    far: 0,
    reach: 115,
    seeks: false,
    walls: false,
    does: "A flame a third of the screen long. It burns all it touches, but stops at walls.",
  },
  {
    of: [1, 1],
    harm: 0x19ea2,
    near: 58,
    far: 46,
    reach: 320,
    seeks: false,
    walls: false,
    does: "Twice the shots, big ones that spread a little.",
  },
  {
    of: [1, 2],
    harm: 0x19f06,
    near: 32,
    far: 29,
    reach: 320,
    seeks: false,
    walls: true,
    does: "A long beam that goes through walls and through everyone in its way.",
  },
  {
    of: [1, 3],
    harm: 0x19eca,
    near: 60,
    far: 60,
    reach: 320,
    seeks: true,
    walls: false,
    does: "Big shots that turn to an enemy as they leave. Weak hits, but nearly all land.",
  },
  {
    of: [1, 4],
    harm: 0x1a038,
    near: 41,
    far: 41,
    reach: 320,
    seeks: false,
    walls: false,
    does: "A ball that bursts where it hits, or where you let go of fire.",
  },
  {
    of: [2, 2],
    harm: 0x19f06,
    near: 52,
    far: 50,
    reach: 320,
    seeks: false,
    walls: true,
    does: "Twice the beam. It goes through walls and through everyone in its way.",
  },
  {
    of: [2, 3],
    harm: 0x19ef2,
    near: 60,
    far: 60,
    reach: 320,
    seeks: true,
    walls: true,
    does: "It hunts one enemy through walls and stays on it. You are free to dodge.",
  },
  {
    of: [2, 4],
    harm: 0x19ede,
    near: 60,
    far: 0,
    reach: 100,
    seeks: false,
    walls: true,
    does: "The hardest of all, but only a third of the screen long. It goes through walls.",
  },
  {
    of: [3, 3],
    harm: 0x19eb6,
    near: 39,
    far: 40,
    reach: 320,
    seeks: true,
    walls: false,
    does: "Each shot finds an enemy by itself, near or far.",
  },
  {
    of: [3, 4],
    harm: 0x1a098,
    near: 17,
    far: 14,
    reach: 320,
    seeks: true,
    walls: false,
    does: "A ball of fire you steer with the directions. Leave them alone and it seeks.",
  },
  {
    of: [4, 4],
    harm: 0x19fd2,
    near: 60,
    far: 0,
    reach: 170,
    seeks: false,
    walls: false,
    does: "A flame half the screen long. It burns all it touches, but stops at walls.",
  },
];
export const indexOf = (a: number, b = 0): number => {
  const of = [a, b].filter(Boolean).sort((x, y) => x - y);
  return SHOTS.findIndex((s) => s.of.length === of.length && s.of.every((w, i) => w === of[i]));
};
export const nameOf = (shot: number): string => SHOTS[shot].of.map((w) => NAMES[w]).join(" + ");

/** The code every figure here was read from: the choice of a shot and the loop that lets shots hit. */
export const knownShots = (rom: Uint8Array): boolean =>
  u16(rom, 0x177ec) === 0x102d && u16(rom, 0xb5fc) === 0x996c && u16(rom, 0x19e9a) === 0x3b7b && u16(rom, 0x18a24) === 0x0828;

export interface Figure {
  hit: number;
  hits: number;
  /** What it takes in a second near by, and most of a screen away; to the nearest ten. */
  near: number;
  far: number;
}
/** What one shot does at a difficulty, 0 to 3. The words of the longer tables stand eight to a difficulty, the burst's four. */
export function figure(rom: Uint8Array, shot: number, level: number): Figure {
  const s = SHOTS[shot];
  const step = s.harm === 0x19f54 || s.harm === 0x19fd2 || s.harm === 0x1a098 ? 16 : s.harm === 0x1a038 ? 8 : 2;
  const hit = u16(rom, s.harm + level * step);
  const ten = (n: number): number => Math.round((hit * n) / 10) * 10;
  return { hit, hits: s.near, near: ten(s.near), far: ten(s.far) };
}

export interface Hand {
  first: number;
  second: number;
  /** Bit 0 the first fires, bit 1 the second. */
  firing: number;
}
export const shotOf = (h: Hand): number => indexOf(h.firing & 1 ? h.first : 0, h.firing & 2 ? h.second : 0);

/** The two in hand after picking up `weapon`, and what is left behind ($F8A4). */
export function take(h: Hand, weapon: number): { hand: Hand; left: number } {
  if (h.firing === 1) return { hand: { ...h, first: weapon }, left: h.first };
  if (h.firing === 2) return { hand: { ...h, second: weapon }, left: h.second };
  // With both firing the new one goes first, the first moves over and the second is lost.
  return { hand: { first: weapon, second: h.first, firing: h.firing }, left: h.second };
}

const BUTTONS: Record<number, "A" | "B" | "C"> = { 4: "B", 5: "C", 6: "A" };
export interface Arms {
  hand: Hand;
  /** 0 Easy to 3 Expert. */
  level: number;
  /** A weapon lying in the picture, the nearest; 0 for none. */
  lies: number;
  /** The buttons as they are set. */
  switchButton: string;
  shotButton: string;
  /** Before the first stage: which of the two choices the cursor is on, and the way of shooting. */
  room: { choosing: "way" | "weapon" | "end"; fixed: boolean } | null;
}
export function arms(ram: Uint8Array): Arms | null {
  const room = u16(ram, SCENE) === ROOM && u16(ram, ROOM_STEP) === 4;
  if (!(ram[ACTIVE] & 1) || (!room && !playing(ram))) return null;
  const hand = { first: u16(ram, FIRST) / 4, second: u16(ram, SECOND) / 4, firing: ram[FIRING] & 3 };
  if (![hand.first, hand.second].every((w) => Number.isInteger(w) && w <= FIRE)) return null;
  const cursor = u16(ram, CURSOR);
  let lies = 0;
  let near = 1e9;
  if (!room)
    for (let at = THINGS; at < THINGS_END; at += THING_SIZE) {
      const kind = (u16(ram, at) - LYING) / 4 + 1;
      if (!Number.isInteger(kind) || kind < FORCE || kind > FIRE) continue;
      const [x, y] = [u16(ram, at + 0x10) - 128, u16(ram, at + 0x14) - 128];
      const far = Math.hypot(x + 128 - u16(ram, 0xa410), y + 128 - u16(ram, 0xa414));
      if (x < 0 || x >= 320 || y < 0 || y >= 224 || far >= near) continue;
      near = far;
      lies = kind;
    }
  return {
    hand,
    level: Math.min(3, u16(ram, DIFFICULTY) >> 1),
    lies,
    switchButton: BUTTONS[ram[SWITCH_BUTTON]] ?? "A",
    shotButton: BUTTONS[ram[SHOT_BUTTON]] ?? "B",
    room: room ? { choosing: cursor === 8 ? "weapon" : cursor === 4 ? "way" : "end", fixed: u16(ram, FIXED) !== 0 } : null,
  };
}

/** Presses the game's own switch button until the wanted weapons fire, or gives up after a second and a half. */
export class Switch {
  private wanted = 0;
  private frames = 0;
  ask(firing: number): void {
    this.wanted = firing & 3;
    this.frames = 0;
  }
  press(ram: Uint8Array): number {
    if (!this.wanted) return 0;
    const now = playing(ram) && ram[ACTIVE] & 1 && u16(ram, FIRST) && u16(ram, SECOND) ? ram[FIRING] & 3 : this.wanted;
    if (now === this.wanted || ++this.frames > 90) {
      this.wanted = 0;
      return 0;
    }
    // Down for three pictures, up for five, so that each press is one of its own.
    return this.frames % 8 < 3 ? buttonMask(BUTTONS[ram[SWITCH_BUTTON]] ?? "A") : 0;
  }
}
