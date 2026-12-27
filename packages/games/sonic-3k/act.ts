// What an act of Sonic 3 & Knuckles holds and what of it is still there: monitors by what is in them, star posts,
// the end, the big rings, the walls only one hero opens, a guardian's hits; and beside the acts the emeralds, the
// hero and shield in play and the field of a blue ball stage. All of it from work RAM and the cartridge's own lists;
// nothing is written. Pure.
//
// Facts: named by the Sonic Retro community's disassembly skdisasm (sonic3k.constants.asm, "Object pointers", the
// SonLVL object definitions), each looked up in this cartridge's code; addresses and meanings only.
//   things of an act: a list per act at the pointers of $1E3D98 (x, y in 12 bits, kind, subtype), and a byte for each
//   from $FFEB00: bit 7 while it is loaded or gone for good, bit 0 kept (a monitor broken, a post lit) ($1B690);
//   big rings had: a bit each in the long at $FFFF92, by the ring's subtype ($6166A);
//   walls: which zone's only Knuckles breaks at $2131C, rocks at $1F9E0;
//   a guardian: hits left at $29 of its record, $28 not 0 while a blow counts;
//   emeralds: $FFFFB0 (how many), $FFFFB1 (super ones), $FFFFB2 (each: 1 had, 2 grey, 3 super), $FFFFBA set once
//   they were taken to the Hidden Palace; which form a second press gives, $119A2 (Sonic), $17836 (Knuckles), $1511C (Tails).

import type { WatchFeed, GameWatch } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { u16, u32 } from "../shared/bytes.ts";
import { isDark } from "../shared/fog.ts";
import { unpackKosinski, unpackKosinskiParts } from "../shared/kosinski.ts";
import { unpackNemesis } from "../shared/nemesis.ts";
import { ringPieces } from "./rings.ts";
import { BLOCKS, GAME_MODE, JUNGLE_X, LAYOUT, MODE_LEVEL, OBJECTS, ZONE, inAct, inJungle } from "./wideview.ts";

const THINGS = 0x1e3d98;
const THING_MARKS = 0xeb00;
const MOST_THINGS = 0x300;
const BIG_RINGS_HAD = 0xff92;
const LAST_POST = 0xfe2a;
/** The act the title card named: a guardian of act 1 may stand on the land of act 2. */
export const NAMED_ACT = 0xee4f;
const PLAYER_MODE = 0xff08;
const TAILS_ALONE = 2;
const MODE_CHOICE = 0x4c;
const MODE_BLUE = 0x34;
/** Per zone and act: the camera's least and most x ($1BC82). */
const BOUNDS = 0x1bcc6;

export type Hero = 0 | 1 | 2;
export type SpotKind = "monitor" | "post" | "end" | "big" | "knuckles" | "breaks" | "top";
export interface Spot {
  kind: SpotKind;
  /** In pixels of the act. */
  x: number;
  y: number;
  /** A monitor's contents, its subtype. */
  holds?: number;
  /** A post lit, a big ring had. */
  used?: boolean;
}

/** Where an act ends: its guardian, or the last place of its land. Several where the way there differs; Knuckles' own after. */
const ENDS: Record<string, { all?: [number, number][]; knuckles?: [number, number][] }> = {
  "0/0": { all: [[12320, 672]] },
  // Act 1 goes on over act 2's land after the fire: the signpost comes down between its hidden monitors.
  "0/1/0": {
    all: [
      [4480, 896],
      [4490, 1312],
    ],
  },
  "0/1": { all: [[18720, 458]], knuckles: [[16800, 1610]] },
  "1/0": { all: [[14120, 1780]] },
  "1/1": { all: [[16584, 1960]], knuckles: [[17888, 808]] },
  "2/0": { all: [[12032, 3760]] },
  "2/1": { all: [[15648, 1640]], knuckles: [[15896, 152]] },
  "3/0": { all: [[12992, 600]] },
  "3/1": { all: [[18496, 688]] },
  "4/0": { all: [[12032, 1520]] },
  "4/1": { all: [[13952, 1632]] },
  "5/0": {
    all: [
      [27040, 730],
      [27040, 1500],
    ],
  },
  "5/1/0": {
    all: [
      [1936, 808],
      [1936, 2360],
    ],
  },
  "5/1": { all: [[17456, 1640]] },
  "6/0": { all: [[16064, 440]], knuckles: [[15560, 2350]] },
  "6/1": { all: [[15326, 1600]], knuckles: [[17312, 920]] },
  "7/0": { all: [[17328, 1960]] },
  "7/1": { all: [[15664, 752]] },
  "8/0": { all: [[17050, 2560]] },
  "8/1": { all: [[21072, 1752]] },
  "9/0": { all: [[11456, 2100]] },
  "9/1": { all: [[16352, 224]] },
  "11/0": { all: [[14144, 704]] },
  "11/1": { all: [[13584, 512]] },
};

