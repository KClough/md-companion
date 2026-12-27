// Every floor of every dungeon as the cartridge holds it: its walls, its ways out and where each
// comes up, its chests with what is in them, and its locked doors. Read from the cartridge of the
// player and kept in memory only; nothing of the game is in this file. Pure.
//
// The tables, US revision 02, named as in the public disassembly (jon13doe/SEGA_ps2_disasm) and
// read out of its routines: Map_LoadData ($9064), Obj_Move and the block look-up ($6DA4 to $7104),
// the object loader ($A6E) and the chest routine ($E7C0).
//   Map headers at $27C0A, 20 bytes a map: planet (bit 7) and tile set (low nibble); height and
//   width in 256-pixel units, a nibble each; the two layouts, packed; how the map scrolls and, in
//   the same long's top byte, which layout is walked on; the wall flags, one byte a block; the
//   ways out.
//   A packed layout is a run of 32-byte pieces: a count of repeated bytes (bit 7 ends it), for each
//   a byte and the 32 places it goes to, then the bytes of the places that are left.
//   Wall flags: bits 0-3 say which quarter of a 32-pixel block is a wall, bits 4-7 which leads out.
//   Ways out: six bytes each (y, x in 16-pixel cells; kind, 0 for a map; the map, y, x), $FF ends.
//   A place that leads out and is not listed goes to the map's own way out, three bytes at $28546.
//   Some blocks drop the party through the floor at a fixed distance ($718A) or in the Crevice.
//   Objects: words at $C34 lead to each map's list, six bytes each: kind less $14 in the top six
//   bits and its number below, x, y.
//   Chests: a word each at $E8C2 by the chest's number: money, or bit 15 and the thing's number.

import { u16, u32 } from "../shared/bytes.ts";

const HEADERS = 0x27c0a;
const WAYS_OUT = 0x28546;
const DROPS = 0x718a;
const OBJECT_LISTS = 0x0c34;
const CONTENTS = 0xe8c2;
export const MAPS = 0x65;

export interface Place {
  map: number;
  /** In 16-pixel cells. */
  x: number;
  y: number;
}
export type LeadKind = "way" | "hole" | "out";
/** A way off a floor: the cells that take it, and where it comes up. */
export interface Lead {
  kind: LeadKind;
  cells: number[];
  to: Place;
}
export interface Chest {
  /** Its number: $C780 plus this is its byte. */
  id: number;
  x: number;
  y: number;
  /** What is in it: money, or the number of a thing; both 0 when it is empty. */
  meseta: number;
  item: number;
}
/** Anything else that stands on a map: a door, a person, a console; `id` is its byte in the story's own at $C710. */
export interface Thing {
  kind: number;
  group: number;
  id: number;
  x: number;
  y: number;
}
export interface Floor {
  map: number;
  tiles: number;
  /** In 32-pixel blocks. */
  width: number;
  height: number;
  blocks: Uint8Array;
  /** One byte a 16-pixel cell: 1 a wall, 2 leads out, 4 hurts. */
  cells: Uint8Array;
  leads: Lead[];
  chests: Chest[];
  objects: Thing[];
}

export const WALL = 1;
export const LEADS = 2;
export const HURTS = 4;

/** Unpacks one layout (the routine at $5F04). */
export function unpack(rom: Uint8Array, at: number, size: number): Uint8Array {
  const out = new Uint8Array(size + 32);
  let to = 0;
  let from = at & 0xffffff;
  while (to < size && from < rom.length) {
    const count = rom[from++];
    if (count & 0x80) break;
    let done = 0;
    for (let k = 0; k < count; k++) {
      const value = rom[from++];
      const mask = u32(rom, from);
      from += 4;
      done |= mask;
      for (let i = 0; i < 32; i++) if (mask & (0x80000000 >>> i)) out[to + i] = value;
    }
    for (let i = 0; i < 32; i++) if (!(done & (0x80000000 >>> i))) out[to + i] = rom[from++];
    to += 32;
  }
  return out.subarray(0, size);
}

/** The cartridge is the build these tables were read from (each address is in the routine that uses it). */
export function atlasReads(rom: Uint8Array | null): rom is Uint8Array {
  return (
    !!rom &&
    rom.length === 0xc0000 &&
    u32(rom, 0x9066) === HEADERS &&
    u32(rom, 0x6e92) === WAYS_OUT &&
    u32(rom, 0x7084) === DROPS &&
    u32(rom, 0x0a70) === OBJECT_LISTS &&
    u32(rom, 0xe7d8) === CONTENTS
  );
}

