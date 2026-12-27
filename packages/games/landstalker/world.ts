// Holds spoilers. The island as the cartridge keeps it: every room's floor, the doors between rooms,
// falls and ladders, what stands in each room, chests, shops, and the flags that change them. The
// places and the shapes of these tables are facts from the public US disassembly
// (github.com/lordmir/landstalker_disasm, metadata/rom_assets.csv and code/maps), read again and
// checked on the cartridge here. Pure: the cartridge and work RAM in, never a write.

import { u16, u32 } from "../shared/bytes.ts";

/** Work RAM. */
export const FLAGS = 0x1000;
export const BAG = 0x1040;
export const CHESTS_OPEN = 0x1080;
export const SEEN = 0x10c0;
export const ROOMS = 816;

/** Where the tables lie. In the French cartridge some sit a few bytes earlier, the bytes the same. */
interface Places {
  rooms: number;
  exits: number;
  falls: number;
  climbs: number;
  scriptLengths: number;
  scripts: number;
  variants: number;
  seen: number;
  chestOffsets: number;
  chests: number;
  spriteOffsets: number;
  sprites: number;
  enemies: number;
  cleared: number;
  doorSprites: number;
  trees: number;
  doorSwaps: number;
  treeWarps: number;
  stocks: number;
  items: number;
  names: number;
  prices: number;
}
const SHARED = {
  rooms: 0xa0a12,
  exits: 0x11cea2,
  falls: 0xa1a8,
  climbs: 0xa35a,
  scriptLengths: 0x9b058,
  scripts: 0x9b458,
  variants: 0xa3d8,
  seen: 0xc74e,
  chestOffsets: 0x9e78e,
  chests: 0x9eabe,
  doorSwaps: 0x50b8,
  treeWarps: 0x5102,
  stocks: 0x9d18,
};
const placesAt = (shift: number, items: number, names: number, prices: number): Places => ({
  ...SHARED,
  spriteOffsets: 0x1b090 - shift,
  sprites: 0x1b932 - shift,
  enemies: 0x1b6f0 - shift,
  cleared: 0x1a9be - shift,
  doorSprites: 0x1aacc - shift,
  trees: 0x1aba8 - shift,
  items,
  names,
  prices,
});
const US = placesAt(0, 0x29304, 0x29732, 0x24d34);
const FRENCH = placesAt(0xc, 0x28eea, 0x293c0, 0x24dd4);

/** A door, a hole or a ladder: from a cell of one room to a cell of another. */
export interface Way {
  to: number;
  kind: "door" | "fall" | "climb";
  x: number;
  y: number;
  /** Where one arrives; -1 for a fall or a climb, which keep the cell. */
  tx: number;
  ty: number;
}
export interface Thing {
  /** Its place in the room's list, from 0. */
  n: number;
  type: number;
  x: number;
  y: number;
  z: number;
  /** A chest's own number, -1 for anything else. */
  chest: number;
  /** The number of the script it runs. */
  script: number;
}
/** A room's floor: `cols` x `rows` cells, each the game's word (high nibble: walls, next: height, low byte: kind). */
export interface Floor {
  left: number;
  top: number;
  cols: number;
  rows: number;
  cells: Uint16Array;
}
export const CHEST = 0x12;
export const ITEM = 0xc0;
export const LOCKED_DOOR = 0x6c;
/** Kinds of floor, the low bits of a cell. */
export const PIT = 7;
const LADDERS = [11, 12];
const KEYHOLES = [26, 27, 28];
export const WALL = 0x4000;
/** From a cell of a door to the same cell of the packed floor. */
export const INSET = 12;

/** How many bytes a script's step takes where that is not one; every script of the game divides evenly by it. */
const TWO = [
  0x00, 0x01, 0x11, 0x12, 0x26, 0x2c, 0x30, 0x31, 0x33, 0x34, 0x36, 0x3a, 0x3b, 0x3c, 0x3d, 0x47, 0x4c, 0x4e, 0x4f, 0x50, 0x57, 0x5a, 0x5d,
  0x5f, 0x60, 0x61, 0x62, 0x63, 0x64, 0x65, 0x66,
];
const THREE = [0x2a, 0x41, 0x42, 0x43, 0x46, 0x48, 0x4b, 0x59];

