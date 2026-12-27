// What the second screen tells: the weapon in hand among all of them, the armour, the time, and, once the player has
// asked, what the next chest and the next pot hold and what the last fight asks for. Read from work RAM and the
// cartridge; the game's memory is never written.
import { u16, u32 } from "../shared/bytes.ts";
import type { Code } from "./code.ts";
import { HALF, PLAYER, STAGE } from "./map.ts";

const DOING = 0xf600;
/** 0 while the game plays by itself before the title. */
const PLAYED = 0xb044;
const TIME = 0xb048;
/** In the player's record: 1 bare, 2 armour, 3 gold armour; the same as 1 or 2 for the chest; the weapon; rounds finished. */
const ARMOUR = 0x12;
const GOLDEN = 0x11;
const WEAPON = 0x2c;
const ROUNDS = 0x3b;
/** Not 0 in Practice (a word; its first half is 0 from the second round on). */
const PRACTICE = 0xfec0;

export interface Weapon {
  name: string;
  /** What one hit takes, and how many can be under way. */
  harm: string;
  most: number;
  does: string;
}

/** By the game's own numbers. The harm is what a shot starts with, the count the test before one is thrown. */
export const WEAPONS: readonly Weapon[] = [
  { name: "Lance", harm: "1", most: 2, does: "Flies straight" },
  { name: "Dagger", harm: "1", most: 3, does: "Flies straight" },
  { name: "Torch", harm: "1", most: 2, does: "Drops and burns where it lands" },
  { name: "Sword", harm: "2", most: 1, does: "Cuts close in front" },
  { name: "Axe", harm: "1", most: 2, does: "Rises, goes through enemies" },
  { name: "Discus", harm: "1", most: 2, does: "Crouch: it follows the ground" },
  { name: "Psycho Cannon", harm: "3 to 1", most: 2, does: "Strongest up close" },
];
export const CANNON = 6;

export type Find = "magician" | "armour" | "gold armour" | "weapon" | "cannon";

/** The chest: what each holds in turn ($1962C), and which test each goes through ($195CA). */
const TURNS = 0x1962c;
const TESTS = 0x195ca;
const [FULL_TEST, GOLD_TEST, CANNON_TEST] = [0x10, 0x24, 0x30];

export interface Player {
  armour: number;
  golden: boolean;
  weapon: number;
  rounds: number;
  practice: boolean;
}

/** What chest number `turn` gives this player when it is opened: the game's own decision, step by step ($195A6). */
export function chestHolds(rom: Uint8Array, { moved }: Code, turn: number, p: Player): Find {
  let give = rom[TURNS + moved + turn];
  const test = u16(rom, TESTS + moved + turn * 2);
  const cannon = p.armour === 3 && p.rounds > 0 && p.weapon !== CANNON;
  if (test === CANNON_TEST) give = cannon ? 12 : give;
  else if (test === FULL_TEST && !p.practice && p.armour === 1) give = 0;
  else if ((test === FULL_TEST || test === GOLD_TEST) && p.golden) give = cannon ? 12 : 8;
  if (give === 0) return "magician";
  if (give === 4) return p.armour >= 2 ? "gold armour" : "armour";
  return give === 8 ? "weapon" : "cannon";
}

/** The next chest's number since the stage or its second half began. The game counts to 8 at most. */
const TURN = 0xec6e;
const CHESTS = 8;
/** The pool the chests are in, and the handlers of a hidden chest and of one that has come up. */
const POOL = 0x8000;
const POOL_SIZE = 40;
const RECORD = 0x80;
const CHEST = 0x1c;
const HIDDEN = 0x1977c;
const RISEN = 0x193ea;