/** The act's end for this hero, the nearer one in height where two ways lead on. */
function end(ram: Uint8Array, knuckles: boolean, y: number): Spot[] {
  const land = ram[ZONE] + "/" + ram[ZONE + 1];
  const at = ENDS[ram[NAMED_ACT] < ram[ZONE + 1] ? `${land}/${ram[NAMED_ACT]}` : land];
  const places = (knuckles && at?.knuckles) || at?.all;
  if (!places) return [];
  const [ex, ey] = places.reduce((a, b) => (Math.abs(b[1] - y) < Math.abs(a[1] - y) ? b : a));
  return [{ kind: "end", x: ex, y: ey }];
}

/** Who opens a wall that breaks, from the zone and the wall's subtype; null for one a switch opens. */
function wall(zone: number, sub: number): SpotKind | null {
  if (zone === 2) return sub & 0x10 ? "knuckles" : (sub & 15) === 2 ? "top" : "breaks";
  if (sub & 0x80) return null;
  if (zone === 6 || zone === 7 || zone === 8) return "knuckles";
  return (zone === 1 || zone === 3) && (sub & 15) === 2 ? "knuckles" : "breaks";
}

/** Everything of the act's list a map marks. `secrets` with it: big rings and ways that break open. */
export function spots(rom: Uint8Array, ram: Uint8Array, secrets: boolean): Spot[] {
  const zone = ram[ZONE];
  const found: Spot[] = [];
  const list = u32(rom, THINGS + (zone * 2 + ram[ZONE + 1]) * 4);
  if (list + 6 > rom.length) return found;
  const live = new Set<number>();
  for (let n = 0, at = OBJECTS.base; n < OBJECTS.count; n++, at += OBJECTS.stride) if (u32(ram, at)) live.add(u16(ram, at + 0x48));
  const last = ram[LAST_POST] & 0x7f;
  for (let n = 0, at = list; n < MOST_THINGS && at + 6 <= rom.length && u16(rom, at) !== 0xffff; n++, at += 6) {
    const kind = rom[at + 4];
    const sub = rom[at + 5];
    const mark = THING_MARKS + n;
    const place = { x: u16(rom, at), y: u16(rom, at + 2) & 0xfff };
    // One that broke keeps its mark and has no record any more.
    const gone = (ram[mark] & 0x80) !== 0 && !live.has(mark);
    if (kind === 0x01) {
      if (!(ram[mark] & 1)) found.push({ kind: "monitor", ...place, holds: sub });
    } else if (kind === 0x34) found.push({ kind: "post", ...place, used: (ram[mark] & 1) !== 0 || (sub & 0x7f) <= last });
    else if (!secrets) continue;
    else if (kind === 0x85) found.push({ kind: "big", ...place, used: ((u32(ram, BIG_RINGS_HAD) >>> (sub & 31)) & 1) !== 0 });
    else if (gone) continue;
    else if (kind === 0x0d) {
      const by = wall(zone, sub);
      if (by) found.push({ kind: by, ...place });
    } else if (kind === 0x05 && ((sub & 0x84) === 0x84 || (sub & 15) === 15)) found.push({ kind: "knuckles", ...place });
  }
  found.push(...end(ram, ram[OBJECTS.base + 0x38] === 2, u16(ram, OBJECTS.base + OBJECTS.yAt)));
  return found;
}

