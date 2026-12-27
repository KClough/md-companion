// Dune's mission: what it asks for and how far it is, what the enemy has and expects, and the
// warnings a player misses. Read from work RAM only.
//
// Read from the game's code, each figure compared with the running game:
//   - $C060 the ways a mission ends, one bit each: bit 2 the spice quota (the player's house, +$20).
//     From mission 2 on it also ends when the other houses have no building left ($229B8). Turrets,
//     walls and slabs are not counted ($D65A leaves them out of $DBEC), nor is any unit.
//   - $16 of a house: the credits its refineries and silos hold. A refinery cuts the credits off
//     there ($D18A), or at the mission's first credits ($C054) while those are more.
//   - $C0A2: up to 16 units on their way, 10 bytes each: unit number ($FFFF none), where, tens of
//     seconds left, tens of seconds between, whether they come again.
//   - a harvester's load is the byte +$5E, 100 when full; +$54 what a unit is doing (3 stands guard,
//     7 stopped). A building's +$5E is the strength it can hold with the power there is.

import { BUILDINGS, BUILDING_BYTES, BUILDING_COUNT, CAMPAIGN, STRUCTURE_TYPES, UNIT_TYPES } from "./build.ts";
import type { Catalogue } from "./build.ts";
import { SANDWORM, unitsInPlay } from "./danger.ts";
import { GRID_SIDE, PLAYER_HOUSE, SQUARE_PIXELS, UNITS, UNIT_BYTES } from "./panels.ts";
import { UNIT_RECORDS } from "./sprites.ts";
import { HOUSES, HOUSE_BYTES, HOUSE_NAMES } from "./status.ts";
import { u16 as word, u32 as long } from "../shared/bytes.ts";

/** Long: the game's own clock, 60 a second, from the mission's start. */
export const CLOCK = 0xc598;
const ENDS = 0xc060;
const FIRST_CREDITS = 0xc054;
const COMING = 0xc0a2;
const HARVESTER = 16;
const REFINERY = 12;
const WINDTRAP = 9;
/** Building types that need not fall: the slabs, walls and turrets. */
const NOT_COUNTED = new Set([0, 1, 14, 15, 16]);
/** What the buildings that make units are called in a sentence: the game names two of them "Vehicle" and two "Barracks". */
const FACTORIES: Record<number, string> = {
  2: "Palace",
  3: "Trike factory",
  4: "Tank factory",
  5: "Hi-Tech building",
  7: "Trooper barracks",
  10: "Soldier barracks",
  11: "Starport",
};

export interface Named {
  name: string;
  count: number;
}

export interface EnemyHouse {
  name: string;
  units: Named[];
  turrets: Named[];
  /** The buildings more units come from. */
  factories: Named[];
}

export interface ComingUnits {
  house: string;
  /** True when they are the player's. */
  mine: boolean;
  units: Named[];
  seconds: number;
  /** They come again and again. */
  again: boolean;
}

export interface GoalView {
  on: boolean;
  mission: number;
  /** Credits asked for, 0 for none. */
  quota: number;
  credits: number;
  /** What the refineries and silos hold together. */
  room: number;
  /** Enemy buildings that must still fall; null on the mission that asks for credits alone. */
  left: number | null;
  /** The game's own seconds since the mission began. */
  seconds: number;
  enemies: EnemyHouse[];
  coming: ComingUnits[];
}

export const GOAL_OFF: GoalView = {
  on: false,
  mission: 0,
  quota: 0,
  credits: 0,
  room: 0,
  left: null,
  seconds: 0,
  enemies: [],
  coming: [],
};

const houseName = (h: number) => HOUSE_NAMES[h] ?? `House ${h}`;
const unitAt = (n: number) => UNITS + n * UNIT_BYTES;
const unitUsed = (ram: Uint8Array, n: number) => n < UNIT_RECORDS && word(ram, unitAt(n)) === n && long(ram, unitAt(n) + 4) !== 0;
const buildingAt = (n: number) => BUILDINGS + n * BUILDING_BYTES;
const buildingUsed = (ram: Uint8Array, n: number) => ram[buildingAt(n) + 4] !== 0 && !(word(ram, buildingAt(n) + 4) & 4);

function named(counts: Map<number, number>, name: (type: number) => string | undefined): Named[] {
  return [...counts].sort((a, b) => b[1] - a[1] || a[0] - b[0]).flatMap(([t, count]) => (name(t) ? [{ name: name(t)!, count }] : []));
}
const bump = (m: Map<number, number>, k: number) => m.set(k, (m.get(k) ?? 0) + 1);

