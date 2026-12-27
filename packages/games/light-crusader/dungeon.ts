// Holds spoilers. The dungeon as the cartridge keeps it: every room's things (chests, keys, switches,
// lamps), the ways between rooms and what holds each one shut, and the shortest way from room to room
// with what the player has now. Pure: the cartridge and work RAM in, never a write.
//
// A room's list is a word per thing (bit 15: a word follows that says what is in it or what it waits
// for), then its place. A gate or door leaf is followed by the thing that works it. What is waited for
// is a code the whole program shares (US $01B250): $20xx a thing carried, gear or a scroll owned,
// $Dxxx an event that happened, $Bxxx how far the story is, $E0xx the state of the room.

import { s16, u16, u32 } from "../shared/bytes.ts";
import { STORY, VISITED } from "./floormap.ts";
import type { ThingKind } from "./floormap.ts";
import { ITEMS, ITEMS_LEN } from "./panels.ts";

const OWNED = 0xf134;
const EVENTS = 0xf200;

/** Things of a room, by the game's own number. */
export const THING = {
  chest: 0x3010,
  hiddenChest: 0x3074,
  /** Before a chest: the event that says it was opened. */
  opened: 0x3071,
  switch: 0x3016,
  /** After a leaf: what it waits for. The second starts open once that is so. */
  gate: 0x3015,
  gateDone: 0x3017,
  item: 0x3019,
  gold: 0x3078,
  /** Puts another thing on top of the one before it: its number, and in `y` that thing's own word. */
  onTop: 0x3053,
  wallBox: 0x3002,
  plate: 0x3011,
  barrel: 0x3006,
  bomb: 0x303e,
  candle: 0x3001,
  fountain: 0x3003,
  barrier: 0x3030,
  gravestone: 0x3014,
  save: 0x4001,
  teleporter: 0x4006,
} as const;
/** Iron gates, slab doors, hidden doors and bars: a blast opens the first three. */
const LEAVES = [0x300c, 0x3013, 0x300d, 0x3041, 0x3059, 0x3063];
export const HIDDEN_DOOR = 0x300d;
/** Ways from the room of the crystal into the eight worlds are the crystal's, not doors. */
const WORLD_DOOR = 0x400d;
const FALL = 0x4008;
export const CRYSTAL_ROOM = 0x500;
export const CASTLE_TELEPORTER = 0x006;
/** Waits for a thing nobody is given: these doors stay out of everything. */
const NEVER = 0x203a;
const FOUR_ORBS_TAKEN = 0xb02c;

export interface Thing {
  kind: number;
  /** What is in it or what it waits for; -1 when the list says nothing. */
  id: number;
  x: number;
  y: number;
}
export type Side = "upper left" | "upper right" | "lower left" | "lower right";
export interface Way {
  to: number;
  kind: number;
  x: number;
  y: number;
  side: Side | null;
  /** The leaf in it, 0 for an open way, and what that leaf waits for, 0 when that is no simple thing. */
  leaf: number;
  waits: number;
}
export interface Dungeon {
  things: Map<number, Thing[]>;
  ways: Map<number, Way[]>;
}

const isDoor = (t: Thing) => (t.kind & 0xf000) === 0x4000 && t.id >= 0;
const SIDES: Record<number, Side> = { 0: "lower left", 4: "upper left", 8: "upper right", 12: "lower right" };