/** Code of the game's guardians: other things keep other counts in the same byte. */
const GUARDS: readonly [number, number][] = [
  [0x63000, 0x82000],
  [0x88500, 0x8d300],
];
export interface Guardian {
  hits: number;
  /** A blow counts now. */
  open: boolean;
}
export function guardians(ram: Uint8Array): Guardian[] {
  const found: Guardian[] = [];
  for (let n = 3, at = OBJECTS.base + 3 * OBJECTS.stride; n < OBJECTS.count; n++, at += OBJECTS.stride) {
    const code = u32(ram, at);
    const hits = ram[at + 0x29];
    const touch = ram[at + 0x28];
    // Just hit, it cannot be touched for a moment and what it had is kept beside. From 17 on the count is not one of blows.
    if (hits < 1 || hits > 16 || (touch ? touch & 0xc0 : !ram[at + 0x25]) || !GUARDS.some(([a, b]) => code >= a && code < b)) continue;
    found.push({ hits, open: touch !== 0 });
  }
  return found;
}

export interface Self {
  hero: Hero;
  /** "fire", "lightning", "bubble", "plain" or "". */
  shield: string;
  rings: number;
  /** In Super or Hyper form. */
  form: boolean;
}
export function self(ram: Uint8Array): Self {
  const has = ram[OBJECTS.base + 0x2b];
  return {
    hero: Math.min(2, ram[OBJECTS.base + 0x38]) as Hero,
    shield: has & 0x10 ? "fire" : has & 0x20 ? "lightning" : has & 0x40 ? "bubble" : has & 1 ? "plain" : "",
    rings: u16(ram, 0xfe20),
    form: ram[0xfe19] !== 0 || ram[0xf667] !== 0,
  };
}

export interface Emeralds {
  /** Each of the seven: 0 not had, 1 had, 2 grey, waiting to be made super, 3 super. */
  each: number[];
  had: number;
  supers: number;
  /** What a second press in the air gives with 50 rings, or "" while no form can be had. */
  next: "" | "Super" | "Hyper";
  /** Taken to the Hidden Palace: the first seven give no form any more. */
  given: boolean;
}
export function emeralds(ram: Uint8Array): Emeralds {
  const had = ram[0xffb0];
  const supers = ram[0xffb1];
  const given = ram[0xffba] !== 0;
  const tails = u16(ram, PLAYER_MODE) === TAILS_ALONE;
  const next = tails ? (supers >= 7 ? "Super" : "") : supers >= 7 ? "Hyper" : had >= 7 && !given ? "Super" : "";
  return { each: [...ram.subarray(0xffb2, 0xffb9)], had, supers, next, given };
}

export interface Field {
  /** 32 rows of 32 squares: 0 nothing, 1 red, 2 blue, 3 bumper, 4 ring, 5 spring, more: the emerald. */
  squares: string;
  x: number;
  y: number;
  /** Quarter turns: 0 up, 1 left, 2 down, 3 right. */
  way: number;
  blue: number;
  /** Rings still to take for a Perfect. */
  rings: number;
}
export function field(ram: Uint8Array): Field | null {
  if (ram[GAME_MODE] !== MODE_BLUE) return null;
  let squares = "";
  for (let i = 0; i < 1024; i++) squares += Math.min(9, ram[0xf100 + i]);
  return {
    squares,
    x: u16(ram, 0xe422) / 256,
    y: u16(ram, 0xe424) / 256,
    way: ((ram[0xe426] + 0x20) >> 6) & 3,
    blue: u16(ram, 0xe438),
    rings: u16(ram, 0xe442),
  };
}

