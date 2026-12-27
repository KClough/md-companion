// What a Strike game's own tables say that its screens never do, read for the panels: how many shots
// each weapon needs for each enemy and what its shots take off you, the danger zones, how long the
// fuel lasts and how far the next drum is, what each mission counts, what loses the campaign, the
// co-pilots' figures, and the campaign codes met so far. Pure; reads only. Both games keep a kind's
// record and a weapon's type alike; where they differ is in TacticsFacts (Desert Strike's own below;
// Jungle Strike's in ../jungle-strike/tactics.ts, with its addresses).
//
// Desert Strike, where each comes from (68000 addresses in its ROM):
// - A kind's record: +4 armour, +6 its class (names: longs at $2BC3E), +$E side (bit 3 yours, bit 4 the
//   enemy's), +$1E, +$22, +$26 its weapons. A weapon's type: +4 ticks between shots, +6 rounds, +8
//   damage. A hit takes the damage off at $A70C, off a building at $A57E.
// - Danger zones: a byte for each square of 512 pixels, twice (the longs at $FF24C6 and $FF24CA, the
//   row's length at $FF24CE), looked up under the enemy that would fire ($D76E). While it stands in
//   one, its shots of 20 or more take double ($A6D2) and come twice as fast ($D54E); your shots take a
//   quarter off anything armed ($A6EE). A placement names its zones by a word (a thing's at +$22, a
//   building's at +$1C: a place in the level header's list at +$5E, plus 14); once it is destroyed
//   they are taken off the maps ($974A). Picking something up ends none.
// - Missions: a placement's +$16 is twice the mission it counts for when destroyed ($D3C0, $D436), or
//   minus that when the winch takes it ($DB2E), +$17 how much.
// - Losing the campaign: a list for each campaign at $2D6AC, how many are left to lose at $FF10F6.
// - Fuel: 2 is taken when the clock at $FF19F0 passes a multiple of 256 ($688C, $689C).
// - Co-pilots: names, longs at $EF4; words at $374 (added to the square of the reach) and $37E (to the square of the winch's,
//   512); nothing here changes the reload.
// - Codes: seven letters at $FF1074, made at $3992 and read at $3A58.

import { s16, s8, u16, u32 } from "../shared/bytes.ts";
import { entryOf, readMapList, readStructures, readThings, DESERT_OBJECTS } from "./objects.ts";
import type { MapEntry, ObjectFacts, Structure, Thing } from "./objects.ts";
import { plainName, remembered } from "./panels.ts";
import type { StatusView } from "./panels.ts";

const SQUARE = 512;

/** Shots against one enemy: one number a weapon of yours, and the weapon to use (-1: none left). */
export interface Shots {
  needs: number[];
  best: number;
}
export interface Foe {
  kind: number;
  name: string;
  left: number;
  armour: number;
  /** What one of its shots takes off you. */
  hit: number;
  normal: Shots;
  zone: Shots;
}
export interface Near {
  kind: number;
  name: string;
  armour: number;
  hit: number;
  zone: boolean;
  shots: Shots;
  /** Of its hits, how many you can still take. */
  last: number;
}
export interface Goal {
  mission: number;
  name: string;
  done: boolean;
  /** The mission the game wants done before it shows this one (0: none, or done). */
  waits: number;
  first: boolean;
  needs: string;
  why: string;
  /** What it counts: places in tenths of a map square (64 pixels). */
  at: [number, number][];
}
export interface Way {
  x: number;
  y: number;
  seconds: number;
}
export interface Tactics {
  on: boolean;
  weapons: { name: string; rounds: number; free: boolean }[];
  foes: Foe[];
  near: Near | null;
  /** Squares of 512 pixels that are danger zones now: x and y. */
  zones: [number, number][];
  /** What to shoot to be rid of them, with how many. */
  zoneKeys: string[];
  zoneAt: [number, number][];
  /** The least the fuel lasts, in seconds; -1 where the vehicle burns none. */
  fuelFor: number;
  fuel: Way | null;
  landing: Way | null;
  /** 2: go for fuel now; 1: soon. */
  fuelLow: 0 | 1 | 2;
  load: number;
  /** People on board at most, and the armour each one landed mends (0: none). */
  seats: number;
  mend: number;
  goals: Goal[];
  losses: string[];
  /** What must not be shot: places in tenths of a map square. */
  keep: [number, number][];
  copilots: (CrewMember & { missing: boolean; chosen: boolean })[];
  vehicles: { name: string; armour: number; seats: number; weapons: string; burns: boolean; now: boolean }[];
  /** The campaign's code in memory now, when it is a whole and true one: the campaign (from 1) and its letters. */
  code: { campaign: number; letters: string } | null;
}

