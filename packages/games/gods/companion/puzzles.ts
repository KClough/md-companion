// What the level waits for, read from the game's own list of puzzles in work RAM: a hundred records a level
// ($FFB01A), each with up to three conditions, a place and a result ($462C), started by the block the hero
// stands on ($77A8). So a page can say what is wanted where, and what of it is true now. No page in here.
import { u16, u32 } from "../../shared/bytes.ts";
import { name, WEAPON } from "./shop.ts";

type At = [number, number];
export interface Need {
  text: string;
  ok: boolean;
  /** Where on the map it is, when it has a place. */
  at?: At;
}
export interface Spot {
  id: number;
  /** A bonus or a help the game keeps to itself; else a part of the way: a door, a key, a trap. */
  secret: boolean;
  title: string;
  /** Where the hero has to stand. */
  places: At[];
  needs: Need[];
  /** Where it happens, and where a door leads. */
  to?: At;
  leads?: At;
  /** The thing it brings, for its picture. */
  brings?: number;
}
export interface Thing {
  id: number;
  at: At;
  secret: boolean;
}

/** The blocks of the map: 128 by 64, each 32 by 16 pixels, with the number of the place they belong to. */
const MAP = 0x885e;
const PLACES = 0x502a;
const PLACE_COUNT = 253;
const RECORDS = 0xb01a;
const RECORD = 24;
const SWITCHES = 0x62f6;
const THINGS = 0x4342;
const KINDS = 0xf8c2;
const BAG = 0xf22e;
/** The clock some of them look at: frames since it was set to nothing, and frames a second. */
const CLOCK = 0xf2aa;
const RATE = 0xeec0;
const TRAPS = [0x32, 0x75, 0x82];
const STONES = [0x3e, 0x76, 0x78, 0x7a];

const used = (ram: Uint8Array, place: number) => u16(ram, PLACES + place * 4) >= 0x8000;
/** 0 for use at once, 1 treasure, 2 to carry, 3 switches, 4 traps and blocks. */
const kind = (ram: Uint8Array, id: number) => u16(ram, KINDS + id * 10 + 4);
export const seconds = (ram: Uint8Array): number => Math.floor(u32(ram, CLOCK) / Math.max(1, u16(ram, RATE)));

/** Spots near enough to be one mark on the map, with the spots it stands for. */
export interface Mark {
  at: At;
  spots: Spot[];
}
export function marks(spots: Spot[]): Mark[] {
  const out: Mark[] = [];
  for (const spot of spots)
    for (const at of spot.places) {
      const near = out.find((m) => far(m.at, at) < 40);
      if (!near) out.push({ at, spots: [spot] });
      else if (!near.spots.includes(spot)) near.spots.push(spot);
    }
  return out;
}

/** The blocks of each place gathered into spots a hand's breadth apart, in pixels of the level. */
function cells(ram: Uint8Array): Map<number, At[]> {
  const out = new Map<number, [number, number, number][]>();
  for (let i = 0; i < 128 * 64; i++) {
    const place = ram[MAP + i]! - 3;
    if (place < 0) continue;
    const [x, y] = [(i % 128) * 32 + 16, (i >> 7) * 16 + 8];
    const spots = out.get(place) ?? out.set(place, []).get(place)!;
    const near = spots.find((s) => Math.hypot(s[0] / s[2] - x, s[1] / s[2] - y) < 64);
    if (near) {
      near[0] += x;
      near[1] += y;
      near[2]++;
    } else spots.push([x, y, 1]);
  }
  return new Map([...out].map(([place, spots]) => [place, spots.map(([x, y, n]): At => [Math.round(x / n), Math.round(y / n)])]));
}

export function things(ram: Uint8Array): Thing[] {
  const out: Thing[] = [];
  for (let i = 0; i < 200; i++) {
    const at = THINGS + i * 8;
    const id = u16(ram, at + 4);
    if (id >= WEAPON + 11 || (id < WEAPON && (id >= 0x82 || kind(ram, id) > 2))) continue;
    out.push({ id, at: [u16(ram, at), u16(ram, at + 2)], secret: id >= WEAPON || kind(ram, id) < 2 });
  }
  return out;
}