export function readGoal(ram: Uint8Array, cat: Catalogue): GoalView {
  const mine = word(ram, PLAYER_HOUSE);
  const me = HOUSES + mine * HOUSE_BYTES;
  const campaign = word(ram, CAMPAIGN);
  const waiting = new Set<number>();
  const groups = new Map<string, { house: number; seconds: number; again: boolean; units: Map<number, number> }>();
  for (let i = 0; i < 16; i++) {
    const at = COMING + i * 10;
    const n = word(ram, at);
    if (n === 0xffff || !unitUsed(ram, n)) continue;
    const left = word(ram, at + 4);
    if (left === 0) continue;
    waiting.add(n);
    const house = ram[unitAt(n) + 8]!;
    const seconds = left * 10;
    const again = word(ram, at + 8) !== 0;
    const key = `${house} ${seconds} ${again}`;
    const g = groups.get(key) ?? { house, seconds, again, units: new Map<number, number>() };
    groups.set(key, g);
    bump(g.units, ram[unitAt(n) + 2]!);
  }
  const houses = new Map<number, { units: Map<number, number>; buildings: Map<number, number> }>();
  const of = (h: number) => {
    const got = houses.get(h) ?? { units: new Map<number, number>(), buildings: new Map<number, number>() };
    houses.set(h, got);
    return got;
  };
  for (let n = 0; n < UNIT_RECORDS; n++) {
    if (!unitUsed(ram, n) || waiting.has(n)) continue;
    const type = ram[unitAt(n) + 2]!;
    const house = ram[unitAt(n) + 8]!;
    if (house !== mine && type < UNIT_TYPES - 1) bump(of(house).units, type);
  }
  let left = 0;
  for (let n = 0; n < BUILDING_COUNT; n++) {
    if (!buildingUsed(ram, n)) continue;
    const type = ram[buildingAt(n) + 2]!;
    const house = ram[buildingAt(n) + 8]!;
    if (house === mine || type >= STRUCTURE_TYPES) continue;
    if (!NOT_COUNTED.has(type)) left++;
    bump(of(house).buildings, type);
  }
  const unit = (t: number) => cat.units[t]?.name;
  return {
    on: true,
    mission: campaign + 1,
    quota: word(ram, ENDS) & 4 ? word(ram, me + 0x20) : 0,
    credits: long(ram, me + 0x12),
    room: long(ram, me + 0x16),
    left: campaign === 0 ? null : left,
    seconds: Math.floor(long(ram, CLOCK) / 60),
    enemies: [...houses]
      .sort(([a], [b]) => a - b)
      .map(([h, c]) => ({
        name: houseName(h),
        units: named(c.units, unit),
        turrets: named(c.buildings, (t) => (t === 15 ? "gun turret" : t === 16 ? "rocket turret" : undefined)),
        factories: named(c.buildings, (t) => FACTORIES[t]),
      })),
    coming: [...groups.values()]
      .sort((a, b) => a.seconds - b.seconds)
      .map((g) => ({
        house: houseName(g.house),
        mine: g.house === mine,
        units: named(g.units, unit),
        seconds: g.seconds,
        again: g.again,
      })),
  };
}

export interface Warning {
  /** Stays the same while the warning lasts. */
  id: string;
  text: string;
  /** What to do about it, or "". */
  help: string;
  /** The place, in the battlefield's pixels from the grid's first square. */
  x: number;
  y: number;
}

/** How near a sandworm comes to one of the player's units, in squares. */
export const WORM_SQUARES = 8;
/** A loss is told for this many ticks of the game's clock (ten seconds), as is a harvester that has to wait before it is told. */
const LASTS = 600;

/** Looks at the battlefield again and again and says what needs the player now, the most urgent first. */
export class WarningWatch {
  private clock = 0;
  private mission = "";
  /** Last armour seen, and the clock at the last loss, by "u12" or "b3". */
  private life = new Map<string, number>();
  private hurt = new Map<string, number>();
  /** Since when a harvester is full, or stands about. */
  private since = new Map<string, number>();

  reset(): void {
    this.life.clear();
    this.hurt.clear();
    this.since.clear();
  }