export const inRom = (rom: Uint8Array, at: number, n = 4) => at >= 0x200 && at + n <= rom.length;
/** The letters at a place in the ROM or in work RAM, up to the first that is none. */
export function text(rom: Uint8Array, at: number, most = 40): string {
  let out = "";
  for (; at < rom.length && rom[at] >= 0x20 && rom[at] < 0x7f && out.length < most; at++) out += String.fromCharCode(rom[at]);
  return out;
}

export interface Gun {
  name: string;
  damage: number;
  reload: number;
  rounds: number;
  /** Laid on the ground, not fired. */
  mine: boolean;
}
function gunType(rom: Uint8Array, type: number, properly: (name: string) => string): Gun | null {
  if (!inRom(rom, type, 0x24)) return null;
  return {
    name: properly(plainName(text(rom, type + 0x22, 12))),
    damage: s16(rom, type + 8),
    reload: u16(rom, type + 4),
    rounds: u16(rom, type + 6),
    mine: u16(rom, type + 0xa) === 0,
  };
}
/** The weapons a kind's record names. */
export function gunsOf(rom: Uint8Array, kind: number, properly = (name: string) => name): Gun[] {
  return [0x1e, 0x22, 0x26].flatMap((o) => {
    const at = inRom(rom, kind + o) ? u32(rom, kind + o) : 0;
    const gun = inRom(rom, at) ? gunType(rom, u32(rom, at), properly) : null;
    return gun ? [gun] : [];
  });
}

/** What one shot takes off: a quarter from an armed enemy in a danger zone, never less than 1. */
export const bite = (damage: number, zone: boolean): number => (zone ? Math.max(1, damage >> 2) : damage);

/**
 * How many shots each weapon needs, and the one to use: the lightest that does it in four shots or
 * fewer, else the one that needs fewest. A weapon without the rounds for it is passed over, and a mine
 * (it must be driven over) is never the choice. In a danger zone nothing is, past 50 shots: the zone
 * should go first.
 */
export function shotsFor(armour: number, guns: readonly Gun[], rounds: readonly number[], zone: boolean): Shots {
  const needs = guns.map((g) => Math.ceil(armour / bite(g.damage, zone)));
  const can = needs.map((_, i) => i).filter((i) => !guns[i].mine && rounds[i] >= needs[i]);
  const few = can.find((i) => needs[i] <= 4);
  const best = few ?? can.reduce((a, i) => (a < 0 || needs[i] < needs[a] ? i : a), -1);
  return { needs, best: zone && needs[best] > 50 ? -1 : best };
}

/** The squares a danger zone's record covers: wide less one, high less one, the first square, and what to skip after a row. */
export function cellsOf(rom: Uint8Array, at: number): number[] {
  const out: number[] = [];
  const [wide, high, skip] = [u16(rom, at) + 1, u16(rom, at + 2) + 1, u32(rom, at + 8) | 0];
  let cell = u32(rom, at + 4);
  for (let y = 0; y < high && y < 32; y++, cell += skip) for (let x = 0; x < wide && x < 32; x++) out.push(cell++);
  return out;
}

/** What an item does when something happens to it: it counts for a mission when destroyed or when picked up, or takes danger zones away. */
export interface Effect {
  pickup: boolean;
  mission?: { number: number; add: number };
  /** The squares of the danger maps it takes one off. */
  ends?: number[];
}
export interface CrewMember {
  name: string;
  /** How far off he fires, and how near the winch must be, in pixels up or down the screen. */
  reach: number;
  winch: number;
  /** How many times as fast he reloads; absent where no co-pilot changes it. */
  rate?: number;
}
export interface Craft {
  /** The word at TacticsFacts.craftAt while it is flown. */
  code: number;
  name: string;
  armour: number;
  seats: number;
  guns: Gun[];
  /** Burns no fuel and uses up no rounds. */
  free: boolean;
}