class Bits {
  rom: Uint8Array;
  p: number;
  bit = 0;
  constructor(rom: Uint8Array, p: number) {
    this.rom = rom;
    this.p = p;
  }
  one(): number {
    const v = (this.rom[this.p]! >> (7 - this.bit)) & 1;
    if (++this.bit === 8) {
      this.bit = 0;
      this.p++;
    }
    return v;
  }
  read(n: number): number {
    let v = 0;
    for (; n > 0; n--) v = v * 2 + this.one();
    return v;
  }
}

/** The floor grid of a packed room. The two picture layers before it are walked over, not kept. */
function unpackFloor(rom: Uint8Array, start: number): Floor | null {
  const b = new Bits(rom, start);
  const left = b.read(8),
    top = b.read(8),
    w = b.read(8) + 1,
    total = 2 * ((b.read(8) + 1) >> 1) * w;
  const second = b.read(10);
  let low = b.read(10),
    high = second;
  const dict = Array.from({ length: 8 }, () => b.read(12));
  // Where a run starts, and whether it copies (1) or is written out (2).
  const marks = new Uint8Array(total + 1);
  for (let pos = -1; ; ) {
    let zeros = 0;
    while (!b.one()) if (++zeros > 16) return null;
    pos += zeros ? (1 << zeros) + b.read(zeros) : 1;
    if (pos >= total) break;
    const kind = b.read(3);
    let mark = kind === 0 ? 2 : 1;
    if (kind >= 6 && dict[((kind & 1) << 2) | b.read(2)] === 0xffff) mark = 2;
    marks[pos] = mark;
    if (!b.one()) continue;
    let zig = b.one();
    for (let p = pos; ; ) {
      do {
        p += w + zig;
        if (p < total) marks[p] = mark;
      } while (b.one());
      if (!b.one()) break;
      zig ^= 1;
    }
  }
  const length = (n: number) => 32 - Math.clz32(n);
  for (let i = 0, copy = false; i < total; i++) {
    if (marks[i]) copy = marks[i] === 1;
    if (copy) continue;
    if (b.one()) {
      if (b.one()) high++;
      else low++;
    } else {
      const far = b.one();
      b.read(length(far ? high - second : low));
    }
  }
  let p = b.bit ? b.p + 1 : b.p;
  const cols = rom[p++]!,
    rows = rom[p++]!;
  if (!cols || !rows || cols > 74 || rows > 74) return null;
  const cells = new Uint16Array(cols * rows);
  for (let i = 0; i < cells.length; ) {
    const v = u16(rom, p);
    p += 2;
    let run = 1,
      more = 255;
    while (more === 255) run += more = rom[p++]!;
    if (p > rom.length) return null;
    cells.fill(v, i, (i += run));
  }
  return { left, top, cols, rows, cells };
}

export class World {
  readonly rom: Uint8Array;
  readonly p: Places;
  readonly ways = new Map<number, Way[]>();
  /** A room as it is after some event: the room it stands for, and the flag that says so. */
  readonly variants: { base: number; room: number; flag: number }[] = [];
  private readonly floors = new Map<number, Floor | null>();
  private readonly scriptAt: number[] = [];
  private readonly reached = new Map<number, Uint8Array>();

  constructor(rom: Uint8Array, p: Places) {
    this.rom = rom;
    this.p = p;
    const add = (from: number, way: Way) => {
      const list = this.ways.get(from) ?? [];
      list.push(way);
      this.ways.set(from, list);
    };
    for (let e = p.exits; !(rom[e]! & 0x80); e += 8) {
      const a = u16(rom, e) & 0x3ff,
        c = u16(rom, e + 4) & 0x3ff;
      const [ax, ay, cx, cy] = [rom[e + 2]!, rom[e + 3]!, rom[e + 6]!, rom[e + 7]!];
      add(a, { to: c, kind: "door", x: ax, y: ay, tx: cx, ty: cy });
      add(c, { to: a, kind: "door", x: cx, y: cy, tx: ax, ty: ay });
    }
    for (const [table, kind] of [
      [p.falls, "fall"],
      [p.climbs, "climb"],
    ] as const)
      for (let e = table; !(rom[e]! & 0x80); e += 4) add(u16(rom, e), { to: u16(rom, e + 2), kind, x: -1, y: -1, tx: -1, ty: -1 });
    for (let e = p.variants; !(rom[e]! & 0x80); e += 6)
      this.variants.push({ base: u16(rom, e), room: u16(rom, e + 2), flag: rom[e + 4]! * 8 + rom[e + 5]! });
  }

