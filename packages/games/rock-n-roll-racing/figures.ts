// What a car, its parts and its driver are worth in the race, from the cartridge's own tables, and what the computer's
// cars get against them. Every figure is worked out the way the game does it at the start of a race ($DF00, $72F2 and
// $DFEA in the US cartridge); the names beside them say what the race then does with each.
import { s8, u32 } from "../shared/bytes.ts";

/** Per car, five bytes each: top speed, acceleration, grip, cornering, jumping. Then four for a part's levels, then the planets. */
const START = [
  0x28, 0x2a, 0x24, 0x24, 0x26, 0xc0, 0xd0, 0xa0, 0xa0, 0xb0, 0xd0, 0xd8, 0xc0, 0xc0, 0xc8, 4, 5, 2, 2, 2, 0x30, 0x38, 0x20, 0x20, 0x28,
];
const ENGINE_TOP = 0x19;
const ENGINE_ACCELERATION = 0x1d;
const TYRES_GRIP = 0x21;
const TYRES_CORNERING = 0x25;
const SHOCKS_JUMPING = 0x29;
const PLANET_GRIP = 0x2d;
/** Pointers to the computer's tables: rookie, veteran, warrior, division A and B of each; then the same for two players. */
const RIVALS = 0x3a;
/** Seven figures, each six bytes of a floor, six of a ceiling and six added: a byte for each planet. */
const RIVAL_FIGURE = 18;

/** What a driver brings ($732E): top speed, acceleration, jumping and cornering, seven bytes each. */
const DRIVERS = 0x732e;
export const HEROES = 7;

const cache = new WeakMap<Uint8Array, number>();
/** Where the table of cars lies, or -1 in a cartridge whose tables are not these. */
export function carTable(rom: Uint8Array): number {
  let at = cache.get(rom);
  if (at !== undefined) return at;
  at = -1;
  for (let i = 0xc000; i < 0x12000; i++) {
    if (rom[i] === START[0] && START.every((value, k) => rom[i + k] === value)) {
      at = i;
      break;
    }
  }
  cache.set(rom, at);
  return at;
}

export interface Car {
  /** 0 Battle Trak, 1 Havac, 2 Dirt Devil, 3 Marauder, 4 Air Blade. */
  type: number;
  engine: number;
  armour: number;
  tyres: number;
  shocks: number;
}
export interface Figures {
  /** The most speed the race lets the car reach. */
  top: number;
  /** In 256 steps the car gathers speed (or brakes) in this many. */
  acceleration: number;
  /** In 256 steps the wheels bite in this many. */
  grip: number;
  /** How much of a slide each bite takes away. */
  cornering: number;
  /** The hardest landing that does not bounce the car and cost it a quarter of its speed. */
  jumping: number;
  /** Points of damage until it blows up. */
  armour: number;
}
export const FIGURES = ["top", "acceleration", "cornering", "grip", "jumping", "armour"] as const;

const armourOf = (level: number): number => 6 + 2 * level;

export function figures(rom: Uint8Array, car: Car, hero: number, planet: number): Figures {
  const at = carTable(rom);
  const base = (figure: number) => rom[at + figure * 5 + car.type];
  const driver = (figure: number) => (hero < HEROES ? rom[DRIVERS + figure * HEROES + hero] : 0);
  return {
    top: base(0) + rom[at + ENGINE_TOP + car.engine] + driver(0),
    acceleration: base(1) + rom[at + ENGINE_ACCELERATION + car.engine] + driver(1),
    grip: base(2) + rom[at + TYRES_GRIP + car.tyres] + s8(rom, at + PLANET_GRIP + planet),
    cornering: base(3) + rom[at + TYRES_CORNERING + car.tyres] + driver(3),
    jumping: base(4) + rom[at + SHOCKS_JUMPING + car.shocks] + driver(2),
    armour: armourOf(car.armour),
  };
}

export interface Season {
  planet: number;
  /** 0 division A, 1 division B. */
  division: number;
  /** 0 rookie, 1 veteran, 2 warrior. */
  league: number;
  players: number;
}
export interface Rivals extends Figures {
  /** Charges of each weapon they start every lap with. */
  charges: number;
}

/**
 * The computer's cars take the player's own figures, no lower than a floor and no higher than a ceiling, and a fixed
 * step up or down from there ($E100). With two players the lower of the two counts.
 */
export function rivals(rom: Uint8Array, season: Season, mine: readonly Figures[], armour: readonly number[]): Rivals {
  const table = u32(rom, carTable(rom) + RIVALS + (season.players === 2 ? 24 : 0) + (season.league * 2 + season.division) * 4);
  const one = (figure: number, value: number): number => {
    const at = table + figure * RIVAL_FIGURE + season.planet;
    return Math.min(Math.max(value, rom[at]), rom[at + 6]) + s8(rom, at + 12);
  };
  const least = (of: (figures: Figures) => number) => Math.min(...mine.map(of));
  return {
    armour: armourOf(one(0, Math.min(...armour))),
    top: one(
      1,
      least((f) => f.top),
    ),
    acceleration: one(
      2,
      least((f) => f.acceleration),
    ),
    grip: one(
      3,
      least((f) => f.grip),
    ),
    cornering: one(
      4,
      least((f) => f.cornering),
    ),
    jumping: one(
      5,
      least((f) => f.jumping),
    ),
    charges: one(6, 0),
  };
}
