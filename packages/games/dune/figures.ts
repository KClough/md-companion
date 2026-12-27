// What Dune's units and buildings do for their price, from the cartridge's own records, and what
// beats what. Pure: Node and the browser.
//
// Records (the pointers at $6C5BC and $6B954; the fields before +$34 are the same for both):
//   +$10 armour, +$16 price, +$18 build time in half seconds. Units: +$38 flags (bit 10: fires
//   twice), +$3E how it moves (0 foot, 1 tracks, 2 harvester, 3 wheels, 4 air), +$42 speed,
//   +$50 reload, +$52 reach in squares, +$54 harm. Buildings: +$38 credits it holds, +$3A power
//   (below 0: power it makes).
//
// Read from the game's code and measured in the running game:
//   - a gun waits twice its reload ($44BF2), and a gun that fires twice 5 more between the two;
//     about 16 of these steps a second pass on a busy battlefield. Under half its armour it fires
//     once ($449D4).
//   - a ground unit moves an eighth of a square a step at most ($7A of its record), so on sand a
//     Trike, a Raider Trike and a Quad are equally fast: 2 squares a second.
//   - rockets scatter and halve their harm a quarter of a square off ($A9FE): on one vehicle a
//     Launcher took 39 a shot from four squares, 23 from seven, 13 from nine. A Sonic Tank's wave
//     hits three or four times at 22 near by, once at its full reach.
//   - turrets keep their figures in code ($CEF0-$CFDC): 20 a shot, or a rocket of 30 from three
//     squares on. Their reach and rate are measured.

import { u16, u32 } from "../shared/bytes.ts";
import { STRUCTURE_TABLE, UNIT_TABLE } from "./build.ts";
import type { Catalogue } from "./build.ts";

export interface Fighter {
  name: string;
  armour: number;
  /** What a shot usually takes, 0 for no gun; near by, where `scatters`. */
  harm: number;
  /** Takes less from far off. */
  scatters?: boolean;
  /** Fires two shots a time while over half its armour is left. */
  twin: boolean;
  /** Steps between two times it fires, 16 a second. */
  reload: number;
  /** Squares. */
  reach: number;
  /** Squares it drives over sand in ten seconds; 0 for a turret and for what flies. */
  speed: number;
}

export interface UnitFigures extends Fighter {
  type: number;
  price: number;
  /** Seconds to build in an undamaged factory. */
  build: number;
  /** Plain words: what the table does not say. */
  words: string;
}

export interface BuildingFigures {
  type: number;
  name: string;
  price: number;
  armour: number;
  build: number;
  /** Power it uses, or below 0 the power it makes. */
  power: number;
  /** Credits it holds. */
  store: number;
  words: string;
}

export interface Figures {
  units: UnitFigures[];
  buildings: BuildingFigures[];
}

/** Steps of the game's fire clock in a second, as measured on Atreides mission 5. */
const STEPS = 16;
/** The ground's worth of speed on sand by the way a unit moves ($6CCB6, the first row). */
const SAND_SPEEDS = 0x6ccb6;

const HARVESTER_LOAD = 700;

const FOOT = "On foot: takes a building under a quarter of its strength. Tracks run it over.";
const TWICE = "Fires twice until half its life is gone.";
const UNIT_WORDS: Record<number, string> = {
  0: "Flies your harvesters to the spice and back by itself.",
  1: "Flies and attacks by itself.",
  2: FOOT,
  3: FOOT,
  4: FOOT,
  5: FOOT,
  7: "Rockets scatter: 112 when one lands on the spot, most fall beside it. About 39 a shot near by, 13 from 9 squares. Outreaches both turrets.",
  8: "No harm: its gas turns a vehicle to your side for a while.",
  9: "",
  10: "Outreaches the gun turret.",
  11: "Slow. Outreaches the gun turret.",
  12: "Its wave hits three times or more near by, 22 each, but once at its full reach. Outreaches both turrets.",
  13: `${TWICE} As fast as a Quad.`,
  14: `${TWICE} As fast as a Quad.`,
  15: TWICE,
  16: `No gun. A full load brings ${HARVESTER_LOAD} credits.`,
  17: "Unfolds into a second construction yard.",
};

const BUILDING_WORDS: Record<number, string> = {
  0: "Floor for one square. On bare rock a building starts at half strength.",
  1: "Floor for four squares. On bare rock a building starts at half strength.",
  2: "Gives your house its special weapon, free, again and again.",
  3: "Builds light vehicles. Upgrades turn it into the factory for tanks.",
  4: "Builds tanks. Upgrades add stronger ones.",
  5: "Builds Carryalls, which fly your harvesters.",
  7: "Trains Troopers.",
  9: "Makes 100 power. Damaged it makes less.",
  10: "Trains Soldiers.",
  11: "Buys vehicles that a ship brings.",
  12: "Turns spice into credits. Comes with a harvester.",
  13: "Mends vehicles that drive in.",
  14: "Keeps vehicles out.",
  17: "Room for 1000 more credits.",
  18: "Shows the map while you have enough power.",
};

/** The two turrets as fighters, by building type. */
export const TURRETS: Record<number, Omit<Fighter, "name" | "armour">> = {
  15: { harm: 20, twin: false, reload: 20, reach: 4, speed: 0 },
  16: { harm: 30, twin: false, reload: 32, reach: 7, speed: 0 },
};