  floor(room: number): Floor | null {
    let f = this.floors.get(room);
    if (f === undefined) {
      f = room >= 0 && room < ROOMS ? unpackFloor(this.rom, u32(this.rom, this.p.rooms + room * 8)) : null;
      this.floors.set(room, f);
    }
    return f;
  }

  /** The room a changed room stands for: doors, falls and chests are kept under that one. */
  base(room: number): number {
    for (let hops = 0; hops < 8; hops++) {
      const v = this.variants.findLast((o) => o.room === room);
      if (!v) return room;
      room = v.base;
    }
    return room;
  }

  /** The room as it is now: some change for good after an event. */
  now(ram: Uint8Array, room: number): number {
    for (const v of this.variants) if (v.base === room && flag(ram, v.flag)) room = v.room;
    return room;
  }
  /** Every way out of a room as it is: a changed room has its own beside those of the room it stands for. */
  waysOf(room: number): Way[] {
    const base = this.base(room);
    const own = this.ways.get(room) ?? [];
    return base === room ? own : [...own, ...(this.ways.get(base) ?? [])];
  }

  things(room: number): Thing[] {
    const { rom, p } = this;
    const offset = u16(rom, p.spriteOffsets + room * 2);
    if (!offset) return [];
    const out: Thing[] = [];
    let chest = rom[p.chestOffsets + this.base(room)]!;
    for (let e = p.sprites + offset - 1, n = 0; rom[e] !== 0xff && n < 16; e += 8, n++) {
      const type = rom[e + 5]!;
      out.push({
        n,
        type,
        x: (rom[e]! & 63) + (rom[e + 3]! >> 7) / 2,
        y: (rom[e + 1]! & 63) + ((rom[e + 3]! >> 6) & 1) / 2,
        z: (rom[e + 6]! & 15) * 16 + (rom[e + 6]! & 0x40 ? 8 : 0),
        chest: type === CHEST ? chest++ : -1,
        script: ((rom[e + 4]! & 3) << 8) | rom[e + 7]!,
      });
    }
    return out;
  }
  walkedFrom(key: number): Uint8Array | undefined {
    return this.reached.get(key);
  }
  keepWalked(key: number, cells: Uint8Array): void {
    if (this.reached.size > 600) this.reached.clear();
    this.reached.set(key, cells);
  }

  /** The steps of a script: the command, then what goes with it. */
  script(n: number): number[][] {
    const { rom, p } = this;
    if (!this.scriptAt.length) {
      let at = p.scripts;
      for (let i = 0; i < 1024; i++) {
        this.scriptAt.push(at);
        at += rom[p.scriptLengths + i]!;
      }
    }
    const out: number[][] = [];
    const end = this.scriptAt[n]! + rom[p.scriptLengths + n]!;
    for (let at = this.scriptAt[n]!; at < end; ) {
      const step = rom[at]!;
      const size = TWO.includes(step) ? 2 : THREE.includes(step) ? 3 : step === 0x5b ? 5 : 1;
      out.push([...rom.subarray(at, at + size)]);
      at += size;
    }
    return out;
  }
  /** What a chest holds: an item's number, 63 for nothing. */
  inChest(chest: number): number {
    return this.rom[this.p.chests + chest]!;
  }
}

/** A cell of a room in the doors' own count, or WALL beyond its floor. */
export function cellAt(f: Floor, x: number, y: number): number {
  const i = x - INSET,
    j = y - INSET;
  return i < 0 || j < 0 || i >= f.cols || j >= f.rows ? WALL : f.cells[j * f.cols + i]!;
}

export function readWorld(rom: Uint8Array | null | undefined): World | null {
  if (!rom || rom.length < 0x200000) return null;
  // The first exit, the first foe and the first item of both checked cartridges, at the places used here.
  const fits = (p: Places) => u32(rom, p.exits) === 0x10001319 && u32(rom, p.enemies) === 0x3c020301 && u32(rom, p.items) === 0x09ff000f;
  const p = [US, FRENCH].find(fits);
  return p ? new World(rom, p) : null;
}