/** Where a Strike game keeps what this reads. RAM places are offsets into work RAM. */
export interface TacticsFacts {
  objects: ObjectFacts;
  campaign: number;
  /** The long to the vehicle in play; in an object the long to its position and those to its three weapons. */
  pointer: number;
  position: number;
  weapons: readonly number[];
  /** The three weapons' names, where a weapon's type holds none. */
  gunNames?: readonly string[];
  /** A weapon's record: the byte whose bit 4 says its rounds are not used up; null: they always are. */
  freeAt: number | null;
  /** The clock (a long, a tick a frame), and the byte and bit that say the vehicle burns fuel (null: always). */
  clock: number;
  burns: { at: number; bit: number } | null;
  /** Pixels a tick at a cruise, north and south counted double: a little under what was measured. */
  speed: number;
  /** The two longs to the danger maps, the word with a row's length, the long to the level's header (its +4 the rows). */
  zones: { maps: readonly [number, number]; row: number; header: number };
  /** Eight signed words, one a mission: minus what it still wants. */
  progress: number;
  /** ROM: a long a campaign to what loses it; RAM: how many of each are left to lose. */
  losses: { list: number; left: number };
  /** How far off, by `far`, an enemy still counts as near. */
  nearBy: number;
  /** The game's distance between two things, by how far apart they are across and down. */
  far(dx: number, dy: number): number;
  /** A class's name in a campaign (from 0), "" for none. */
  className(rom: Uint8Array, n: number, campaign: number): string;
  /** Names for enemy kinds that no campaign's map list has. */
  kindNames: Record<number, string>;
  /** Names for things (by record) and buildings (by type) the game's own classes leave out. */
  ownNames?: Record<number, string>;
  /** The mission to do first is an open one that ends a danger zone; else the lowest number that is open. */
  zonesFirst: boolean;
  /** A name put as it should read. */
  properly(name: string): string;
  /** What a thing or a building still in play does. */
  thingEffects(rom: Uint8Array, ram: Uint8Array, t: Thing, row: number): Effect[];
  structureEffects(rom: Uint8Array, ram: Uint8Array, s: Structure, row: number): Effect[];
  isFuel(t: Thing): boolean;
  /** The thing is landed at, not winched up. */
  isLanding(t: Thing): boolean;
  /** The word with the armour a person landed mends. */
  mend: number;
  copilots(rom: Uint8Array): CrewMember[];
  /** The byte with the co-pilot chosen; the next holds a bit for each one missing. */
  crewChosen: number;
  crafts(rom: Uint8Array): Craft[];
  /** The word that says which vehicle is flown, and the bytes it holds; null: there is one. */
  craftAt: number | null;
  /** Where the campaign's code is, how long, and the campaign (from 1) a true one is for (0: not one). */
  code: { at: number; length: number; campaignOf(rom: Uint8Array, letters: string): number };
}

const OFF: Tactics = {
  on: false,
  weapons: [],
  foes: [],
  near: null,
  zones: [],
  zoneKeys: [],
  zoneAt: [],
  fuelFor: -1,
  fuel: null,
  landing: null,
  fuelLow: 0,
  load: 0,
  seats: 0,
  mend: 0,
  goals: [],
  losses: [],
  keep: [],
  copilots: [],
  vehicles: [],
  code: null,
};

/** "Attack vans 5, HARV 9": names with how many of each, in the order met. */
function counted(names: string[]): string {
  const by = new Map<string, number>();
  for (const n of names) by.set(n, (by.get(n) ?? 0) + 1);
  return [...by].map(([n, many]) => (many > 1 ? `${n} x${many}` : n)).join(", ");
}

interface Item {
  name: string;
  x: number;
  y: number;
  class: number;
  effects: Effect[];
  /** Not in the open: in a building still, or yet to come. */
  hidden: boolean;
  /** Landed at, not winched up. */
  land: boolean;
}