const signed = (b: number) => (b << 24) >> 24;

interface Exit {
  y: number;
  x: number;
  kind: number;
  to: Place;
}
function exitsOf(rom: Uint8Array, map: number): Exit[] {
  const out: Exit[] = [];
  for (let i = u32(rom, HEADERS + map * 20 + 14) & 0xffffff; rom[i] !== 0xff && out.length < 200; i += 6)
    out.push({ y: rom[i], x: rom[i + 1], kind: rom[i + 2], to: { map: rom[i + 3], y: rom[i + 4], x: rom[i + 5] } });
  return out;
}

function build(rom: Uint8Array, map: number): Floor {
  const at = HEADERS + map * 20;
  const tiles = rom[at] & 15;
  const height = (rom[at + 1] >> 4) * 8;
  const width = (rom[at + 1] & 15) * 8;
  const long = u32(rom, at + 10);
  const second = ((long >>> 24) & 0x70) !== 0;
  const blocks = unpack(rom, u32(rom, at + (second ? 2 : 6)), width * height);
  const flagsAt = long & 0xffffff;
  const w = width * 2;
  const h = height * 2;
  const cells = new Uint8Array(w * h);
  const leads = new Map<string, Lead>();
  const exits = exitsOf(rom, map);
  const own = WAYS_OUT + (map - 4) * 3;
  const out: Place = { map: rom[own], y: rom[own + 1], x: rom[own + 2] };

  /** Where the marked quarter at this cell goes ($6E4E on, and the drops before it), or null. */
  const goes = (block: number, x: number, y: number): { kind: LeadKind; to: Place } | null => {
    if (tiles === 3 && block >= 0x50 && block <= 0x62) {
      if (map === 0x15) return { kind: "hole", to: { map: 0x14, y: 0x0c, x: 0x06 } };
      if (map === 0x16) return { kind: "hole", to: { map: 0x15, ...(y < 0x10 ? { y: 0x0a, x: 0x34 } : { y: 0x22, x: 0x2c }) } };
    }
    if ((tiles === 5 && block === 0x3a) || (tiles === 6 && block === 4)) {
      const k = DROPS + Math.max(0, map - 0x4e) * 3;
      return { kind: "hole", to: { map: map + signed(rom[k]), y: y + signed(rom[k + 1]) * 2, x: x + signed(rom[k + 2]) * 2 } };
    }
    // The first listed way whose cell touches the block, as the game looks it up.
    const bx = x & ~1;
    const by = y & ~1;
    // Mother Brain's doorstep starts her scene, and leads nowhere.
    if (tiles === 6 && block === 0x33) return null;
    const e = exits.find((q) => q.y >= by && q.y <= by + 2 && q.x >= bx && q.x <= bx + 2);
    if (e) return e.kind === 0 ? { kind: "way", to: e.to } : null;
    return map >= 0x10 ? { kind: "out", to: out } : null;
  };

  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const block = blocks[(y >> 1) * width + (x >> 1)];
      const flags = rom[flagsAt + block];
      const quarter = (y & 1) * 2 + (x & 1);
      const wall = (flags >> quarter) & 1;
      const marked = (flags >> (quarter + 4)) & 1;
      let v = wall ? WALL : 0;
      if (marked) {
        const hurt =
          !wall &&
          ((tiles === 3 && block === 0x63) || (tiles === 5 && (block === 0x1a || block === 0x46 || block === 0x77 || block === 0x78)));
        const to = hurt ? null : goes(block, x, y);
        if (hurt) v |= HURTS;
        if (to) {
          v |= LEADS;
          // A drop goes straight down from each cell, so its cells are one hole only where they touch.
          const key =
            to.kind === "hole" ? `hole:${to.to.map}:${to.to.x - x}:${to.to.y - y}` : `${to.kind}:${to.to.map}:${to.to.x}:${to.to.y}`;
          const lead = leads.get(key);
          if (lead) lead.cells.push(y * w + x);
          else leads.set(key, { kind: to.kind, cells: [y * w + x], to: to.to });
        }
      }
      cells[y * w + x] = v;
    }

  const chests: Chest[] = [];
  const objects: Thing[] = [];
  let o = OBJECT_LISTS + ((u16(rom, OBJECT_LISTS + map * 2) << 16) >> 16);
  for (let n = 0; n < 32 && u16(rom, o); n++, o += 6) {
    const word = u16(rom, o);
    const kind = (word >> 10) + 0x14;
    const group = (word >> 8) & 3;
    const id = word & 0xff;
    const x = u16(rom, o + 2) >> 4;
    const y = u16(rom, o + 4) >> 4;
    if ((kind === 0x39 || kind === 0x3a) && group !== 0) {
      const what = u16(rom, CONTENTS + id * 2);
      chests.push({ id, x, y, meseta: what & 0x8000 ? 0 : what, item: what & 0x8000 ? what & 0x7f : 0 });
    } else objects.push({ kind, group, id, x, y });
  }
  return { map, tiles, width, height, blocks, cells, leads: [...leads.values()], chests, objects };
}