export const flag = (ram: Uint8Array, n: number): boolean => (ram[FLAGS + (n >> 3)]! & (1 << (n & 7))) !== 0;
export const chestOpen = (ram: Uint8Array, chest: number): boolean => (ram[CHESTS_OPEN + (chest >> 3)]! & (1 << (chest & 7))) !== 0;
/** The game's own mark that a room was entered. */
export function seen(w: World, ram: Uint8Array, room: number): boolean {
  const n = u16(w.rom, w.p.seen + room * 2);
  return (ram[SEEN + (n >> 3)]! & (1 << (n & 7))) !== 0;
}

/** The flag that says a way's lock is open, or -1 for a way that has none. */
export function lockOf(w: World, room: number, way: Way): number {
  const f = way.kind === "door" ? w.floor(room) : null;
  if (!f) return -1;
  const { rom, p } = w;
  const row = (table: number, fits: (last: number) => boolean) => {
    for (let e = table; !(rom[e]! & 0x80); e += 4) if ([room, w.base(room)].includes(u16(rom, e)) && fits(rom[e + 3]!)) return e;
    return -1;
  };
  const hole = KEYHOLES.indexOf(cellAt(f, way.x, way.y) & 63);
  if (hole >= 0) {
    const e = row(p.doorSwaps, (last) => ((last >> 3) & 15) === hole + 1);
    return e < 0 ? -1 : rom[e + 2]! * 8 + (rom[e + 3]! & 7);
  }
  const door = w.things(room).find((t) => t.type === LOCKED_DOOR && Math.abs(t.x - way.x) + Math.abs(t.y - way.y) < 5);
  const e = door ? row(p.doorSprites, (last) => (last & 31) === door.n) : -1;
  return e < 0 ? -1 : rom[e + 2]! * 8 + (rom[e + 3]! >> 5);
}

/** Warps between the big trees run only once both ends were found and the trees are well. */
const TREES_WELL = 0x127;
function treesShut(w: World, ram: Uint8Array, room: number, to: number): boolean {
  const { rom, p } = w;
  let a = -1,
    b = -1;
  for (let e = p.treeWarps; !(rom[e]! & 0x80); e += 4) {
    if (u16(rom, e) === room) a = rom[e + 2]! * 8 + (rom[e + 3]! & 7);
    if (u16(rom, e) === to) b = 1;
  }
  return a >= 0 && b >= 0 && !(flag(ram, TREES_WELL) && flag(ram, a) && flag(ram, a + 1));
}

/** Doors that are not there until something happened: the two rooms and the flag that says it did. */
const EVENTS: [number, number, number][] = [
  [172, 404, 0x1c5],
  [172, 410, 0x1c0],
  [172, 422, 0x1c2],
  [406, 411, 0x1c0],
  [171, 637, 0x139],
  [638, 645, 0x71],
  [667, 646, 0xa0],
  [533, 815, 0x21],
  [177, 176, 0x00],
  [480, 479, 0x13e],
  [160, 162, 0x04],
];
const GATES = [0x67, 0x68];

/** Whether a gate stands in a way: shut until the foes are beaten or a switch is worked, unless it opened for good. */
function gated(w: World, ram: Uint8Array, room: number, way: Way): boolean {
  const gate = w.things(room).find((t) => GATES.includes(t.type) && Math.abs(t.x - way.x) + Math.abs(t.y - way.y) < 4);
  if (!gate) return false;
  const { rom, p } = w;
  for (let e = p.cleared; !(rom[e]! & 0x80); e += 4)
    if (u16(rom, e) === room && gate.n >= (rom[e + 3]! & 31) && flag(ram, rom[e + 2]! * 8 + (rom[e + 3]! >> 5))) return false;
  return true;
}

/** One room gone through on the way: the way out of it, and what is known to be in between. */
export interface Leg extends Way {
  room: number;
  /** Walking and jumping alone do not lead there: a lift, a switch, a box or a fight is in between. */
  work: boolean;
  /** Locked, and not open yet. */
  locked: boolean;
  /** A gate stands in it that opens for work done in the room. */
  gate: boolean;
}

/**
 * The cells of a room walked to from one of them: a step or a jump up of one level, any drop, a jump over
 * three cells. Lifts, boxes and gates are not known here.
 */
