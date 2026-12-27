// Where the game keeps things, in work RAM (the cartridge reaches them from $FF8000), and its lists of cars and parts.
import { u16, u32 } from "../shared/bytes.ts";
import type { Car, Season } from "./figures.ts";

/** Which picture the interrupt draws; 0 while one is being put up. */
export const SCREEN = 0xc256;
export const PARTS_SHOP = 4;
export const CAR_SHOP = 6;
export const GARAGE = 10;
export const RACE_SCREENS: readonly number[] = [0x1a, 0x1c, 0x1e, 0x20];
/** The number of the track in the race. */
export const TRACK = 0xd326;
/** A race the game plays by itself behind its title. */
export const DEMO = 0xb908;
/** 1 or 2 players. */
export const PLAYERS = 0xcece;
export const PLANET = 0xb95e;
export const DIVISION = 0xb95f;
export const RACES_RUN = 0xb960;
export const LEAGUE = 0xb90f;
/** Vs. mode: every part is free there. */
export const VERSUS = 0xb9d1;

/** The player whose turn it is in a shop. */
export const BUYER = 0xb937;
/** A byte for each player. */
export const SCORE = 0xb962;
export const HERO = 0xb8fa;
export const CAR = 0xb8fe;
export const COLOUR = 0xb900;
const ENGINE = 0xd0ca;
const TYRES = 0xd0ce;
const ARMOUR = 0xd0d2;
const SHOCKS = 0xd0d6;
/** Four bytes of money for each player, the figures as they are read. */
const MONEY = 0xd0da;
/** Charges bought: four bytes (a player each) for every kind of weapon. */
const CHARGES = 0xd132;
/** Charges left on this lap, the same way. */
const LEFT = 0xd152;

/** The place of the pointer in either shop. */
const POINTED = 0xd31f;
/** The buyer's money in either shop. */
const PURSE = 0xd322;
/** The three cars on show and which of them is pointed at (doubled). */
const ON_SHOW = 0xd0c6;
const SHOWN = 0xb980;
/** The colour chosen for it. */
export const PAINT = 0xd0f2;

export const NO_CAR = 8;
export const CARS = ["Battle Trak", "Havac", "Dirt Devil", "Marauder", "Air Blade"];
export const PLANETS = ["Chem VI", "Drakonis", "Bogmire", "New Mojave", "NHO", "Inferno"];
/** The rival of each planet, then the two who drive everywhere. */
export const RIVAL_NAMES = ["Viper", "Grinder", "Ragewortt", "Roadkill", "Butcher", "J.B. Slash", "Shred", "Rip"];
export const HERO_NAMES = ["Snake", "Cyberhawk", "Ivanzypher", "Katarina", "Jake", "Tarquinn", "Olaf"];

export interface Weapon {
  name: string;
  short: string;
  /** Its place in the lists of charges. */
  kind: number;
  /** What one hit takes off the armour; 0 for what does not hit. */
  damage: number;
  /** What one charge gives, where that is more than one. */
  each?: number;
  verb: string;
}
/** In the shop's order ($1C80 says where each keeps its charges). */
export const WEAPONS: Weapon[] = [
  { name: "K.O. Scatterpack", short: "Scatter", kind: 5, damage: 1, verb: "Scatterpacks" },
  { name: "Sundog Beam", short: "Sundog", kind: 4, damage: 1, verb: "Beams" },
  { name: "Rogue Missile", short: "Missile", kind: 3, damage: 3, verb: "Missiles" },
  { name: "VK Plasma Rifle", short: "Plasma", kind: 1, damage: 2, verb: "Shots" },
  { name: "BF’s Slipsauce", short: "Slipsauce", kind: 2, damage: 0, each: 2, verb: "Slicks" },
  { name: "Bear Claw Mine", short: "Mines", kind: 0, damage: 2, verb: "Mines" },
  { name: "Locust Jump Jets", short: "Jump jets", kind: 7, damage: 0, verb: "Jumps" },
  { name: "Lightning Nitro", short: "Nitro", kind: 6, damage: 0, verb: "Boosts" },
];
/** The most charges of one weapon. */
export const MOST_CHARGES = 7;

/** The weapons each car carries: front, rear, boost ($54A0). */
const FITTED = 0x54a0;
export function weaponsOf(rom: Uint8Array, car: number): Weapon[] {
  if (car >= CARS.length) return [];
  return [rom[FITTED + car], rom[FITTED + 5 + car], 6 + rom[FITTED + 10 + car]].map((i) => WEAPONS[i]);
}