/** The floors of one cartridge, each read when first asked for. */
export class Atlas {
  readonly rom: Uint8Array;
  private readonly floors = new Map<number, Floor>();
  constructor(rom: Uint8Array) {
    this.rom = rom;
  }
  floor(map: number): Floor | null {
    if (map < 0 || map >= MAPS) return null;
    let f = this.floors.get(map);
    if (!f) this.floors.set(map, (f = build(this.rom, map)));
    return f;
  }
  /** Every place on `maps` that a way from another map comes up at. */
  waysInto(maps: ReadonlySet<number>): Place[] {
    const out: Place[] = [];
    for (let m = 0; m < MAPS; m++)
      if (!maps.has(m))
        // Kind 1 is a building, but for the Control Tower's door in Piata, which is a map ($6ED6).
        for (const e of exitsOf(this.rom, m))
          if (maps.has(e.to.map) && (e.kind === 0 || (e.kind === 1 && e.to.map === 0x3e))) out.push(e.to);
    return out;
  }
}

// The names are the public disassembly's (MapID_* in ps2.constants.asm), the ground floor counted
// as 1F as the Map tab always has. Guaron's upper floors are in the order its stairs join them.

const TOWNS: Record<number, string> = {
  0x00: "Motavia",
  0x03: "Dezolis",
  0x04: "Paseo",
  0x05: "Arima",
  0x06: "Oputa",
  0x07: "Zema",
  0x08: "Kueri",
  0x09: "Piata",
  0x0a: "Aukba",
  0x0b: "Zosa",
  0x0c: "Ryuon",
};

interface Dungeon {
  name: string;
  /** Each floor's map number and its short name. */
  floors: [number, string][];
}
const up = (first: number, count: number, below: [number, string][] = []): [number, string][] => [
  ...below,
  ...Array.from({ length: count }, (_, i): [number, string] => [first + i, `${i + 1}F`]),
];
const DUNGEONS: Dungeon[] = [
  {
    name: "Skure",
    floors: [
      [0x01, "B2"],
      [0x02, "B1"],
    ],
  }, // prettier-ignore
  { name: "Tube", floors: [[0x0d, ""]] },
  { name: "Bridge", floors: [[0x0e, ""]] },
  { name: "Tube", floors: [[0x0f, ""]] },
  { name: "Tube", floors: [[0x40, ""]] },
  {
    name: "Esper",
    floors: [
      [0x10, "B1"],
      [0x11, "1F"],
    ],
  }, // prettier-ignore
  { name: "Uzo", floors: [[0x12, ""]] },
  { name: "Sea way", floors: [[0x13, ""]] },
  {
    name: "Crevice",
    floors: [
      [0x14, "B2"],
      [0x15, "B1"],
      [0x16, "1F"],
    ],
  }, // prettier-ignore
  { name: "Shure", floors: up(0x17, 4) },
  { name: "Nido", floors: up(0x1b, 3) },
  {
    name: "Roron",
    floors: [
      [0x1e, "B5"],
      [0x1f, "B4"],
      [0x20, "B3"],
      [0x21, "B2"],
      [0x22, "B1"],
      [0x23, "1F"],
    ],
  }, // prettier-ignore
  { name: "Yellow Dam", floors: up(0x24, 4) },
  { name: "Red Dam", floors: up(0x28, 3) },
  { name: "Blue Dam", floors: up(0x2b, 5) },
  { name: "Green Dam", floors: up(0x30, 2) },
  { name: "Biolab", floors: up(0x33, 3, [[0x32, "B1"]]) },
  { name: "Climatrol", floors: up(0x36, 8) },
  { name: "Tower", floors: up(0x3e, 2) },
  { name: "Gaira", floors: [[0x41, ""]] },
  { name: "Naval", floors: up(0x43, 5) },
  { name: "Menobe", floors: up(0x48, 4) },
  {
    name: "Ikuto",
    floors: [
      [0x4c, "B6"],
      [0x4d, "B5"],
      [0x4e, "B4"],
      [0x4f, "B3"],
      [0x50, "B2"],
      [0x51, "B1"],
      [0x52, "1F"],
    ],
  }, // prettier-ignore
  {
    name: "Guaron",
    floors: [0x53, 0x54, 0x55, 0x58, 0x56, 0x59, 0x57, 0x5a, 0x5b, 0x5c, 0x5f, 0x5d, 0x60, 0x5e, 0x61, 0x62].map((m, i) => [
      m,
      `${i + 1}F`,
    ]),
  },
  { name: "Noah", floors: up(0x63, 2) },
];
const DUNGEON_OF = new Map<number, Dungeon>();
for (const d of DUNGEONS) for (const [map] of d.floors) if (!DUNGEON_OF.has(map)) DUNGEON_OF.set(map, d);