const nearest = (all: At[], to: At): At | undefined =>
  all.reduce<At | undefined>((best, at) => (!best || far(at, to) < far(best, to) ? at : best), undefined);
export const far = (a: readonly number[], b: readonly number[]): number => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!);

interface Result {
  title: string;
  secret: boolean;
  to?: At;
  leads?: At;
  brings?: number;
}

export function puzzles(rom: Uint8Array, ram: Uint8Array): Spot[] {
  const where = cells(ram);
  const lying = things(ram);
  const record = (place: number) => (u16(ram, PLACES + place * 4) === 3 ? RECORDS + u16(ram, PLACES + place * 4 + 2) * RECORD : 0);
  const called = (id: number) => name(rom, ram, id);
  const triggers = Array.from({ length: PLACE_COUNT }, (_, place) => place).filter((place) => record(place));

  /** The place a thing comes from when it does not lie about yet. */
  const source = (id: number): At | undefined => {
    for (const place of triggers) {
      const r = record(place);
      if (where.has(place) && (u16(ram, r + 16) & 0x7fff) === 0 && u16(ram, r + 18) === id) return [u16(ram, r + 12), u16(ram, r + 14)];
    }
  };

  /** One condition; null when it can no longer come true, or never can. */
  function need(what: number, n: number, from: At): Need | null | undefined {
    const inBag = () => [0, 2, 4, 6].some((i) => u16(ram, BAG + i) === n);
    const inHand = () => [0xef8c, 0xf01e, 0xf0b0].some((at) => u16(ram, at) === n);
    switch (what) {
      case 0:
        return undefined;
      case 1: {
        const at = nearest(
          lying.filter((t) => t.id === n).map((t) => t.at),
          from,
        );
        return { text: `Carry: ${called(n)}`, ok: inBag(), ...(inBag() ? {} : { at: at ?? source(n) }) };
      }
      case 2:
        return { text: `Do not carry: ${called(n)}`, ok: !inBag() };
      case 3:
        return { text: `Weapon: ${called(WEAPON + n)}`, ok: inHand() };
      case 4:
        return { text: `Not the weapon: ${called(WEAPON + n)}`, ok: !inHand() };
      case 5:
      case 6: {
        const done = used(ram, n - 1);
        if (what === 6)
          return done
            ? null
            : {
                text: record(n - 1) ? "Not after the puzzle here" : "Before you go past this mark",
                ok: true,
                at: nearest(where.get(n - 1) ?? [], from),
              };
        const at = nearest(where.get(n - 1) ?? [], from);
        // A place nothing leads to is set off by another record: only its being done can be told.
        return {
          text: !at ? "First: another secret" : record(n - 1) || done ? "First the puzzle here" : "First go past this mark",
          ok: done,
          ...(at ? { at } : {}),
        };
      }
      case 7:
        return { text: `Energy over ${n} of 24`, ok: u16(ram, 0xef3e) > n && u16(ram, 0xef3e) < 0x8000 };
      case 8:
        return { text: `Energy under ${n} of 24`, ok: (u16(ram, 0xef3e) << 16) >> 16 < n };
      case 9:
        return { text: `After ${n * 5} seconds. Now ${seconds(ram)}`, ok: n * 5 < seconds(ram) };
      case 10:
        return { text: `Within ${n * 5} seconds. Now ${seconds(ram)}`, ok: n * 5 > seconds(ram) };
      case 11:
      case 12: {
        const at = SWITCHES + n * 6;
        const [x, y, id] = [u16(ram, at), u16(ram, at + 2), u16(ram, at + 4)];
        if (n > 63 || id >= 0x82 || kind(ram, id) !== 3) return null;
        const on = (id & 1) === 1;
        const stone = STONES.includes(id & 0xfe);
        const text = `${stone ? "Loose stone" : [0x1a, 0x1b].includes(id) ? "Button" : "Lever"} ${what === 11 ? "on" : "off"}`;
        return { text, ok: on === (what === 11), at: [x + 8, y + 8] };
      }
      case 13:
      case 14: {
        let score = 0;
        for (let i = 0xef87; i >= 0xef81; i -= 2) score = score * 100 + 10 * (ram[i]! >> 4) + (ram[i]! & 15);
        return { text: `Score ${what === 13 ? "over" : "under"} ${n * 5000}`, ok: what === 13 ? score > n * 5000 : score < n * 5000 };
      }
      case 15:
        return { text: `Spare lives: ${n + 1} or more`, ok: u16(ram, 0xf1cc) > n };
      case 16:
        return { text: n === 1 ? "No spare lives" : `Spare lives: under ${n}`, ok: u16(ram, 0xf1cc) < n };
    }
    return null;
  }

  function result(r: number): Result | null {
    const [x, y, act, n] = [u16(ram, r + 12), u16(ram, r + 14), u16(ram, r + 16) & 0x7fff, u16(ram, r + 18)];
    const to: At = [x + 8, y + 8];
    switch (act) {
      case 0: {
        if (n >= 0x82 && n < WEAPON) return null;
        const sort = kind(ram, n);
        if (TRAPS.includes(n)) return { title: "Sets a trap", secret: false, to };
        if (sort === 3) return { title: "A lever comes out", secret: false, to, brings: n };
        if (sort > 3) return null;
        return { title: `Brings: ${called(n)}`, secret: sort < 2, to, brings: n };
      }
      case 1:
        return { title: `Brings: ${called(WEAPON + n)}`, secret: true, to, brings: WEAPON + n };
      case 2:
        return { title: "Opens the door", secret: false, to: [x + 16, y + 24] };
      case 3:
      case 4:
        return { title: "Opens a way in", secret: false, to, leads: [(n >> 8) * 32 + 16, (n & 255) * 16 + 24] };
      case 6: {
        // $492A: whatever stands within 12 pixels goes.
        for (let i = 0; i < 200; i++) {
          const at = THINGS + i * 8;
          const id = u16(ram, at + 4);
          if (id >= 0x82 || kind(ram, id) !== 4 || Math.abs(u16(ram, at) - x) > 12 || Math.abs(u16(ram, at + 2) - y) > 12) continue;
          return { title: TRAPS.includes(id) ? "Takes a trap away" : "Clears the way", secret: false, to };
        }
        return null;
      }
      case 7:
        return { title: "Opens a trap door", secret: false, to: [x + 16, y + 8] };
      case 8:
        return { title: "Shuts a trap door", secret: false, to: [x + 16, y + 8] };
      case 9:
        return { title: "Shuts the door", secret: false, to: [x + 16, y + 24] };
      case 10:
        return { title: `Takes away: ${called(WEAPON + n)}`, secret: false };
    }
    return null;
  }

  const out: Spot[] = [];
  const same = (a: Spot, b: Spot) =>
    a.title === b.title && JSON.stringify(a.needs) === JSON.stringify(b.needs) && far(a.places[0]!, b.places[0]!) < 48;
  for (const place of triggers) {
    const places = where.get(place);
    if (!places) continue;
    const needs: Need[] = [];
    let at = place;
    let got: Result | null = null;
    let lost = false;
    // One record may only start another ($772E): its conditions count too.
    for (let deep = 0; deep < 5 && !lost; deep++) {
      const r = record(at);
      if (!r) break;
      for (let i = 0; i < 3; i++) {
        const one = need(u16(ram, r + i * 4), u16(ram, r + i * 4 + 2), places[0]!);
        if (one === null) lost = true;
        else if (one && !needs.some((k) => k.text === one.text && far(k.at ?? [0, 0], one.at ?? [0, 0]) < 1)) needs.push(one);
      }
      if ((u16(ram, r + 16) & 0x7fff) !== 5) {
        got = result(r);
        break;
      }
      at = u16(ram, r + 18) - 1;
      if (at < 0 || at >= PLACE_COUNT) break;
    }
    if (lost || !got) continue;
    const spot: Spot = { id: place, places, needs, ...got };
    // A row of spikes is taken away by a row of records, one for each.
    if (!out.some((s) => same(s, spot))) out.push(spot);
  }
  return out;
}