export function walked(w: World, room: number, x: number, y: number): Uint8Array {
  const key = (room << 14) | (x << 7) | y;
  const f = w.floor(room)!;
  let seenCells = w.walkedFrom(key);
  if (seenCells) return seenCells;
  seenCells = new Uint8Array(f.cols * f.rows);
  const todo: number[] = [];
  const push = (i: number, j: number) => {
    const k = j * f.cols + i;
    if (!seenCells![k]) {
      seenCells![k] = 1;
      todo.push(k);
    }
  };
  const open = (i: number, j: number) => i >= 0 && j >= 0 && i < f.cols && j < f.rows && !(f.cells[j * f.cols + i]! & WALL);
  if (open(x - INSET, y - INSET)) push(x - INSET, y - INSET);
  for (let k = todo.pop(); k !== undefined; k = todo.pop()) {
    const from = f.cells[k]!;
    if ((from & 63) === PIT) continue;
    const i = k % f.cols,
      j = (k / f.cols) | 0,
      up = ((from >> 8) & 15) + 1;
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const)
      for (let d = 1; d <= 4; d++) {
        const a = i + dx * d,
          b = j + dy * d;
        if (!open(a, b) || ((f.cells[b * f.cols + a]! >> 8) & 15) > up) break;
        push(a, b);
      }
  }
  w.keepWalked(key, seenCells);
  return seenCells;
}

const WORK = 25;
const LOCK = 8;
const GATE = 5;

/**
 * The way from a cell of a room to the nearest of some rooms, through as few rooms with work in them as can
 * be; null when no door leads there. A long search is done a little at a time: `run` below.
 */
export function* route(
  w: World,
  ram: Uint8Array,
  room: number,
  x: number,
  y: number,
  to: readonly number[],
): Generator<undefined, Leg[] | null, undefined> {
  interface Node {
    room: number;
    x: number;
    y: number;
    cost: number;
    from: Node | null;
    leg: Leg | null;
  }
  const best = new Map<number, number>();
  const key = (n: Node) => (n.room << 14) | (n.x << 7) | n.y;
  // Costs are small whole numbers: a list for each does for a queue.
  const goals = to.map((r) => w.base(r));
  const lists: Node[][] = [[{ room, x, y, cost: 0, from: null, leg: null }]];
  for (let cost = 0; cost < lists.length; cost++)
    for (let n = lists[cost]?.pop(); n; n = lists[cost]?.pop()) {
      if (goals.includes(w.base(n.room))) {
        const legs: Leg[] = [];
        for (let at: Node | null = n; at?.leg; at = at.from) legs.unshift(at.leg);
        return legs;
      }
      if ((best.get(key(n)) ?? Infinity) <= cost) continue;
      best.set(key(n), cost);
      const f = w.floor(n.room);
      if (!f) continue;
      const near = walked(w, n.room, n.x, n.y);
      yield;
      for (const way of w.waysOf(n.room)) {
        let leg: Leg;
        if (way.kind === "door") {
          if (treesShut(w, ram, n.room, way.to)) continue;
          const event = EVENTS.find(([a, b]) => (a === n.room && b === way.to) || (b === n.room && a === way.to));
          if (event && !flag(ram, event[2])) continue;
          const lock = lockOf(w, n.room, way);
          const there = near[(way.y - INSET) * f.cols + way.x - INSET] === 1;
          leg = { ...way, room: n.room, work: !there, locked: lock >= 0 && !flag(ram, lock), gate: gated(w, ram, n.room, way) };
        } else {
          const kinds = way.kind === "fall" ? [PIT] : LADDERS;
          const fits = (k: number) => kinds.includes(f.cells[k]! & 63);
          let at = near.findIndex((on, k) => on === 1 && fits(k));
          const work = at < 0;
          if (work) at = f.cells.findIndex((_, k) => fits(k));
          // A ladder that hangs down into the room is in no list of floors: somewhere here is all that is known.
          if (at < 0) at = f.cells.findIndex((c) => !(c & WALL));
          const [px, py] = [(at % f.cols) + INSET, ((at / f.cols) | 0) + INSET];
          leg = { ...way, x: px, y: py, tx: px, ty: py, room: n.room, work, locked: false, gate: false };
        }
        const next = cost + 1 + (leg.work ? WORK : 0) + (leg.locked ? LOCK : 0) + (leg.gate ? GATE : 0) + (leg.kind === "fall" ? 2 : 0);
        const node = { room: w.now(ram, leg.to), x: leg.tx, y: leg.ty, cost: next, from: n, leg };
        if ((best.get(key(node)) ?? Infinity) <= next) continue;
        (lists[next] ??= []).push(node);
      }
    }
  return null;
}