export const dungeonOf = (map: number): Dungeon | null => DUNGEON_OF.get(map) ?? null;
/** "1F", "B2"; empty where the place has one floor. */
export const floorLabel = (map: number): string => dungeonOf(map)?.floors.find(([m]) => m === map)?.[1] ?? "";
/** "Shure 2F", "Paseo": the place on the Map tab. */
export function placeName(map: number): string {
  const d = dungeonOf(map);
  if (!d) return TOWNS[map] ?? "";
  return `${d.name} ${floorLabel(map)}`.trim();
}

/** Dungeons in the order the story comes to them, by their first floor. */
const IN_ORDER = [0x17, 0x1b, 0x32, 0x1e, 0x36, 0x3e, 0x28, 0x24, 0x2b, 0x30, 0x01, 0x14, 0x43, 0x48, 0x4c, 0x53, 0x63];
/** What the shops hold cheaply is not worth a walk back. */
const CHEAP = new Set([0x0e, 0x0f, 0x10, 0x11, 0x12, 0x14]);
/** The chests still shut that hold gear or a rare cure, by dungeon; read from the cartridge and the chests' own flags. */
export function treasureLeft(atlas: Atlas, ram: Uint8Array, itemName: (id: number) => string): { place: string; left: string[] }[] {
  return IN_ORDER.flatMap((first) => {
    const d = dungeonOf(first)!;
    const left = d.floors.flatMap(([map, floor]) =>
      (atlas.floor(map)?.chests ?? [])
        .filter((c) => c.item && !CHEAP.has(c.item) && !(ram[0xc780 + c.id] & 0x7f))
        .map((c) => `${itemName(c.item)}${floor ? ` ${floor}` : ""}`),
    );
    return left.length ? [{ place: d.name, left }] : [];
  });
}

/** A way off a floor as the page marks it. */
export interface Sign {
  letter: string;
  kind: LeadKind;
  /** The cells that take it and can be walked up to. */
  cells: number[];
  /** The cell the letter stands on. */
  x: number;
  y: number;
  to: Place;
}
const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabdefghijkmnpqrtyz23456789";
/** The nth letter; the Control Tower's 69 chutes go on with two-figure numbers. */
const letterOf = (n: number): string => LETTERS[n] ?? String(n - LETTERS.length + 10);

/** Kinds that stay in the way: the bodies in Shure, Teim, Lutz and his chair, Neifirst, and what holds a place shut unseen (consoles, the piano). */
const STANDS = new Set([0x2a, 0x2f, 0x31, 0x32, 0x33, 0x37, 0x38]);
/** One dungeon worked out: what can be walked, the ways between its floors with their letters, and the way to a place. */
export class Maze {
  readonly maps: number[];
  /** By map: 1 where the party can stand (doors counted as open). */
  readonly walk = new Map<number, Uint8Array>();
  readonly signs = new Map<number, Sign[]>();
  private readonly atlas: Atlas;
  private readonly fields = new Map<string, Map<number, Uint16Array>>();

  constructor(atlas: Atlas, map: number) {
    this.atlas = atlas;
    this.maps = (dungeonOf(map)?.floors ?? [[map, ""]]).map(([m]) => m);
    // Skure and the Crevice are ways between two parts of Dezolis, so the way through them runs over it.
    if (this.maps.includes(0x01) || this.maps.includes(0x14)) this.maps.push(0x03);
    this.fill(map);
    this.name();
  }

  floor(map: number): Floor {
    return this.atlas.floor(map)!;
  }