/** The dungeon of any of the four releases, or null for a cartridge that keeps none here. */
export function readDungeon(rom: Uint8Array | null | undefined): Dungeon | null {
  if (!rom || rom.length < 0x200000) return null;
  let table = 0;
  for (let at = 0x6000; at < 0x8000 && !table; at += 2)
    if (u32(rom, at) === 0x41fa0014 && u32(rom, at + 4) === 0xb0586408) table = at + 0x16;
  if (!table || u16(rom, table) !== 8) return null;
  const things = new Map<number, Thing[]>();
  const pair = new Map<number, number>();
  for (let floor = 0; floor < 8; floor++) {
    const rooms = u32(rom, table + 2 + floor * 4);
    if (rooms < 0x200 || rooms > rom.length - 0x1000) return null;
    const count = u16(rom, rooms - 2);
    if (count > 64) return null;
    for (let r = 0; r < count; r++) {
      const list: Thing[] = [];
      let p = rooms + r * 4 + 2;
      p += u16(rom, p);
      for (let n = 0; n < 200 && u16(rom, p) !== 0xffff; n++) {
        const word = u16(rom, p);
        const more = word & 0x8000 ? 2 : 0;
        const t = { kind: word & 0x7fff, id: more ? u16(rom, p + 2) : -1, x: u16(rom, p + 2 + more), y: u16(rom, p + 4 + more) };
        const under = list.at(-1);
        if (t.kind === THING.onTop && under) list.push({ kind: t.id, id: t.y, x: under.x, y: under.y });
        else list.push(t);
        p += 6 + more;
      }
      things.set((floor << 8) | r, list);
    }
    let p = rooms - 4;
    p += s16(rom, p);
    for (let n = u16(rom, p); n > 0; n--, p += 4) {
      const [a, b] = [u16(rom, p + 2) & 0xfff, u16(rom, p + 4) & 0xfff];
      if (!pair.has(a)) pair.set(a, b);
      if (!pair.has(b)) pair.set(b, a);
    }
  }
  const roomOf = new Map<number, number>();
  for (const [room, list] of things) for (const t of list) if (isDoor(t)) roomOf.set(t.id & 0xfff, room);

  const ways = new Map<number, Way[]>();
  for (const [room, list] of things) {
    const out: Way[] = [];
    for (const t of list) {
      if (!isDoor(t) || t.kind === THING.save || t.kind === THING.teleporter || t.kind === 0x4009) continue;
      const to = roomOf.get(pair.get(t.id & 0xfff) ?? -1);
      if (to === undefined || to === room || to >> 8 === 7) continue;
      const walls = t.kind === 0x4000 || t.kind === 0x4004 || t.kind === 0x400e;
      out.push({
        to,
        kind: t.kind,
        x: t.x,
        y: t.y,
        side: walls ? SIDES[t.id >> 12]! : null,
        leaf: 0,
        waits: t.kind === FALL ? FOUR_ORBS_TAKEN : 0,
      });
    }
    list.forEach((t, i) => {
      const near = (w: Way) => Math.abs(w.x - t.x) + Math.abs(w.y - t.y) < 36;
      if (t.kind === THING.barrier) for (const w of out) if (near(w)) w.waits = t.id;
      if (!LEAVES.includes(t.kind)) return;
      const way = out.find((w) => near(w));
      if (!way || way.leaf) return;
      way.leaf = t.kind;
      const by = list[i + 1];
      if (by && (by.kind === THING.gate || by.kind === THING.gateDone)) way.waits = by.id;
    });
    ways.set(
      room,
      out.filter((w) => w.waits !== NEVER),
    );
  }
  const hub = ways.get(CRYSTAL_ROOM);
  if (hub)
    for (const [room, list] of things)
      for (const t of list)
        if (t.kind === WORLD_DOOR && t.id >= 0 && room !== 0x505)
          hub.push({ to: room, kind: WORLD_DOOR, x: 264, y: 264, side: null, leaf: 0, waits: 0 });
  return { things, ways };
}

export const visited = (ram: Uint8Array, room: number): boolean =>
  room < 0x100 || (ram[VISITED + (room >> 8) * 8 + ((room & 0x3f) >> 3)]! & (1 << (room & 7))) !== 0;

/** Whether something waited for is so. Null for what only the room itself can tell. */
export function holds(ram: Uint8Array, code: number): boolean | null {
  const n = code & 0xfff;
  if (code >> 12 === 0xb) return ram[STORY]! >= n;
  if (code >> 12 === 0xd) return (ram[EVENTS + (n >> 3)]! & (1 << (n & 7))) !== 0;
  if (code >> 12 !== 2) return null;
  const id = code & 0xff;
  if (id >= 0x40) return (ram[OWNED + ((id - 0x40) >> 3)]! & (1 << (id & 7))) !== 0;
  return ram.subarray(ITEMS, ITEMS + ITEMS_LEN).includes(id);
}

const shut = (ram: Uint8Array, w: Way) => w.waits !== 0 && holds(ram, w.waits) === false;