/** A reader of one ROM's tables, for `ram` after `ram` of a flight. */
export function tacticsReader(rom: Uint8Array, facts: TacticsFacts): (ram: Uint8Array, status: StatusView) => Tactics {
  const { objects, properly } = facts;
  const crafts = facts.crafts(rom);
  const crew = facts.copilots(rom);
  const lists = new Map<number, MapEntry[]>();
  const listOf = (campaign: number) => {
    if (!lists.has(campaign)) lists.set(campaign, readMapList(rom, objects, campaign));
    return lists.get(campaign)!;
  };
  const shownName = remembered((name) => properly(plainName(name)));
  // An enemy's name is on the map list of a campaign that has it; the same kind keeps it in the others.
  const kindNames = new Map(Object.entries(facts.kindNames).map(([n, name]) => [Number(n), name]));
  for (let c = 0; c < objects.campaigns; c++)
    for (const e of listOf(c)) if (e.mission === 0 && e.kind && !kindNames.has(e.kind)) kindNames.set(e.kind, shownName(e.name));
  const nameOf = (t: Thing, list: MapEntry[], campaign: number) => {
    const given = facts.ownNames?.[t.record];
    if (given) return given;
    const line = list[entryOf(list, t)];
    if (line && line.mission === 0) return shownName(line.name);
    const own = kindNames.get(t.kind) ?? facts.className(rom, s16(rom, t.record + 6), campaign);
    return own || (objects.peopleTypes?.includes(t.pickup) ? "Person" : "Target");
  };
  return (ram, status) => {
    const chosen = ram[facts.crewChosen];
    const missing = ram[facts.crewChosen + 1];
    const letters = text(ram, facts.code.at, facts.code.length + 1);
    const codeFor = facts.code.campaignOf(rom, letters);
    const people = crew.map((c, i) => ({ ...c, missing: ((missing >> i) & 1) === 1, chosen: i === chosen }));
    const object = u32(ram, facts.pointer);
    const own = object >>> 16 === 0xff ? object & 0xffff : 0;
    const flying = status.on && own !== 0;
    const code = !flying ? -1 : facts.craftAt === null ? 0 : u16(ram, facts.craftAt);
    const garage = crafts.map((v) => ({
      name: v.name,
      armour: v.armour,
      seats: v.seats,
      weapons: v.guns.map((g) => `${g.name} ${g.damage}${v.free || g.rounds >= 1000 ? "" : ` x${g.rounds}`}`).join(", "),
      burns: !v.free,
      now: v.code === code,
    }));
    const base = { ...OFF, copilots: people, vehicles: garage };
    if (!flying) return base;

    const place = u32(ram, own + facts.position) & 0xffff;
    const x = s16(ram, place);
    const y = s16(ram, place + 4);
    const campaign = u16(ram, facts.campaign);
    const list = listOf(campaign);
    const guns: Gun[] = [];
    const weapons: Tactics["weapons"] = [];
    for (const [i, o] of facts.weapons.entries()) {
      const at = u32(ram, own + o);
      if (at >>> 16 !== 0xff) continue;
      const gun = gunType(rom, u32(ram, at & 0xffff), properly);
      if (!gun) continue;
      const free = facts.freeAt !== null && (ram[(at & 0xffff) + facts.freeAt] & 0x10) !== 0;
      guns.push(gun);
      weapons.push({ name: facts.gunNames?.[i] ?? gun.name, rounds: u16(ram, (at & 0xffff) + 0x12), free });
    }
    const rounds = weapons.map((g) => (g.free ? Infinity : g.rounds));

    // The danger zones, both maps together.
    const wide = u16(ram, facts.zones.row);
    const header = u32(ram, facts.zones.header);
    const high = inRom(rom, header, 8) ? u16(rom, header + 4) : 0;
    const maps = facts.zones.maps.map((at) => u32(ram, at) & 0xffff);
    const danger = (cell: number) => maps.some((m) => m !== 0 && ram[m + cell] !== 0);
    const zones: [number, number][] = [];
    if (wide > 0 && wide < 32 && high < 32)
      for (let cy = 0; cy < high; cy++) for (let cx = 0; cx < wide; cx++) if (danger(cy * wide + cx)) zones.push([cx, cy]);
    const inZone = (px: number, py: number) => zones.some(([cx, cy]) => cx === Math.floor(px / SQUARE) && cy === Math.floor(py / SQUARE));

    const things = readThings(ram, rom, objects);
    const where = (t: Thing): [number, number] => {
      const at = t.object ? u32(ram, t.object + facts.position) : 0;
      if (at >>> 16 === 0xff) return [s16(ram, at & 0xffff), s16(ram, (at & 0xffff) + 4)];
      return t.moved ? [t.moved.x, t.moved.y] : [t.x, t.y];
    };
    const time = (px: number, py: number) => Math.ceil(Math.hypot(px - x, 2 * (py - y)) / facts.speed / 60);
    const nearest = (from: Thing[]): Way | null => {
      let best: Way | null = null;
      for (const t of from) {
        const [px, py] = where(t);
        const seconds = time(px, py);
        if (!best || seconds < best.seconds) best = { x: px, y: py, seconds };
      }
      return best;
    };

    const foes = new Map<string, Foe>();
    let near: Near | null = null;
    let nearBy = Infinity;
    for (const t of things) {
      if (!(rom[t.record + 0xe] & 0x10) || t.armour <= 0 || t.armour >= 10000) continue;
      const gun = gunsOf(rom, t.record)[0];
      if (!gun) continue;
      const armour = u16(rom, t.record + 4);
      const name = nameOf(t, list, campaign);
      // Kinds that differ only in how they move are one line.
      const same = `${name} ${armour} ${gun.damage}`;
      const foe = foes.get(same);
      if (foe) foe.left++;
      else
        foes.set(same, {
          kind: t.record,
          name,
          left: 1,
          armour,
          hit: gun.damage,
          normal: shotsFor(armour, guns, rounds, false),
          zone: shotsFor(armour, guns, rounds, true),
        });
      const [px, py] = where(t);
      const far = facts.far(Math.abs(px - x), Math.abs(py - y));
      if (far < nearBy && far <= facts.nearBy && t.wakes) {
        const zone = inZone(px, py);
        const hit = zone && gun.damage >= 20 ? gun.damage * 2 : gun.damage;
        nearBy = far;
        near = {
          kind: foes.get(same)!.kind,
          name,
          armour: t.armour,
          hit,
          zone,
          shots: shotsFor(t.armour, guns, rounds, zone),
          last: Math.ceil(status.armour / hit),
        };
      }
    }

    // Everything that still has an event to give: what missions count, what makes a danger zone.
    const items: Item[] = [];
    for (const t of things) {
      const [px, py] = where(t);
      items.push({
        name: nameOf(t, list, campaign),
        x: px,
        y: py,
        class: s16(rom, t.record + 6),
        effects: facts.thingEffects(rom, ram, t, wide),
        hidden: !t.wakes,
        land: facts.isLanding(t),
      });
    }
    for (const s of readStructures(ram, rom, objects)) {
      if (s.destroyed) continue;
      const type = u32(rom, u32(ram, s.at + objects.records.first) + objects.records.type);
      const kind = inRom(rom, type, 14) ? u16(rom, type + 0xc) : 0;
      items.push({
        name: facts.ownNames?.[type] ?? (facts.className(rom, kind, campaign) || "Building"),
        x: s.x,
        y: s.y,
        class: kind,
        effects: facts.structureEffects(rom, ram, s, wide),
        hidden: false,
        land: false,
      });
    }
    const tenth = (i: { x: number; y: number }): [number, number] => [Math.round((i.x / 64) * 10), Math.round((i.y / 64) * 10)];

    const makers = items.filter((i) => i.effects.some((e) => e.ends?.some(danger)));
    const zoneMissions = new Set(makers.flatMap((i) => i.effects.flatMap((e) => (e.mission ? [e.mission.number] : []))));

    const done = (m: number) => m < 1 || s16(ram, facts.progress + (m - 1) * 2) >= 0;
    const goals: Goal[] = [];
    for (const e of list) {
      if (e.mission === 0 || e.mission > 8) continue;
      const left = -s16(ram, facts.progress + (e.mission - 1) * 2);
      const shoot: Item[] = [];
      const fetch: Item[] = [];
      const land: Item[] = [];
      const adds: number[] = [];
      for (const i of items) {
        const mine = i.effects.filter((v) => v.mission?.number === e.mission && v.mission.add > 0);
        if (!mine.length) continue;
        (mine.some((v) => v.pickup) ? (i.land ? land : fetch) : shoot).push(i);
      }
      const all = [...shoot, ...fetch, ...land];
      for (const i of all) adds.push(i.effects.find((v) => v.mission?.number === e.mission && v.mission.add > 0)!.mission!.add);
      const finished = done(e.mission);
      const parts = [];
      if (shoot.length) parts.push(`Shoot ${counted(shoot.map((i) => i.name))}`);
      if (fetch.length) parts.push(`Pick up ${counted(fetch.map((i) => i.name))}`);
      if (land.length) parts.push(`Land at ${counted(land.map((i) => i.name))}`);
      // Where each counts the same and there are more than it takes, how many of them do.
      const same = adds.length > 0 && adds.every((n) => n === adds[0]);
      const enough = same ? Math.ceil(left / adds[0]) : 0;
      let needs = finished ? "" : parts.join(". ");
      if (needs && enough > 0 && enough < all.length) needs += `. Any ${enough} will do`;
      const hot = finished ? 0 : all.filter((i) => inZone(i.x, i.y)).length;
      // A few entries name themselves or a later mission: the game's map then never shows them, but they can be done.
      const waits = e.after < e.mission && !done(e.after) ? e.after : 0;
      const why: string[] = [];
      if (!finished) {
        if (waits) why.push(`Comes after mission ${waits}`);
        if (zoneMissions.has(e.mission)) why.push("Ends a danger zone");
        else if (hot) why.push(`${hot < all.length ? hot : hot > 1 ? "All" : "It is"} in a danger zone`);
        if (all.length && all.every((i) => i.hidden)) why.push("Still in a building or yet to come");
      }
      goals.push({
        mission: e.mission,
        name: shownName(e.name),
        done: finished,
        waits,
        first: false,
        needs,
        why: why.join(". "),
        at: finished ? [] : all.map(tenth),
      });
    }
    const open = goals.filter((g) => !g.done && !g.waits);
    const pick = (facts.zonesFirst ? open.find((g) => zoneMissions.has(g.mission)) : undefined) ?? open[0] ?? goals.find((g) => !g.done);
    if (pick) pick.first = true;

    const losses: string[] = [];
    const lost: { class: number; code: number }[] = [];
    const book = inRom(rom, facts.losses.list + campaign * 4) ? u32(rom, facts.losses.list + campaign * 4) : 0;
    if (campaign < objects.campaigns && inRom(rom, book))
      for (let i = 0; i <= u16(rom, book) && i < 24; i++) {
        const e = u32(rom, book + 2 + i * 4);
        if (!inRom(rom, e, 0x1a) || u32(rom, e + 0x12) !== 0 || u32(rom, e + 0x16) === 0) continue;
        const [n, allowed] = [u16(rom, e), ram[facts.losses.left + rom[e + 3]]];
        if (allowed === 0 || allowed > 9) continue;
        const name = facts.className(rom, n, campaign);
        lost.push({ class: n, code: rom[e + 4] });
        const how = rom[e + 4] === 3 ? (name.endsWith("s") ? `lost x${allowed}` : "gets away") : allowed > 1 ? `x${allowed}` : "";
        const line = `${name[0].toUpperCase()}${name.slice(1)}${how ? ` ${how}` : ""}`;
        if (!losses.includes(line)) losses.push(line);
      }
    const keep = items.filter((i) => lost.some((l) => l.code === 1 && l.class === i.class)).map(tenth);

    const drums = things.filter((t) => facts.isFuel(t) && t.armour > 0 && !t.taken && t.wakes);
    const pads = things.filter((t) => t.kind !== 0 && objects.kinds.landing.includes(t.kind));
    const burns = facts.burns === null || (ram[facts.burns.at] & facts.burns.bit) !== 0;
    const steps = Math.ceil(status.fuel / 2);
    const fuelFor = burns && steps > 0 ? Math.floor(((steps - 1) * 256 + 256 - ram[facts.clock + 3]) / 60) : burns ? 0 : -1;
    const fuel = burns ? nearest(drums) : null;
    const spare = fuelFor < 0 ? Infinity : fuelFor - (fuel?.seconds ?? 0);
    const seats = crafts.find((v) => v.code === code)?.seats ?? 0;
    return {
      ...base,
      on: true,
      weapons,
      foes: [...foes.values()].sort((a, b) => b.hit - a.hit || b.armour - a.armour),
      near,
      zones,
      zoneKeys: makers.length ? counted(makers.map((i) => i.name)).split(", ") : [],
      zoneAt: makers.map(tenth),
      fuelFor,
      fuel,
      landing: nearest(pads),
      fuelLow: spare < 20 ? 2 : spare < 50 ? 1 : 0,
      load: status.load,
      seats,
      mend: u16(ram, facts.mend),
      goals,
      losses,
      keep,
      code: codeFor === campaign + 1 || codeFor === campaign + 2 ? { campaign: codeFor, letters } : null,
    };
  };
}