export interface Place {
  x: number;
  y: number;
  /** x, y of every ring left, one after another. */
  rings: number[];
  spots: Spot[];
  guardians: Guardian[];
}
/** The acts whose land the game keeps like the others: not the bonus rooms, the races or the flight in space. */
const hasLand = (zone: number): boolean => zone < 12 || zone === 0x16;
export function place(rom: Uint8Array, ram: Uint8Array, secrets: boolean): Place | null {
  const x = u16(ram, OBJECTS.base + OBJECTS.xAt);
  if (ram[GAME_MODE] !== MODE_LEVEL || !hasLand(ram[ZONE]) || ram[ZONE + 1] > 1 || !x) return null;
  if (u16(ram, ZONE) === 0 && x < JUNGLE_X) return null;
  return {
    x,
    y: u16(ram, OBJECTS.base + OBJECTS.yAt),
    rings: ringPieces({ ram, rom }).flatMap((r) => [r.worldX, r.worldY]),
    spots: spots(rom, ram, secrets),
    guardians: guardians(ram),
  };
}

/** The page that suits a moment which has just begun: the heroes while one is chosen, the map as an act or a blue ball stage starts. */
export function wants(ram: Uint8Array): string | null {
  const mode = ram[GAME_MODE];
  if (mode === MODE_CHOICE) return "moves";
  if (mode === MODE_BLUE) return "map";
  return mode === MODE_LEVEL && ram[0xfe23] === 0 && ram[0xfe24] < 6 ? "map" : null;
}

// The act's land for the panel: the game's own chunks, blocks, tiles and colours in one piece of about 90 KB, sent when
// an act's land stands still, and again when the game changes it.
export const LAND_EVENT = "s3k_land";
export const LAND_KEY = "land.bin";
/** The land's bytes: a head of 16, the chunk numbers row by row, then chunks, blocks, tiles, colours and the face. */
export const LAND_HEAD = 16;
export const CHUNK_BYTES = 0x8000;
export const BLOCK_BYTES = 0x1800;
export const TILE_BYTES = 0xc000;
/** The hero's face beside the lives, which stands in a monitor with a life too: four tiles far behind the others. */
export const FACE_AT = 0x7d4 * 32;
export const FACE_BYTES = 128;
/** The game's own copy of the colours above water. */
const COLOURS = 0xfc00;
const SAMPLES = 64;
/** Frames between two looks, and looks in a row that must agree. */
const LOOK_EVERY = 16;
const AGREE = 4;

/** From which chunk column to which the map shows the land, or all of it while the hero stands outside. */
function span(rom: Uint8Array, ram: Uint8Array): [number, number] {
  const columns = u16(ram, LAYOUT);
  const at = BOUNDS + (ram[ZONE] * 2 + ram[ZONE + 1]) * 8;
  const ends = end(ram, ram[OBJECTS.base + 0x38] === 2, 0);
  const from = u16(rom, at) > 512 ? u16(rom, at) >> 7 : 0;
  const to = Math.min(columns, Math.ceil(Math.max(u16(rom, at + 2) + 320, ...ends.map((e) => e.x + 192)) / 128));
  const x = u16(ram, OBJECTS.base + OBJECTS.xAt) >> 7;
  return x >= from && x < to ? [from, to] : [0, columns];
}

/**
 * Until the camera is at $1400 in Angel Island 1 and that is kept with a star post's number ($1C4D6), memory still holds
 * the blocks and tiles of the opening flight. What the game puts there then, from the cartridge: packed at, goes to.
 */
const JUNGLE_BLOCKS = [0x3a458a, 0x268];
const JUNGLE_TILES = [0x3a944e, 0x17c0];
const MONITOR_TILES = [0x190f4a, 0x4c4 * 32];