  /** Where a way taken at the cell `c` ends: a pit over a pit drops the party further still. */
  private lands(l: Lead, f: Floor, c: number): Place {
    let p = land(l, f, c);
    for (let n = 0; n < this.maps.length && this.maps.includes(p.map); n++) {
      const under = this.floor(p.map);
      const at = p.y * under.width * 2 + p.x;
      const next = (under.cells[at] & (WALL | LEADS)) === LEADS ? leadAt(under, at) : null;
      if (next?.kind !== "hole") break;
      p = land(next, under, at);
    }
    return p;
  }

  /** Cells that a thing stands on: nobody walks there. */
  private solid(f: Floor): Set<number> {
    const w = f.width * 2;
    const still = f.objects.filter((o) => STANDS.has(o.kind));
    return new Set([...f.chests, ...still].map((c) => c.y * w + c.x));
  }

  /** From every way in, everything that can be walked to. */
  private fill(map: number): void {
    const mine = new Set(this.maps);
    for (const m of mine) this.walk.set(m, new Uint8Array(this.floor(m).cells.length));
    const todo = this.atlas.waysInto(mine);
    // Where a scene or a thing puts the party: the space port, Gaira, Noah, the sea way ($2E68, $9CDC).
    if (map === 0x41) todo.push({ map, y: 0x2b, x: 0x05 });
    if (mine.has(0x01)) todo.push({ map: 0x03, y: 0x4f, x: 0x3c });
    if (mine.has(0x63)) todo.push({ map: 0x63, y: 0x35, x: 0x21 });
    if (mine.has(0x13)) todo.push({ map: 0x13, y: 0x17, x: 0x70 });
    while (todo.length) {
      const p = todo.pop()!;
      if (!mine.has(p.map)) continue;
      const f = this.floor(p.map);
      const w = f.width * 2;
      const seen = this.walk.get(p.map)!;
      const solid = this.solid(f);
      const at = p.y * w + p.x;
      if (at < 0 || at >= seen.length || seen[at] || f.cells[at] & WALL) continue;
      const stack = [at];
      seen[at] = 1;
      while (stack.length) {
        const c = stack.pop()!;
        for (const n of around(c, w, f.cells.length)) {
          const v = f.cells[n];
          if (v & LEADS) {
            const l = leadAt(f, n);
            if (l && mine.has(l.to.map)) todo.push(this.lands(l, f, n));
          } else if (!(v & WALL) && !seen[n] && !solid.has(n)) {
            seen[n] = 1;
            stack.push(n);
          }
        }
      }
    }
  }

  /** The signs of every floor: one letter for the two ends of a stair. */
  private name(): void {
    for (const m of this.maps) {
      const f = this.floor(m);
      const w = f.width * 2;
      const walk = this.walk.get(m)!;
      const list: Sign[] = [];
      for (const l of f.leads) {
        const left = new Set(l.cells.filter((c) => around(c, w, f.cells.length).some((n) => walk[n])));
        while (left.size) {
          const first = left.values().next().value!;
          left.delete(first);
          const cells = [first];
          for (let i = 0; i < cells.length; i++) for (const n of near(cells[i], w, f.cells.length)) if (left.delete(n)) cells.push(n);
          const mid = cells
            .slice()
            .sort((a, b) => a - b)
            .at(cells.length >> 1)!;
          list.push({ letter: "", kind: l.kind, cells, x: mid % w, y: Math.floor(mid / w), to: this.lands(l, f, mid) });
        }
      }
      // Pits side by side drop to the same floor: one letter for the lot.
      for (let i = 0; i < list.length; i++)
        for (let k = i + 1; k < list.length; k++) {
          const a = list[i];
          const b = list[k];
          if (a.kind !== b.kind || a.to.map !== b.to.map) continue;
          if (a.kind === "hole" ? !apart(a, b, w, f.tiles === 3 ? 999 : 13) : a.to.x === b.to.x && a.to.y === b.to.y) {
            a.cells.push(...b.cells);
            list.splice(k, 1);
            k = i;
          }
        }
      list.sort((a, b) => (a.y >> 2) - (b.y >> 2) || a.x - b.x);
      this.signs.set(m, list);
    }
    let next = 0;
    const outside = new Set(
      [...this.signs.values()]
        .flat()
        .filter((s) => !this.maps.includes(s.to.map))
        .map((s) => s.to.map),
    );
    // The stairs first, so that they have the single letters; then the pits.
    const both = this.maps.flatMap((m) => this.signs.get(m)!.map((s) => ({ m, s })));
    for (const pits of [false, true])
      for (const { m, s } of both) {
        if (s.letter || (s.kind === "hole") !== pits) continue;
        if (!this.maps.includes(s.to.map) && outside.size < 2) {
          s.letter = "OUT";
          continue;
        }
        s.letter = letterOf(next++);
        const back = this.partner(m, s);
        if (back && !back.letter) back.letter = s.letter;
      }
  }