const DESERT_GUNS = ["Guns", "Hydras", "Hellfires"];
/** The records whose byte at +$F says it is landed at: the landing zone, the trap door, the bunker, the oil tanks. */
const LANDINGS = new Set([0x94df6, 0x94ebc, 0x94f82, 0x94fc4]);
/** The helicopter's own record. */
const DESERT_HELICOPTER = 0x92762;
/** Class names that read better in full. */
const DESERT_NAMES: Record<number, string> = {
  1: "Enemy gun",
  2: "Airport building",
  7: "Enemy building",
  8: "Enemy commander",
  10: "Enemy aircraft",
  11: "Enemy weapon",
  12: "Civilian building",
  14: "Chemical plant",
  15: "Biochemist",
  17: "Command center",
  19: "your co-pilot",
  20: "C-130 transport",
  23: "Garbage truck",
  30: "Landing zone",
  31: "Landing zone",
  32: "Missing co-pilot",
  33: "ICBM missile",
  41: "Radar site",
  48: "Missile silo",
  51: "The Madman",
  60: "Madman's yacht",
};
/** Classes that stand for someone else in one campaign, as its own words for losing them say: campaign from 0, then class. */
const DESERT_STANDS_FOR: Record<string, string> = {
  "2:36": "Pilot",
  "2:38": "UN inspector",
  "3:36": "Commandos",
  "3:38": "Hostage",
};
const CODE_LETTERS = 0x3976;
/**
 * A code's campaign (from 1), or 0 when it is not a true one ($3A58): the letters' sum is a multiple of
 * 26; the first and the sixth hold the campaign and the last figure of the score, those between the
 * score's four figures, moved on by four for each campaign.
 */