/** The doors to go through from `from` to `to`, the nearest of them all: closed ones only when there is no other way. */
export function route(d: Dungeon, ram: Uint8Array, from: number, to: readonly number[]): Way[] | null {
  const pads = [...d.things].filter(([, list]) => list.some((t) => t.kind === THING.teleporter)).map(([room]) => room);
  const next = (room: number): Way[] => {
    const out = d.ways.get(room) ?? [];
    if (!pads.includes(room)) return out;
    const pad = d.things.get(room)!.find((t) => t.kind === THING.teleporter)!;
    return [
      ...out,
      ...pads
        .filter((p) => p !== room && visited(ram, p))
        .map((p) => ({ to: p, kind: THING.teleporter, x: pad.x, y: pad.y, side: null, leaf: 0, waits: 0 })),
    ];
  };
  for (const strict of [true, false]) {
    const came = new Map<number, { room: number; way: Way } | null>([[from, null]]);
    const queue = [from];
    for (let room = queue.shift(); room !== undefined; room = queue.shift()) {
      if (to.includes(room)) {
        const out: Way[] = [];
        for (let step = came.get(room); step; step = came.get(step.room)) out.unshift(step.way);
        return out;
      }
      for (const way of next(room)) {
        if (came.has(way.to) || (strict && shut(ram, way))) continue;
        came.set(way.to, { room, way });
        queue.push(way.to);
      }
    }
  }
  return null;
}

/** A door in words, told apart from the others on its side. */
export function doorName(d: Dungeon, room: number, way: Way): string {
  if (way.kind === THING.teleporter) return "the teleporter";
  if (way.kind === WORLD_DOOR || way.kind === 0x400c) return "the crystal";
  if (!way.side) return way.kind === FALL ? "the way down by the orb" : "the stairs";
  const same = (d.ways.get(room) ?? []).filter((w) => w.side === way.side).sort((a, b) => a.x - a.y - (b.x - b.y));
  const place =
    same.length < 2 ? "" : same.length === 2 ? ["left", "right"][same.indexOf(way)] : ["left", "middle", "right"][same.indexOf(way)];
  return `the ${way.leaf === HIDDEN_DOOR ? "hidden " : ""}door at the ${way.side}${place ? `, the ${place} one` : ""}`;
}

/** Chests of a room with what is in them, less the ones opened. Food comes back, and is not told of. */
export function chests(d: Dungeon, ram: Uint8Array, room: number): { id: number; x: number; y: number; open: boolean }[] {
  const list = d.things.get(room) ?? [];
  return list.flatMap((t, i) => {
    if (t.kind !== THING.chest && t.kind !== THING.hiddenChest) return [];
    const after = list[i + 1];
    const open = after?.kind === THING.opened ? holds(ram, after.id) : (t.id & 0xfff) >= 0x27 || t.id >= 0xd000 ? holds(ram, t.id) : false;
    return [{ id: t.id, x: t.x, y: t.y, open: open === true }];
  });
}

/** What is worth a mark on the map, room by room, in the rooms' own measure. */
export function marksIn(d: Dungeon, ram: Uint8Array, room: number): { kind: ThingKind; x: number; y: number }[] {
  const out: { kind: ThingKind; x: number; y: number }[] = chests(d, ram, room).map((c) => ({
    kind: c.open ? "opened" : c.id >= 0x2028 && c.id <= 0x202d ? "key" : "chest",
    x: c.x,
    y: c.y,
  }));
  const plain: Record<number, ThingKind> = {
    [THING.switch]: "switch",
    [THING.wallBox]: "switch",
    [THING.save]: "save",
    [THING.fountain]: "fountain",
  };
  for (const t of d.things.get(room) ?? []) {
    const kind = plain[t.kind];
    // A box and what it works stand as two things in one place.
    if (kind && !out.some((o) => o.kind === kind && Math.abs(o.x - t.x) + Math.abs(o.y - t.y) < 64)) out.push({ kind, x: t.x, y: t.y });
  }
  for (const w of d.ways.get(room) ?? []) if (shut(ram, w)) out.push({ kind: "lock", x: w.x, y: w.y });
  return out;
}