/** What a shot of this unit usually takes: its record's harm but for those whose shots do not land whole. */
function usualHarm(type: number, harm: number): number {
  // A 'Thopter's small rockets lose a quarter ($44AE6).
  return type === 7 ? Math.round(harm * 0.35) : type === 12 ? (harm >> 2) * 3 : type === 1 ? harm - (harm >> 2) : harm;
}

export function readFigures(rom: Uint8Array, cat: Catalogue): Figures {
  const units = cat.units.map((c, type): UnitFigures => {
    const at = u32(rom, UNIT_TABLE + type * 4);
    const moves = u16(rom, at + 0x3e);
    const twin = (u16(rom, at + 0x38) & 0x400) !== 0;
    const pace = Math.min(16, (u16(rom, at + 0x42) * (rom[SAND_SPEEDS + moves] ?? 0) + 0x50) >> 8);
    const harm = u16(rom, at + 0x54);
    return {
      type,
      name: c.name,
      price: c.cost,
      build: u16(rom, at + 0x18) / 2,
      armour: u16(rom, at + 0x10),
      harm: usualHarm(type, harm),
      ...(type === 7 || type === 12 ? { scatters: true } : {}),
      twin,
      reload: harm || type === 8 ? u16(rom, at + 0x50) * 2 + (twin ? 5 : 0) : 0,
      reach: harm || type === 8 ? u16(rom, at + 0x52) : 0,
      speed: moves > 3 ? 0 : (pace / 16) * 20,
      words: UNIT_WORDS[type] ?? "",
    };
  });
  const buildings = cat.structures.map((c, type): BuildingFigures => {
    const at = u32(rom, STRUCTURE_TABLE + type * 4);
    const power = u16(rom, at + 0x3a);
    return {
      type,
      name: c.name,
      price: c.cost,
      build: u16(rom, at + 0x18) / 2,
      armour: u16(rom, at + 0x10),
      power: power > 0x7fff ? power - 0x10000 : power,
      store: u16(rom, at + 0x38),
      words: BUILDING_WORDS[type] ?? "",
    };
  });
  return { units, buildings };
}

/** What a shot takes from `apart` squares. */
const harmAt = (f: Fighter, apart: number): number => (!f.scatters || apart <= 5 ? f.harm : Math.round(f.harm * (apart <= 7 ? 0.6 : 0.33)));

/** Shots a minute, with both of a gun that fires twice; 0 for none. */
export const shotsAMinute = (f: Fighter): number => (f.reload ? Math.round(((60 * STEPS) / f.reload) * (f.twin ? 2 : 1)) : 0);

/** A turret as a fighter, or null for any other building. */
export function turretOf(b: BuildingFigures): Fighter | null {
  const t = TURRETS[b.type];
  return t ? { ...t, name: b.name, armour: b.armour } : null;
}

export interface Duel {
  /** Shots that land until the foe falls, or null: it never does. */
  shots: number | null;
  /** Above 0 this one wins alone against one, below 0 the foe does, 0 too close to say. */
  wins: number;
}

/**
 * One against one on open sand: the longer reach fires first while the other drives up. A turret
 * stays, so what outreaches it is never hit. Close ends (under a quarter of the winner's armour
 * left) count as even.
 */
export function duel(me: Fighter, foe: Fighter): Duel {
  // What stands still is shot at from outside its reach.
  const near = foe.speed === 0 && me.reach > foe.reach ? me.reach : Math.min(me.reach, foe.reach || me.reach);
  const shots = me.harm ? Math.ceil(foe.armour / harmAt(me, near)) : null;
  const sides = [me, foe].map((f) => ({ f, life: f.armour, next: 0, second: -1 }));
  let apart = Math.max(me.reach, foe.reach);
  for (let t = 0; t < 60 * STEPS * 3; t++) {
    const [a, b] = sides as [(typeof sides)[0], (typeof sides)[0]];
    const hits = [0, 0];
    for (const [i, s] of [a, b].entries()) {
      if (!s.f.harm || s.f.reach < apart) continue;
      if (t === s.second) hits[1 - i]! += harmAt(s.f, apart);
      if (t < s.next) continue;
      hits[1 - i]! += harmAt(s.f, apart);
      s.next = t + s.f.reload;
      s.second = s.f.twin && s.life > s.f.armour / 2 ? t + 5 : -1;
    }
    a.life -= hits[0]!;
    b.life -= hits[1]!;
    if (a.life <= 0 || b.life <= 0) {
      const left = Math.max(a.life / me.armour, b.life / foe.armour);
      return { shots, wins: left < 0.25 ? 0 : a.life > 0 ? 1 : -1 };
    }
    // The shorter reach closes in.
    const comes = me.reach < foe.reach ? me : foe;
    if (Math.min(me.reach, foe.reach) < apart) apart = Math.max(Math.min(me.reach, foe.reach), apart - comes.speed / 10 / STEPS);
  }
  return { shots, wins: me.harm && !foe.harm ? 1 : foe.harm && !me.harm ? -1 : me.reach > foe.reach ? 1 : -1 };
}

/** The foes met most, by the campaign's number (0 on mission 1): the kinds that stand on missions 1, 2, 5 and 9. */
export function usualFoes(f: Figures, campaign: number): Fighter[] {
  const [units, turret] = campaign < 2 ? [[4, 2, 13, 15], -1] : campaign < 5 ? [[3, 15, 9], 15] : [[9, 10, 7], 16];
  const foes: Fighter[] = units.map((t) => f.units[t]!);
  const building = f.buildings[turret];
  const gun = building && turretOf(building);
  return gun ? [...foes, gun] : foes;
}