  /** The other end of a stair: the sign beside where it comes up that leads back beside it. */
  partner(map: number, s: Sign): Sign | null {
    if (s.kind === "hole") return null;
    const gap = (a: Place, b: Sign) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
    const back = (this.signs.get(s.to.map) ?? []).filter(
      (o) => o.kind !== "hole" && o.to.map === map && gap(s.to, o) <= 4 && gap(o.to, s) <= 4,
    );
    return back.sort((a, b) => gap(s.to, a) - gap(s.to, b))[0] ?? null;
  }

  /** How far every cell of the dungeon is from standing beside (or on) `goal`. */
  private field(goal: Place): Map<number, Uint16Array> {
    const key = `${goal.map}:${goal.x}:${goal.y}`;
    const made = this.fields.get(key);
    if (made) return made;
    const far = new Map<number, Uint16Array>();
    const comes = new Map<string, [number, number][]>();
    for (const m of this.maps) {
      const f = this.floor(m);
      far.set(m, new Uint16Array(f.cells.length).fill(0xffff));
      for (const s of this.signs.get(m)!)
        for (const c of s.cells) {
          const l = leadAt(f, c);
          if (!l) continue;
          const p = this.lands(l, f, c);
          const k = `${p.map}:${p.y * this.width(p.map) + p.x}`;
          const from = comes.get(k) ?? [];
          from.push([m, c]);
          comes.set(k, from);
        }
    }
    const ring: [number, number][][] = [[]];
    const put = (m: number, c: number, d: number) => {
      const field = far.get(m)!;
      if (d >= field[c]) return;
      field[c] = d;
      (ring[d] ??= []).push([m, c]);
    };
    const gw = this.width(goal.map);
    const gc = goal.y * gw + goal.x;
    const gwalk = this.walk.get(goal.map);
    if (gwalk) {
      if (gwalk[gc]) put(goal.map, gc, 0);
      else {
        // A thing or a way off: every place beside it will do.
        const sign = this.signs.get(goal.map)?.find((q) => q.cells.includes(gc));
        for (const c of sign?.cells ?? [gc]) for (const n of around(c, gw, gwalk.length)) if (gwalk[n]) put(goal.map, n, 0);
      }
    }
    for (let d = 0; d < ring.length; d++)
      for (const [m, c] of ring[d] ?? []) {
        const field = far.get(m)!;
        if (field[c] !== d) continue;
        const f = this.floor(m);
        const w = f.width * 2;
        const walk = this.walk.get(m)!;
        const cost = f.cells[c] & HURTS ? 7 : 1;
        for (const n of around(c, w, walk.length)) if (walk[n]) put(m, n, d + cost);
        for (const [m2, c2] of comes.get(`${m}:${c}`) ?? []) {
          // The lead's own cell, then the cells beside it.
          if (far.get(m2)![c2] <= d + 1) continue;
          far.get(m2)![c2] = d + 1;
          const w2 = this.width(m2);
          const walk2 = this.walk.get(m2)!;
          for (const n of around(c2, w2, walk2.length)) if (walk2[n]) put(m2, n, d + 2);
        }
      }
    if (this.fields.size > 8) this.fields.clear();
    this.fields.set(key, far);
    return far;
  }

  width(map: number): number {
    return (this.atlas.floor(map)?.width ?? 0) * 2;
  }

  /** The way from `from` to `goal`: the cells walked on each floor in turn and the sign taken off it; null when there is none. */
  route(from: Place, goal: Place): { map: number; cells: number[]; sign: Sign | null }[] | null {
    if (!this.maps.includes(from.map) || !this.maps.includes(goal.map)) return null;
    const far = this.field(goal);
    const legs: { map: number; cells: number[]; sign: Sign | null }[] = [];
    let map = from.map;
    let c = from.y * this.width(map) + from.x;
    let leg = { map, cells: [c], sign: null as Sign | null };
    legs.push(leg);
    for (let guard = 0; guard < 6000; guard++) {
      const field = far.get(map)!;
      if (field[c] === 0) return legs;
      const f = this.floor(map);
      const w = f.width * 2;
      let best = -1;
      for (const n of around(c, w, field.length)) if (field[n] < 0xffff && (best < 0 || field[n] < field[best])) best = n;
      if (best < 0 || field[best] > field[c]) return null;
      leg.cells.push(best);
      if (f.cells[best] & LEADS) {
        const l = leadAt(f, best)!;
        leg.sign = this.signs.get(map)!.find((s) => s.cells.includes(best)) ?? null;
        const p = this.lands(l, f, best);
        map = p.map;
        c = p.y * this.width(map) + p.x;
        leg = { map, cells: [c], sign: null };
        legs.push(leg);
      } else c = best;
    }
    return null;
  }
}