export function desertCode(rom: Uint8Array, letters: string): number {
  if (!/^[A-Z]{7}$/.test(letters)) return 0;
  const order = text(rom, CODE_LETTERS, 26);
  const at = [...letters].map((c) => order.indexOf(c));
  const word = (at[0] - at[5]) / 2;
  const last = (at[0] + at[5] - 8) / 2;
  const figures = at.slice(1, 5).map((n) => n - (word - 1) * 4);
  const sum = [...letters].reduce((a, c) => a + c.charCodeAt(0) - 65, 0);
  if (sum % 26 !== 0 || !Number.isInteger(word) || word < 1 || word > 3) return 0;
  if (figures.some((n) => n < 0 || n > 9) || figures[3] !== last) return 0;
  return Number(figures.join("")) < word * 2000 ? word + 1 : 0;
}

/** What a placement does: its mission byte pair at +$16, and the danger zones its word at `zone` names. */
function desertEffects(rom: Uint8Array, ram: Uint8Array, placement: number, zone: number, row: number): Effect[] {
  const out: Effect[] = [];
  const mission = s8(rom, placement + 0x16);
  if (mission) out.push({ pickup: mission < 0, mission: { number: Math.abs(mission) / 2, add: s8(rom, placement + 0x17) } });
  const from = u16(rom, placement + zone);
  const header = u32(ram, 0x24ba);
  if (from && row > 0 && inRom(rom, header, 0x62)) {
    const ends: number[] = [];
    let at = u32(rom, header + 0x5e) + from - 14;
    for (let n = 0; n < 16 && inRom(rom, at, 14); n++, at += 14) {
      ends.push(...cellsOf(rom, at + 2));
      if (!(rom[at] & 0x80)) break;
    }
    out.push({ pickup: false, ends });
  }
  return out;
}