/** The chest that stands nearest, or the next hidden one: its number, or null while none is near. */
export function nextChest(ram: Uint8Array, { moved }: Code): { turn: number; here: boolean } | null {
  const x = u16(ram, u16(ram, PLAYER + 2));
  let hidden = false;
  let here = -1;
  let nearest = 0x10000;
  for (let i = 0; i < POOL_SIZE; i++) {
    const at = POOL + i * RECORD;
    if (!(ram[at + 8] & 1) || ram[at + 0xa] !== CHEST) continue;
    const handler = u32(ram, at + 0x34) & 0xffffff;
    // 0 while a chest comes up, 2 while it stands, more once it is open.
    if (handler === HIDDEN + moved) hidden ||= ram[at + 0x40] === 0;
    else if (handler === RISEN + moved && ram[at + 0x40] <= 2 && Math.abs(u16(ram, at) - x) < nearest) {
      nearest = Math.abs(u16(ram, at) - x);
      here = u16(ram, at + 0x46);
    }
  }
  if (here >= 0) return here < CHESTS ? { turn: here, here: true } : null;
  const turn = u16(ram, TURN);
  return hidden && turn < CHESTS ? { turn, here: false } : null;
}

/** Which weapon comes out is chance: a list of 16 by stage and weapon in hand, never the one that came last. */
const DROPS = 0x1aaf4;
const LAST = 0xec54;
/** The two weapons that come most often, by the game's own list. */
export function likely(rom: Uint8Array, ram: Uint8Array, { moved }: Code): string[] {
  const player = u16(ram, PLAYER + 2);
  const stage = ram[player + STAGE];
  if (stage > 4) return [];
  const weapon = ram[player + WEAPON];
  const lists = DROPS + moved + u16(rom, DROPS + moved + stage * 2);
  const list = lists + u16(rom, lists + weapon * 2);
  const times = new Array<number>(CANNON).fill(0);
  for (let i = 0; i < 16; i++) {
    let at = i;
    for (let n = 0; n < 16 && rom[list + at] === ram[LAST]; n++) at = (at + 1) & 15;
    if (rom[list + at] < CANNON) times[rom[list + at]]++;
  }
  return times
    .map((n, i) => ({ n, i }))
    .sort((a, b) => b.n - a.n)
    .slice(0, 2)
    .map(({ i }) => WEAPONS[i].name);
}

/** What the next pot an enemy carries will hold: three counters, asked in this order ($1A65C). */
const POTS = 0xe4ee;
const SECOND_PLAYER = 0xb046;
export function nextPot(ram: Uint8Array): string {
  const at = POTS + (ram[SECOND_PLAYER] ? 0x20 : 0);
  if (ram[at + 0x16] === 1) return "an extra life";
  if (ram[at + 0x14] === 1) return "500 points";
  return ram[at + 0x12] === 1 ? "a weapon" : "200 points";
}

export interface Status {
  /** Stage 0 to 5, and which half of it. */
  stage: number;
  half: number;
  weapon: number;
  /** 0 or 1 bare, 2 armour, 3 gold armour. */
  armour: number;
  time: string;
  chest: { here: boolean; find: Find; likely: string[] } | null;
  pot: string;
}

export function status(rom: Uint8Array, ram: Uint8Array, code: Code): Status | null {
  const player = u16(ram, PLAYER + 2);
  if ((ram[DOING] & 0x1c) !== 0xc || !ram[PLAYED] || (player !== 0xb200 && player !== 0xb260)) return null;
  const weapon = ram[player + WEAPON];
  // 0 for a moment while a life is lost.
  const armour = ram[player + ARMOUR];
  if (weapon > CANNON || armour > 3) return null;
  const now: Player = {
    armour,
    golden: ram[player + GOLDEN] !== 1,
    weapon,
    rounds: ram[player + ROUNDS],
    practice: u16(ram, PRACTICE) !== 0,
  };
  const chest = nextChest(ram, code);
  const find = chest && chestHolds(rom, code, chest.turn, now);
  return {
    stage: ram[player + STAGE],
    half: ram[player + HALF],
    weapon,
    armour,
    time: `${ram[TIME] & 15}:${ram[TIME + 1].toString(16).padStart(2, "0")}`,
    chest: chest && find ? { here: chest.here, find, likely: find === "weapon" ? likely(rom, ram, code) : [] } : null,
    pot: nextPot(ram),
  };
}
