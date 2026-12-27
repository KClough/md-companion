// What each weapon does to which dinosaur. Every dinosaur keeps a strength of its own, and its own routine takes off what
// a hit is worth; the figures are from those routines in the cartridge. At nothing left it sleeps or gives way.
import { pixels } from "./map.ts";
import { AT_X, AT_Y, CAMERA_X, CAMERA_Y, COUNTS, THING_COUNT, THING_SIZE, THINGS, u16 } from "./memory.ts";

/** The weapons in the game's own order. It shows them as pictures only, so the names are ours. */
export const WEAPON_NAMES = ["Light darts", "Strong darts", "Stun gun", "Gas", "Flash", "Rockets", "Blast"] as const;
export const STUN_GUN = 3;
/** What the stun gun takes for a full charge, and for half of one. */
const FULL = 5;
const HALF = 3;

/** A hit in strength; what stops it at once, whatever is left; what only stuns; what does nothing. */
type Hit = number | "stops" | "stuns" | "nothing";

export interface Dinosaur {
  name: string;
  /** The kind of thing it is in the game: the high byte of its first word. */
  kind: number;
  /** Strength at the start, as far as it has to come down. */
  strength: number;
  /** By weapon from 1: the stun gun with a full charge, then with half of one, and with a short press. */
  hits: readonly [light: Hit, strong: Hit, full: Hit, gas: Hit, flash: Hit, rocket: Hit, blast: Hit, half: Hit, short: Hit];
}

export const DINOSAURS: readonly Dinosaur[] = [
  // $22A58: 3 points for darts, gas and blasts, 50 for rockets, and a rocket takes 60.
  { name: "Raptor", kind: 2, strength: 3, hits: [1, 3, "stops", 3, "stuns", "stops", 3, "stuns", "stuns"] },
  // $1C5D6C: anything will do.
  { name: "Compy", kind: 3, strength: 1, hits: ["stops", "stops", "stops", "stops", "stuns", "stops", "stops", "stops", "stops"] },
  // $1C6C22 and $1C6BF0: points are added up, and from 2 on it sleeps, the longer the more there are.
  { name: "Spitter", kind: 4, strength: 2, hits: [1, 3, 5, 10, "stuns", 50, 50, 3, 1] },
  // $1C1516: whatever is stronger than a light dart or a short bolt turns it back at once.
  { name: "T-Rex", kind: 5, strength: 15, hits: [1, "stops", "stops", "stops", "stops", "stops", "stops", "stops", 3] },
  // $1D408A, its body, from behind; gas and flash count on its head ($1D3F56).
  { name: "Trike", kind: 6, strength: 4, hits: [1, 3, 10, 10, "stuns", 10, 10, 5, 3] },
  // $292A2: it comes down at any hit but a flash.
  { name: "Flyer", kind: 7, strength: 1, hits: ["stops", "stops", "stops", "stops", "nothing", "stops", "stops", "stops", "stops"] },
  // $3982A: 15 points, and it gives way at 5.
  { name: "Brachio", kind: 8, strength: 10, hits: [1, 3, 10, 3, "nothing", 10, "nothing", 5, 3] },
];

/** The stun gun's charge that what is left allows. */
export type Charge = "full" | "half" | "short";
export const charge = (left: number): Charge => (left >= FULL ? "full" : left >= HALF ? "half" : "short");

/** How many of a weapon stop it, or what one does instead. */
export function needed(d: Dinosaur, weapon: number, strength: number, by: Charge = "full"): number | "stuns" | "nothing" {
  const at = weapon !== STUN_GUN || by === "full" ? weapon - 1 : by === "half" ? 7 : 8;
  const hit = d.hits[at];
  if (hit === "stops") return 1;
  return typeof hit === "number" ? Math.max(1, Math.ceil(strength / hit)) : hit;
}

export interface Near {
  /** Strength it has left. */
  strength: number;
  /** Down: asleep, or giving way. */
  down: boolean;
}

/** In a thing: the marks and the place of its own record, or its strength where it has none; and in the record. */
const OWN = 0x14;
const DOWN = 0x10;

function strengthOf(ram: Uint8Array, thing: number, kind: number): Near {
  const own = u16(ram, thing + OWN + 2);
  const signed = (v: number): number => (v << 24) >> 24;
  if (kind === 2) return { strength: signed(ram[own + 0x14]), down: (ram[thing + OWN] & DOWN) !== 0 };
  if (kind === 4) return { strength: 2 - ram[own + 0x14], down: ram[own + 0x14] >= 2 };
  if (kind === 5) return { strength: signed(ram[thing + 0x15]), down: signed(ram[thing + 0x15]) <= 0 };
  if (kind === 8) return { strength: signed(ram[thing + 0x15]) - 5, down: signed(ram[thing + 0x15]) <= 5 };
  if (kind === 6) return { strength: signed(ram[own + 0x13]), down: signed(ram[own + 0x13]) <= 0 };
  return { strength: 1, down: false };
}

/** By dinosaur: the nearest one in the console's picture, or null. */
export function nearby(ram: Uint8Array): (Near | null)[] {
  const x = pixels(ram, THINGS + AT_X);
  const y = pixels(ram, THINGS + AT_Y);
  const best = DINOSAURS.map(() => ({ away: Infinity, near: null as Near | null }));
  for (let i = 1, at = THINGS + THING_SIZE; i < THING_COUNT; i++, at += THING_SIZE) {
    const n = DINOSAURS.findIndex((d) => u16(ram, at) === d.kind << 8);
    if (n < 0) continue;
    // Two are made of two things, told apart by how many tiles they take: a triceratops counts strength in its body, a
    // brachiosaurus in its head.
    if (ram[at] === 6 && ram[at + 0x24] < 40) continue;
    if (ram[at] === 8 && ram[at + 0x24] > 60) continue;
    const [tx, ty] = [pixels(ram, at + AT_X), pixels(ram, at + AT_Y)];
    const sx = tx - u16(ram, CAMERA_X);
    const sy = ty - u16(ram, CAMERA_Y);
    if (sx < -40 || sx > 360 || sy < -20 || sy > 264) continue;
    const away = Math.abs(tx - x) + Math.abs(ty - y);
    if (away < best[n].away) best[n] = { away, near: strengthOf(ram, at, ram[at]) };
  }
  return best.map((b) => b.near);
}

export const counts = (ram: Uint8Array): number[] => WEAPON_NAMES.map((_, i) => ram[COUNTS + 1 + i]);