/** True when no cell of `a` is within `gap` cells of one of `b`. */
function apart(a: Sign, b: Sign, w: number, gap: number): boolean {
  return a.cells.every((c) =>
    b.cells.every((d) => Math.max(Math.abs((c % w) - (d % w)), Math.abs(Math.floor(c / w) - Math.floor(d / w))) > gap),
  );
}
/** The cells beside `c`, up, down, left and right. */
function around(c: number, w: number, size: number): number[] {
  const x = c % w;
  const out: number[] = [];
  if (c >= w) out.push(c - w);
  if (c + w < size) out.push(c + w);
  if (x > 0) out.push(c - 1);
  if (x < w - 1) out.push(c + 1);
  return out;
}
/** As `around`, corners too. */
function near(c: number, w: number, size: number): number[] {
  const out: number[] = [];
  const x = c % w;
  for (let dy = -1; dy <= 1; dy++)
    for (let dx = -1; dx <= 1; dx++) {
      const n = c + dy * w + dx;
      if (n !== c && n >= 0 && n < size && x + dx >= 0 && x + dx < w) out.push(n);
    }
  return out;
}

const LEAD_AT = new WeakMap<Floor, Map<number, Lead>>();
function leadAt(f: Floor, c: number): Lead | null {
  let by = LEAD_AT.get(f);
  if (!by) {
    by = new Map();
    for (const l of f.leads) for (const k of l.cells) by.set(k, l);
    LEAD_AT.set(f, by);
  }
  return by.get(c) ?? null;
}
/** Where the way `l` taken at the cell `c` comes up: a drop falls straight down from that cell. */
function land(l: Lead, f: Floor, c: number): Place {
  if (l.kind !== "hole" || f.tiles === 3) return l.to;
  const w = f.width * 2;
  const first = l.cells[0];
  return { map: l.to.map, x: l.to.x + (c % w) - (first % w), y: l.to.y + Math.floor(c / w) - Math.floor(first / w) };
}

/** The floor as the page draws it, one character a 16-pixel cell of `box`. */
export interface PlanView {
  map: number;
  /** The floor the party is on. */
  here: number;
  title: string;
  /** The floors above and below the one on show, where there are any. */
  above: number | null;
  below: number | null;
  box: { x: number; y: number; width: number; height: number };
  /** "0" nothing known, "1" floor, "2" floor not yet seen, "3" it hurts, "4" a pit, "5" a pit not yet seen, "6" a wall. */
  cells: string;
  /** The help asked for with one tap: letters, chests' contents, the way. */
  ways: boolean;
  signs: { letter: string; x: number; y: number; to: string; at: number; turn: "up" | "down" | "out"; hole: boolean; on: boolean }[];
  chests: { n: number; id: number; x: number; y: number; state: "shut" | "open" | "locked"; holds: string; on: boolean }[];
  doors: { x: number; y: number; needs: string }[];
  party: { x: number; y: number; facing: number } | null;
  /** The way on this floor: runs of cells. */
  route: number[][];
  /** What the way leads to, and the letters to take one after the other; null while there is no way to show. */
  aim: { what: string; letters: string[]; first: string } | null;
}

/** Where the way of a dungeon leads: a place and what is there. */
export interface Aim {
  what: string;
  at: Place;
}