export const DESERT_TACTICS: TacticsFacts = {
  objects: DESERT_OBJECTS,
  campaign: 0x109a,
  pointer: 0x251c,
  position: 0x28,
  weapons: [0x3a, 0x3e, 0x42],
  gunNames: DESERT_GUNS,
  freeAt: null,
  clock: 0x19f0,
  burns: null,
  speed: 2.2,
  zones: { maps: [0x24c6, 0x24ca], row: 0x24ce, header: 0x24ba },
  progress: 0x10c2,
  losses: { list: 0x2d6ac, left: 0x10f6 },
  // They fire from 122 at most.
  nearBy: 200,
  // Its square is what $D468 gives.
  far: (dx, dy) => Math.hypot(dx / 2, dy),
  className(rom, n, campaign) {
    const known = DESERT_STANDS_FOR[`${campaign}:${n}`] ?? DESERT_NAMES[n];
    if (known) return known;
    const at = n > 0 && n < 61 ? u32(rom, 0x2bc3e + n * 4) : 0;
    return inRom(rom, at) ? DESERT_TACTICS.properly(text(rom, at + 3)) : "";
  },
  // As the Mission page names them (their pages in the ROM hold these numbers).
  kindNames: { 2: "Aphid SAM", 3: "Speedboat", 4: "Helicopter" },
  ownNames: {
    0x956ce: "Scud launcher",
    0x94f82: "the bunker with your co-pilot",
    0x94fc4: "the oil tanks with the commandos",
    0x59c02: "Oil pipe",
  },
  // Its first briefing says to take them in order, and the oil fields are under attack from the start.
  zonesFirst: false,
  properly: (name) => (/^[A-Z][a-z]+ [A-Z][a-z]+/.test(name) ? name[0] + name.slice(1).toLowerCase() : name.replace(/^MIA'S$/i, "MIAs")),
  thingEffects(rom, ram, t, row) {
    if (ram[t.at + 0x26]) return [];
    const effects = desertEffects(rom, ram, u32(ram, t.at), 0x22, row);
    // Each commando landed at the oil tanks counts ($DB40); their briefing says a team of six.
    if (rom[t.record + 0xf] === 0x4b) for (const e of effects) if (e.mission) e.mission.add = 6;
    return effects;
  },
  structureEffects: (rom, ram, s, row) => desertEffects(rom, ram, u32(ram, s.at + 0x10), 0x1c, row),
  isFuel: (t) => t.kind === 0x0c,

  // $E144: where people are set down, not winched up.
  isLanding: (t) => LANDINGS.has(t.record),
  mend: 0x1b14,
  copilots: (rom) =>
    [0, 1, 2, 3, 4].map((i) => ({
      name: text(rom, u32(rom, 0xef4 + i * 4) + 3),
      reach: Math.round(Math.sqrt(15000 + s16(rom, 0x374 + i * 2))),
      winch: Math.round(Math.sqrt(0x200 + s16(rom, 0x37e + i * 2))),
    })),
  crewChosen: 0x107e,
  // The most the winch lets on board is six ($DEAC); the full armour is set at $49CE.
  crafts: (rom) => [
    {
      code: 0,
      name: "Helicopter",
      armour: u16(rom, 0x49d0),
      seats: 6,
      guns: gunsOf(rom, DESERT_HELICOPTER).map((g, i) => ({ ...g, name: DESERT_GUNS[i] })),
      free: false,
    },
  ],
  craftAt: null,
  code: { at: 0x1074, length: 7, campaignOf: desertCode },
};