/** Figures written so that they read as numbers (binary-coded decimal). */
export function decimal(value: number): number {
  let out = 0;
  for (let shift = 28; shift >= 0; shift -= 4) out = out * 10 + ((value >>> shift) & 15);
  return out;
}

export const players = (ram: Uint8Array): number => (ram[PLAYERS] === 2 ? 2 : 1);
export const money = (ram: Uint8Array, player: number): number => decimal(u32(ram, MONEY + player * 4));
export const purse = (ram: Uint8Array): number => decimal(u32(ram, PURSE));
export const bought = (ram: Uint8Array, weapon: Weapon, player: number): number => ram[CHARGES + weapon.kind * 4 + player];
export const left = (ram: Uint8Array, weapon: Weapon, player: number): number => ram[LEFT + weapon.kind * 4 + player];

export const carOf = (ram: Uint8Array, player: number): Car => ({
  type: ram[CAR + player],
  engine: ram[ENGINE + player] & 3,
  armour: ram[ARMOUR + player] & 3,
  tyres: ram[TYRES + player] & 3,
  shocks: ram[SHOCKS + player] & 3,
});

export const seasonOf = (ram: Uint8Array): Season => ({
  planet: Math.min(5, ram[PLANET]),
  division: ram[DIVISION] & 1,
  league: Math.min(2, ram[LEAGUE]),
  players: players(ram),
});

/** Where each car's list of parts begins, and the lists: every place of the pointer, no part at the way out ($8194). */
const PART_LISTS = 0x82be;
const PART_LIST = 0x83a8;
/** The part pointed at: the four kinds, then front, rear and boost; null at the way out. */
export function partPointed(rom: Uint8Array, ram: Uint8Array, car: number): number | null {
  const part = rom[PART_LIST + rom[PART_LISTS + car] + ram[POINTED]];
  return part < 7 ? part : null;
}

/** Prices of the next level of each part, in the shop's order: four kinds of three levels, then a charge of each weapon. */
const PART_PRICES = 0x83e2;
const WEAPON_PRICES = 0x8412;
const CAR_PRICES = 0x5520;
export const partPrice = (rom: Uint8Array, part: number, level: number): number => decimal(u32(rom, PART_PRICES + (part * 3 + level) * 4));
export const weaponPrice = (rom: Uint8Array, weapon: number): number => decimal(u32(rom, WEAPON_PRICES + weapon * 4));
/** The three cars on show: which one is pointed at, what it is and what it costs. */
export function carOnShow(rom: Uint8Array, ram: Uint8Array): { type: number; price: number } | null {
  const place = ram[SHOWN] >> 1;
  const type = ram[ON_SHOW + place];
  if (place > 2 || type >= CARS.length) return null;
  return { type, price: decimal(u32(rom, CAR_PRICES + place * 24 + Math.min(5, ram[PLANET]) * 4)) };
}

/** Points that open the next division ($1C6C, in hundreds; for two players six bytes on) and races in a season ($17F8). */
export const need = (rom: Uint8Array, season: Season): number => rom[0x1c6c + (season.players === 2 ? 6 : 0) + season.planet] * 100;
export const races = (rom: Uint8Array, season: Season): number => rom[0x17f8 + season.planet];
/** What the first three bring: money by planet ($9CCC), and the points the game adds beside it ($9612, $962C, $9650). */
export const PLACE_POINTS = [400, 200, 100];
export const prize = (rom: Uint8Array, planet: number, place: number): number => decimal(u32(rom, 0x9ccc + place * 28 + planet * 4));

/** The parts of the cartridge the tables above were read from, as they stand in the US and the European one. */
const SAMPLES: [number, number[]][] = [
  [0x7eac, [0x52, 0x2c, 0x39, 0x9b, 0x43, 0xec, 0x50, 0xca]],
  [0x54a0, [2, 1, 3, 3, 2, 0, 0, 4, 4, 5, 1, 1, 0, 0, 1]],
  [0x83e2, [0, 4, 0, 0, 0, 7, 0, 0, 0, 0x11, 0, 0]],
  [0x1c6c, [14, 20, 29, 32, 32, 32, 10, 16, 25, 28, 28, 28]],
  [0x9612, [0x43, 0xec, 0x39, 0x62, 0x58, 0x31]],
];
export const knownLayout = (rom: Uint8Array): boolean => SAMPLES.every(([at, bytes]) => bytes.every((b, i) => rom[at + i] === b));

export const screen = (ram: Uint8Array): number => u16(ram, SCREEN);