/** What the page shows of one floor. `seen` gives a floor's blocks as FloorBook keeps them; `doors` the story's open ones. */
export function planView(
  maze: Maze,
  options: {
    show: number;
    here: Place;
    facing: number;
    ways: boolean;
    seen(map: number, width: number, height: number): string;
    ram: Uint8Array;
    aim: Aim | null;
    itemName(id: number): string;
    needs(door: number): string;
  },
): PlanView {
  const { show, here, ways, ram } = options;
  const f = maze.floor(show);
  const w = f.width * 2;
  const walk = maze.walk.get(show)!;
  const seen = options.seen(show, f.width, f.height);
  const known = (c: number) => seen.charCodeAt((Math.floor(c / w) >> 1) * f.width + ((c % w) >> 1)) !== 48;
  const all = maze.signs.get(show)!;
  const pits = new Set(all.filter((s) => s.kind === "hole").flatMap((s) => s.cells));
  let x0 = w;
  let y0 = f.height * 2;
  let x1 = 0;
  let y1 = 0;
  const mark = (c: number) => {
    const x = c % w;
    const y = Math.floor(c / w);
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  };
  for (let c = 0; c < walk.length; c++) if (walk[c]) mark(c);
  for (const s of all) mark(s.y * w + s.x);
  const box = { x: Math.max(0, x0 - 1), y: Math.max(0, y0 - 1), width: 0, height: 0 };
  box.width = Math.min(w, x1 + 2) - box.x;
  box.height = Math.min(f.height * 2, y1 + 2) - box.y;
  let cells = "";
  for (let y = box.y; y < box.y + box.height; y++)
    for (let x = box.x; x < box.x + box.width; x++) {
      const c = y * w + x;
      if (walk[c]) cells += known(c) ? (f.cells[c] & HURTS ? "3" : "1") : ways ? "2" : "0";
      else if (pits.has(c)) cells += known(c) ? "4" : ways ? "5" : "0";
      else cells += known(c) && near(c, w, walk.length).some((n) => walk[n] && known(n)) ? "6" : "0";
    }

  const order = maze.maps.filter((m) => dungeonOf(m));
  const level = order.indexOf(show);
  const legs = ways && options.aim ? maze.route(here, options.aim.at) : null;
  const taken = new Set(legs?.map((l) => l.sign).filter(Boolean));
  const signs = all
    .filter((s) => ways || known(s.y * w + s.x) || s.cells.some(known))
    .map((s) => {
      const to = order.indexOf(s.to.map);
      return {
        letter: ways ? s.letter : "",
        x: s.x - box.x,
        y: s.y - box.y,
        to: to < 0 ? placeName(s.to.map) : floorLabel(s.to.map),
        at: s.to.map,
        turn: to < 0 ? ("out" as const) : to > level ? ("up" as const) : ("down" as const),
        hole: s.kind === "hole",
        on: taken.has(s),
      };
    });
  const chests = f.chests
    .map((c, i) => {
      const flag = ram[0xc780 + c.id];
      const holds = c.item ? options.itemName(c.item) : c.meseta ? `${c.meseta.toLocaleString("en-US")} MST` : "empty";
      return {
        n: i + 1,
        id: c.id,
        x: c.x - box.x,
        y: c.y - box.y,
        state: flag & 0x7f ? ("open" as const) : flag & 0x80 ? ("locked" as const) : ("shut" as const),
        holds: ways ? holds : "",
        on: options.aim?.at.map === show && options.aim.at.x === c.x && options.aim.at.y === c.y,
        c: c.y * w + c.x,
      };
    })
    .filter((c) => ways || known(c.c))
    .map(({ c: _c, ...rest }) => rest);
  const doors = f.objects
    .filter((o) => (o.kind === 0x3b || o.kind === 0x3c) && !(ram[0xc710 + o.id] & 0x7f) && (ways || known(o.y * w + o.x)))
    .map((o) => ({ x: o.x - box.x, y: o.y - box.y, needs: ways ? options.needs(o.id) : "" }));
  const letters = legs?.map((l) => l.sign?.letter ?? "").filter(Boolean) ?? [];
  const first = legs?.find((l) => l.sign)?.sign ?? null;
  return {
    map: show,
    here: here.map,
    title: placeName(show),
    above: order[level + 1] ?? null,
    below: level > 0 ? order[level - 1] : null,
    box,
    cells,
    ways,
    signs,
    chests,
    doors,
    party: here.map === show ? { x: here.x - box.x, y: here.y - box.y, facing: options.facing } : null,
    route:
      legs
        ?.filter((l) => l.map === show)
        .map((l) => corners(l.cells, w).map((c) => (Math.floor(c / w) - box.y) * box.width + (c % w) - box.x)) ?? [],
    aim: legs ? { what: options.aim!.what, letters, first: first ? floorLabel(first.to.map) || placeName(first.to.map) : "" } : null,
  };
}

/** A way's cells without those in the middle of a straight stretch. */
function corners(cells: number[], w: number): number[] {
  return cells.filter(
    (c, i) => i === 0 || i === cells.length - 1 || c - cells[i - 1] !== cells[i + 1] - c || Math.abs(c - cells[i - 1]) > w,
  );
}