  update(ram: Uint8Array, cat: Catalogue): Warning[] {
    const now = long(ram, CLOCK);
    const mine = word(ram, PLAYER_HOUSE);
    const mission = `${mine} ${word(ram, CAMPAIGN)}`;
    if (now < this.clock || mission !== this.mission) this.reset();
    this.clock = now;
    this.mission = mission;
    const middle = (sx: number, sy: number) => ({ x: sx * SQUARE_PIXELS + 16, y: sy * SQUARE_PIXELS + 16 });
    /** True for ten seconds after a loss of more than `least`. */
    const attacked = (key: string, life: number, least: number, held = Number.POSITIVE_INFINITY): boolean => {
      const before = this.life.get(key);
      this.life.set(key, life);
      if (before !== undefined && before - life > least && before <= held) this.hurt.set(key, now);
      const at = this.hurt.get(key);
      return at !== undefined && now - at < LASTS;
    };
    const steady = (key: string, on: boolean): boolean => {
      if (!on) {
        this.since.delete(key);
        return false;
      }
      const from = this.since.get(key) ?? now;
      this.since.set(key, from);
      return now - from >= LASTS;
    };
    const out: [number, Warning][] = [];

    const ground: [number, number][] = [];
    for (let n = 0; n < UNIT_RECORDS; n++) {
      const at = unitAt(n);
      if (!unitUsed(ram, n) || ram[at + 8] !== mine) continue;
      const type = ram[at + 2]!;
      const sx = ram[at + 0xc]!,
        sy = ram[at + 0xa]!;
      const key = `u${n}`;
      // In a refinery or under a Carryall it has no square.
      const away = word(ram, at + 0xc) === 0xffff || sx >= GRID_SIDE || sy >= GRID_SIDE;
      if (type > 1 && type <= 17 && !away) ground.push([sx, sy]);
      if (type !== HARVESTER) continue;
      const load = ram[at + 0x5e]!;
      const doing = ram[at + 0x54]!;
      const hit = attacked(key, word(ram, at + 0x12), 0);
      const full = steady(`${key} full`, !away && load >= 100);
      const idle = steady(`${key} idle`, !away && load < 100 && (doing === 3 || doing === 7));
      if (away) continue;
      const place = middle(sx, sy);
      if (hit) out.push([0, { id: `${key} hit`, text: "Harvester under attack", help: "", ...place }]);
      else if (full) out.push([5, { id: `${key} full`, text: "Full harvester still out", help: "Send it to a refinery.", ...place }]);
      else if (idle) out.push([6, { id: `${key} idle`, text: "Harvester stands still", help: "Send it to the spice.", ...place }]);
    }

    let refinery: { x: number; y: number } | null = null;
    let trap: { x: number; y: number } | null = null;
    let home: { x: number; y: number } | null = null;
    for (let n = 0; n < BUILDING_COUNT; n++) {
      const at = buildingAt(n);
      if (!buildingUsed(ram, n) || ram[at + 8] !== mine) continue;
      const type = ram[at + 2]!;
      if (type >= STRUCTURE_TYPES || type < 2) continue;
      const place = middle(ram[at + 0xc]!, ram[at + 0xa]!);
      home ??= place;
      if (type === REFINERY) refinery ??= place;
      if (type === WINDTRAP) trap ??= place;
      const life = word(ram, at + 0x12);
      const name = cat.structures[type]?.name ?? "Building";
      // Bare rock costs a building a point or three now and then, and too little power more: neither is an attack.
      if (attacked(`b${n}`, life, 3, word(ram, at + 0x5e)))
        out.push([2, { id: `b${n} hit`, text: `${name} under attack`, help: "", ...place }]);
      else if (life > 0 && life < word(ram, at + 0x5e) / 4 && !NOT_COUNTED.has(type))
        out.push([4, { id: `b${n} weak`, text: `${name} nearly lost`, help: "Repair it: soldiers can take it.", ...place }]);
    }

    for (const u of unitsInPlay(ram)) {
      if (u.type !== SANDWORM || !u.seen) continue;
      if (!ground.some(([x, y]) => Math.max(Math.abs(x - u.sx), Math.abs(y - u.sy)) <= WORM_SQUARES)) continue;
      out.push([1, { id: `worm${u.n}`, text: "Sandworm near", help: "Drive onto rock.", ...middle(u.sx, u.sy) }]);
    }

    const me = HOUSES + mine * HOUSE_BYTES;
    const [made, used] = [word(ram, me + 0x1a), word(ram, me + 0x1c)];
    const place = trap ?? home;
    if (used > made && place) out.push([3, { id: "power", text: `Power ${made} of ${used}: build a Windtrap`, help: "", ...place }]);
    const room = Math.max(long(ram, me + 0x16), long(ram, FIRST_CREDITS));
    if (refinery && long(ram, me + 0x12) >= room)
      out.push([3, { id: "silos", text: "Spice is lost: build a Spice Silo", help: "", ...refinery }]);
    return out.sort((a, b) => a[0] - b[0]).map(([, w]) => w);
  }
}