/** Goes on with a search for about `ms`; its answer once it has one, `undefined` until then. */
export function run<T>(search: Generator<undefined, T, undefined>, ms = Infinity): T | undefined {
  const until = performance.now() + ms;
  for (;;) {
    const step = search.next();
    if (step.done) return step.value;
    if (performance.now() > until) return undefined;
  }
}

/** The rooms the story begins in, before the island: the game walks Nigel through them, by no doors. */
export const OPENING = "Before the island";
/** The places of the island, in the order a room is looked up: first and last room of each run. */
const AREAS: [string, ...(number | [number, number])[]][] = [
  ["Under the Castle", [37, 50], 76, [80, 82], 91, 92],
  ["Swamp Shrine", [0, 30]],
  ["Mercator Castle", [31, 110]],
  ["King Nole's Palace", [111, 138], 421],
  ["King Nole's Cave", [144, 147], [149, 173]],
  ["Waterfall Shrine", [174, 182]],
  ["Thieves' Hideout", [183, 226]],
  ["Verla Mines", [227, 269], 470, 471],
  ["Destel Well", [270, 290]],
  ["Lake Shrine", [291, 354]],
  ["King Nole's Labyrinth", [355, 423], 738],
  ["Greenmaze", [560, 591]],
  ["Mountain caves", [546, 555]],
  ["Inside the big trees", [510, 513], [534, 539]],
  [OPENING, [139, 143]],
  ["Tibor", 533, [808, 815]],
  ["Helga's hut", 479, 480, [785, 802]],
  // The towns' streets lie on the island itself; their houses are places of their own.
  ["The island", 148, [424, 476], 478, [481, 488], 490, [492, 498], [500, 515], [518, 525], [528, 532], [540, 545], [556, 559]],
  ["The island", 592, 601, 602, 603, 610, 611, [630, 645], 711, 712, 726],
  ["Massan's houses", [593, 600]],
  ["Gumi's houses", [604, 609]],
  ["Ryuma's houses", [612, 629]],
  ["Mercator's houses", [660, 710]],
  ["Mercator crypt", [646, 659]],
  ["Verla's houses", [713, 725]],
  ["Destel's houses", [727, 736]],
  ["Kazalt", 737, [739, 749]],
  ["Mir's Tower", [750, 784]],
  ["Under Massan", [803, 807]],
  ["Houses by the way", [477, 527]],
];
const inRuns = (runs: (number | [number, number])[], room: number) =>
  runs.some((r) => (typeof r === "number" ? r === room : room >= r[0] && room <= r[1]));
export function areaOf(room: number): string | null {
  return AREAS.find(([, ...runs]) => inRuns(runs as (number | [number, number])[], room))?.[0] ?? null;
}

/** A place laid out flat: each room's corner, in cells, with no two rooms over each other. */
export interface Layout {
  name: string;
  at: Map<number, { x: number; y: number; sheet: number }>;
  /** Doors between rooms that do not lie side by side here: the same number stands at both ends. */
  links: { room: number; x: number; y: number; n: number }[];
}
const GAP = 4;
/** Cells two rooms may share: a wall drawn twice, a corner. */
const SHARED_CELLS = 10;

/**
 * Doors join two cells, so the rooms of a floor lie in one frame. Rooms above others fall on them there:
 * those start a sheet of their own, and the sheets are put side by side.
 */