export function land(rom: Uint8Array, ram: Uint8Array, vram: Uint8Array): Uint8Array {
  const columns = u16(ram, LAYOUT);
  const rows = Math.min(32, u16(ram, LAYOUT + 4));
  const [from, to] = span(rom, ram);
  const out = new Uint8Array(LAND_HEAD + columns * rows + CHUNK_BYTES + BLOCK_BYTES + TILE_BYTES + 128 + FACE_BYTES);
  out.set([columns >> 8, columns & 0xff, rows, from >> 8, from & 0xff, to >> 8, to & 0xff]);
  let at = LAND_HEAD;
  for (let r = 0; r < rows; r++, at += columns) {
    const row = u16(ram, LAYOUT + 8 + r * 4);
    for (let c = 0; c < columns; c++) out[at + c] = ram[(row + c) & 0xffff];
  }
  out.set(ram.subarray(0, CHUNK_BYTES), at);
  out.set(ram.subarray(BLOCKS, BLOCKS + BLOCK_BYTES), (at += CHUNK_BYTES));
  out.set(vram.subarray(0, TILE_BYTES), (at += BLOCK_BYTES));
  if (u16(ram, ZONE) === 0 && !ram[LAST_POST]) {
    const put = (part: Uint8Array | null, to: number, most: number): void => {
      if (part) out.set(part.subarray(0, most), to);
    };
    put(unpackKosinski(rom, JUNGLE_BLOCKS[0]), at - BLOCK_BYTES + JUNGLE_BLOCKS[1], BLOCK_BYTES - JUNGLE_BLOCKS[1]);
    put(unpackKosinskiParts(rom, JUNGLE_TILES[0]), at + JUNGLE_TILES[1], TILE_BYTES - JUNGLE_TILES[1]);
    put(unpackNemesis(rom, MONITOR_TILES[0]), at + MONITOR_TILES[1], TILE_BYTES - MONITOR_TILES[1]);
  }
  out.set(ram.subarray(COLOURS, COLOURS + 128), (at += TILE_BYTES));
  out.set(vram.subarray(FACE_AT, FACE_AT + FACE_BYTES), at + 128);
  return out;
}

/** What tells one land from another: its size and place, and a sample of its rows, chunks and blocks. */
function stamp(rom: Uint8Array, ram: Uint8Array): string {
  let h = 0;
  const mix = (v: number): void => {
    h = (Math.imul(h, 31) + v) | 0;
  };
  for (let at = LAYOUT; at < LAYOUT + 0x1000; at += 3) mix(ram[at]);
  for (let at = 0; at < CHUNK_BYTES; at += 66) mix(ram[at]);
  for (let at = 0; at < BLOCK_BYTES; at += 34) mix(ram[BLOCKS + at]);
  return [ram[ZONE], ram[ZONE + 1], ...span(rom, ram), h].join(".");
}
const apart = (a: number[], b: number[]): number => a.reduce((n, v, i) => n + (v === b[i] ? 0 : 1), 0);

export function landWatch(machine: Genesis, feed: WatchFeed): GameWatch {
  // A panel window outlives a reload of the game page: a key is never used for two lands.
  const session = Math.floor(Math.random() * 0x7fffffff).toString(36);
  let sent = "";
  let looks: { is: string; tiles: number[]; colours: number[] } = { is: "", tiles: [], colours: [] };
  let shown = looks;
  let same = 0;
  let count = 0;
  let frame = 0;
  return {
    reset() {
      sent = "";
      same = 0;
    },
    afterFrame() {
      if (++frame % LOOK_EVERY) return;
      const { ram, rom } = machine;
      if (!inAct(machine) || !inJungle(ram) || !hasLand(ram[ZONE]) || isDark(machine) || !u16(ram, OBJECTS.base + OBJECTS.xAt)) {
        same = 0;
        return;
      }
      const now = {
        is: stamp(rom, ram),
        tiles: Array.from({ length: SAMPLES }, (_, i) => u32(machine.vdp.vram, 0x200 + i * 0x180)),
        colours: Array.from({ length: SAMPLES }, (_, i) => u16(ram, COLOURS + i * 2)),
      };
      // Some tiles and colours always move (water, lights); while many do, the game is still loading or fading.
      const still = now.is === looks.is && apart(now.tiles, looks.tiles) < 8 && apart(now.colours, looks.colours) < 16;
      looks = now;
      same = still ? same + 1 : 0;
      if (same < AGREE) return;
      if (sent === now.is && apart(now.tiles, shown.tiles) < 20 && apart(now.colours, shown.colours) < 24) return;
      sent = now.is;
      shown = now;
      same = 0;
      feed.push(LAND_EVENT, { key: `${session}.${++count}` }, land(rom, ram, machine.vdp.vram));
    },
  };
}