export function layOut(w: World, name: string): Layout {
  const rooms: number[] = [];
  for (let r = 0; r < ROOMS; r++) if (areaOf(r) === name && w.base(r) === r) rooms.push(r);
  const inside = new Set(rooms);
  const doors = (room: number) => {
    const all = [...(w.ways.get(room) ?? [])];
    for (const v of w.variants) if (w.base(v.room) === room) all.push(...(w.ways.get(v.room) ?? []));
    return all.filter((d) => d.kind === "door");
  };
  const at: Layout["at"] = new Map();
  const sheets: { left: number; top: number; right: number; bottom: number }[] = [];
  const joined = rooms.filter((r) => doors(r).length > 0);
  const seeds = joined.length ? joined : rooms;
  for (let next = 0; next < seeds.length; next++) {
    const first = seeds[next]!;
    if (at.has(first)) continue;
    const sheet = sheets.length;
    const taken = new Set<number>();
    const box = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
    const put = (room: number, x: number, y: number): boolean => {
      const f = w.floor(room)!;
      const mine: number[] = [];
      let both = 0;
      for (let k = 0; k < f.cells.length; k++) {
        if (f.cells[k]! & WALL) continue;
        const cell = (y + ((k / f.cols) | 0) + 2048) * 4096 + x + (k % f.cols) + 2048;
        if (taken.has(cell) && ++both > SHARED_CELLS) return false;
        mine.push(cell);
      }
      for (const cell of mine) taken.add(cell);
      at.set(room, { x, y, sheet });
      box.left = Math.min(box.left, x);
      box.top = Math.min(box.top, y);
      box.right = Math.max(box.right, x + f.cols);
      box.bottom = Math.max(box.bottom, y + f.rows);
      return true;
    };
    put(first, 0, 0);
    const queue = [first];
    for (let room = queue.shift(); room !== undefined; room = queue.shift()) {
      const here = at.get(room)!;
      for (const d of doors(room)) {
        const to = w.base(d.to);
        if (!inside.has(to) || at.has(to)) continue;
        if (put(to, here.x + d.x - d.tx, here.y + d.y - d.ty)) queue.push(to);
      }
    }
    sheets.push(box);
  }
  // The sheets in rows, the first ones first, about as wide as high all together.
  const area = sheets.reduce((sum, b) => sum + (b.right - b.left + GAP) * (b.bottom - b.top + GAP), 0);
  const width = Math.max(Math.sqrt(area) * 1.1, ...sheets.map((b) => b.right - b.left));
  const corner: { x: number; y: number }[] = [];
  let [x, y, tall] = [0, 0, 0];
  for (const b of sheets) {
    const wide = b.right - b.left;
    if (x > 0 && x + wide > width) {
      y += tall + GAP;
      x = tall = 0;
    }
    corner.push({ x: x - b.left, y: y - b.top });
    x += wide + GAP;
    tall = Math.max(tall, b.bottom - b.top);
  }
  for (const p of at.values()) {
    p.x += corner[p.sheet]!.x;
    p.y += corner[p.sheet]!.y;
  }
  const links: Layout["links"] = [];
  let count = 0;
  for (const room of at.keys())
    for (const d of doors(room)) {
      const to = w.base(d.to);
      const [a, b] = [at.get(room)!, at.get(to)];
      if (!b || to < room) continue;
      const apart = Math.abs(a.x + d.x - (b.x + d.tx)) + Math.abs(a.y + d.y - (b.y + d.ty));
      if (apart <= 4 || links.some((l) => l.room === room && Math.abs(l.x - d.x) + Math.abs(l.y - d.y) < 3)) continue;
      count++;
      links.push({ room, x: d.x, y: d.y, n: count }, { room: to, x: d.tx, y: d.ty, n: count });
    }
  return { name, at, links };
}

export interface AreaMark {
  kind: "chest" | "opened" | "key" | "switch" | "lock" | "save" | "life";
  x: number;
  y: number;
}
/** The place Nigel is in, its rooms joined: all in cells of one plane. */
export interface AreaView {
  name: string;
  /** Rooms seen, and all there are. */
  seen: number;
  total: number;
  /** Cells a letter of `rows` stands for, each way. */
  step: number;
  /** Rooms seen: each row as runs, a level (or "." for none) and a letter for its length from "0" on. */
  rooms: { x: number; y: number; here: boolean; rows: string[] }[];
  nigel: { x: number; y: number };
  /** Doors into rooms not seen yet, and doors out of this place into one that was. */
  ways: { x: number; y: number; fresh: boolean }[];
  links: { x: number; y: number; n: number }[];
  marks: AreaMark[];
  /** The way on, a line for each room, and where it ends. */
  path: { from: [number, number]; to: [number, number] }[];
}
/** A room's floor as rows of runs. */
function runsOf(f: Floor, step: number): string[] {
  const rows: string[] = [];
  for (let j = 0; j < f.rows; j += step) {
    let row = "",
      last = "",
      length = 0;
    const put = () => {
      if (length) row += last + String.fromCharCode(48 + length);
    };
    for (let i = 0; i < f.cols; i += step) {
      let level = -1;
      for (let b = j; b < Math.min(f.rows, j + step); b++)
        for (let a = i; a < Math.min(f.cols, i + step); a++) {
          const c = f.cells[b * f.cols + a]!;
          if (!(c & WALL)) level = Math.max(level, (c >> 8) & 15);
        }
      const at = level < 0 ? "." : level.toString(16);
      if (at === last) length++;
      else {
        put();
        last = at;
        length = 1;
      }
    }
    if (last !== ".") put();
    rows.push(row);
  }
  return rows;
}

const PRIEST = 0x10;
const SWITCHES = [0x54, 0x55];
const HELD_KEY = 50;
/** Reads the map of a place; the layouts and the rooms' shapes are worked out once each. */
export function areaReader(w: World) {
  const layouts = new Map<string, Layout & { step: number }>();
  const shapes = new Map<number, string[]>();
  return (
    ram: Uint8Array,
    room: number,
    x: number,
    y: number,
    marks: boolean,
    life: readonly { room: number; x: number; y: number }[],
    path: readonly { room: number; from: [number, number]; to: [number, number] }[],
  ): AreaView | null => {
    const here = w.base(room);
    const name = areaOf(here);
    if (!name) return null;
    let layout = layouts.get(name);
    if (!layout) {
      const made = layOut(w, name);
      let cells = 0;
      for (const r of made.at.keys()) cells += w.floor(r)!.cells.length;
      // A place as large as the island is told by every second cell.
      layouts.set(name, (layout = { ...made, step: cells > 40000 ? 2 : 1 }));
    }
    const at = layout.at.get(here);
    if (!at) return null;
    const { step } = layout;
    const put = (r: number, cx: number, cy: number): [number, number] => {
      const p = layout.at.get(r)!;
      return [p.x + cx - INSET, p.y + cy - INSET];
    };
    const known = [...layout.at].filter(([r]) => r === here || seen(w, ram, r));
    const inSight = new Set(known.map(([r]) => r));
    const out: AreaView = {
      name,
      seen: known.length,
      total: layout.at.size,
      step,
      rooms: [],
      nigel: { x: at.x + x - INSET, y: at.y + y - INSET },
      ways: [],
      links: layout.links
        .filter((l) => inSight.has(l.room))
        .map((l) => {
          const [lx, ly] = put(l.room, l.x, l.y);
          return { x: lx, y: ly, n: l.n };
        }),
      marks: [],
      path: [],
    };
    for (const [r, p] of known) {
      let rows = shapes.get(r);
      if (!rows) shapes.set(r, (rows = runsOf(w.floor(r)!, step)));
      out.rooms.push({ x: p.x, y: p.y, here: r === here, rows });
      const live = w.now(ram, r);
      const things = w.things(live);
      for (const d of w.waysOf(live)) {
        if (d.kind !== "door") continue;
        const to = w.base(d.to);
        const [wx, wy] = put(r, d.x, d.y);
        const near = (m: { x: number; y: number }) => Math.abs(m.x - wx) + Math.abs(m.y - wy) < 3;
        const fresh = !seen(w, ram, to);
        if ((fresh || !layout.at.has(to)) && !out.ways.some(near)) out.ways.push({ x: wx, y: wy, fresh });
        const lock = lockOf(w, live, d);
        if (marks && lock >= 0 && !flag(ram, lock) && !out.marks.some((m) => m.kind === "lock" && near(m)))
          out.marks.push({ kind: "lock", x: wx, y: wy });
      }
      if (marks)
        for (const t of things) {
          const kind: AreaMark["kind"] | null =
            t.chest >= 0
              ? chestOpen(ram, t.chest)
                ? "opened"
                : w.inChest(t.chest) === HELD_KEY
                  ? "key"
                  : "chest"
              : SWITCHES.includes(t.type)
                ? "switch"
                : t.type === PRIEST
                  ? "save"
                  : null;
          if (!kind) continue;
          const [mx, my] = put(r, t.x, t.y);
          out.marks.push({ kind, x: mx, y: my });
        }
    }
    for (const s of life)
      if (inSight.has(s.room)) {
        const [mx, my] = put(s.room, s.x, s.y);
        out.marks.push({ kind: "life", x: mx, y: my });
      }
    for (const hop of path) if (layout.at.has(hop.room)) out.path.push({ from: put(hop.room, ...hop.from), to: put(hop.room, ...hop.to) });
    return out;
  };
}
