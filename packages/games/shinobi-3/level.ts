// A scene's ground and what stands in it. A round has two or three sections, a section up to eight parts, and each part
// is a scene with a map of its own. The game unpacks the whole map into work RAM: blocks of 16 pixels, one byte each, in
// lines of 32, a line being a column in a scene that goes sideways and a row in one that goes up or down. A block is
// four of the chip's entries in the cartridge. The routines that draw ahead of the camera ($2A6C and $2AD6 in the
// checked cartridge) read the same, so the whole scene is known from its first picture on.
import { s16, u16, u32 } from "../shared/bytes.ts";

export const ROUND = 0x37a6;
export const SECTION = 0x37a8;
export const PART = 0x37aa;
/** The scene's camera, across and down. */
export const CAMERA_X = 0xe000;
export const CAMERA_Y = 0xe004;
/** The picture shakes by this many lines. */
export const SHAKE = 0x16c4;
const MAP = 0x177c;
const BLOCKS = 0x16bc;
/** How the scene scrolls. Bit 0 of the second byte: up and down. */
const MODE = 0x147;
/** The furthest the camera goes to the right. */
export const LAST_X = 0x14a;
/** The routine that runs the game now, and its step. */
const ROUTINE = 0x2a;
const STEP = 0x32;
/** The routine that was running, while another takes its place for a moment. */
const UNDER = 0x2e;
/** Play, and the steps of it from the moment the scene stands behind a black screen to the moment it is black again. */
const PLAY = 0xaeda;
const PLAYING = [0x14, 0x24] as const;
/** The title's demos. */
const DEMO = 0x7c90;
const SHOWING = [8, 0x10] as const;
/** The pause, and the ninjitsu, which stop the rest of the scene. */
const OVER = new Set([0xb4d2, 0x229d8, 0x22a96]);
const LINE = 32;
const LINES = 256;

/** The code this was read from, so that nothing is asked of another cartridge. */
const CODE: readonly (readonly [number, number])[] = [
  [0x14ca, 0x34106afa],
  [0x14e6, 0x66e03028],
  [0x2a6c, 0x30280010],
  [0x2b72, 0x4df90080],
  [0x12718, 0x48e7fffe],
  [0x126d2, 0x48e7ff7e],
  [0x26fd4, 0x3038e000],
];
export const sameCode = (rom: Uint8Array): boolean => rom.length >= 0x100000 && CODE.every(([at, code]) => u32(rom, at) === code);

/** The scene as one number, and -1 while there is none: the title, a card, the story. */
export function sceneNumber(ram: Uint8Array): number {
  const routine = u32(ram, ROUTINE);
  const over = OVER.has(routine);
  const under = over ? u32(ram, UNDER) : routine;
  if (under !== PLAY && under !== DEMO) return -1;
  const [first, last] = under === PLAY ? PLAYING : SHOWING;
  const step = u16(ram, STEP);
  if (!over && (step < first || step > last)) return -1;
  if (ram[ROUND] > 6 || ram[SECTION] > 2 || ram[PART] > 7) return -1;
  return ram[ROUND] * 64 + ram[SECTION] * 8 + ram[PART];
}
export const sceneOf = (round: number, section: number, part = 0): number => (round - 1) * 64 + (section - 1) * 8 + part;

/** On the horse and on the board the ground has no map: both planes go round and round. */
const LOOPS = new Set([sceneOf(2, 1), sceneOf(4, 1), sceneOf(4, 3)]);
export const loops = (scene: number): boolean => LOOPS.has(scene);
/** Two guardians fill the console's picture from edge to edge: nothing is drawn beside it. */
const FILLED = new Set([sceneOf(3, 3), sceneOf(7, 3)]);
export const filled = (scene: number): boolean => FILLED.has(scene);
/** A guardian's room. Its lists of enemies and crates are left over from the section before. */
export const guarded = (scene: number): boolean => ((scene >> 3) & 7) === 2;
export const upright = (ram: Uint8Array): boolean => (ram[MODE] & 1) === 1;

/** The chip's entry for a cell of the scene. */
export function entry(rom: Uint8Array, ram: Uint8Array, x: number, y: number): number {
  const bx = x >> 1;
  const by = y >> 1;
  const [line, at] = upright(ram) ? [by, bx] : [bx, by];
  if (line < 0 || line >= LINES || at < 0 || at >= LINE) return 0;
  return u16(rom, u32(ram, BLOCKS) + ram[MAP + line * LINE + at] * 8 + (y & 1) * 4 + (x & 1) * 2);
}

export interface Area {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Lines, in blocks: so many empty ones and then so few with something on them are left over from drawing, past the end. */
const GAP = 12;
const SCRAP = 4;

/** The part of the map that has something on it, in pixels: the rest is not part of the scene. */
export function area(ram: Uint8Array): Area | null {
  let to = -1;
  let end = 0;
  // The stretch under way: where it began, and whether it began after a gap.
  let begun = 0;
  let after = false;
  let last = -1;
  for (let line = 0; line < LINES; line++) {
    let used = false;
    for (let at = 0; at < LINE; at++) {
      if (!ram[MAP + line * LINE + at]) continue;
      used = true;
      to = Math.max(to, at);
    }
    if (!used) continue;
    if (line - last > GAP) {
      begun = line;
      after = last >= 0;
    }
    last = line;
    if (!after || line - begun >= SCRAP) end = line + 1;
  }
  if (end === 0) return null;
  return upright(ram)
    ? { left: 0, top: 0, width: (to + 1) * 16, height: end * 16 }
    : { left: 0, top: 0, width: end * 16, height: LINE * 16 };
}

/** By section, then round: a list for each part of what stands there from the start. */
const FIXTURES = 0x27178;
const FIXTURE_SIZE = 16;
export const CRATE = 8;
export const DOOR = 5;
export interface Fixture {
  /** Its bit in the game's marks for what is started or done with. */
  number: number;
  kind: number;
  x: number;
  y: number;
  detail: number;
}
const lists = new WeakMap<Uint8Array, Map<number, Fixture[]>>();

/** The crates, doors, lifts and the like of a scene, from the cartridge. */
export function fixtures(rom: Uint8Array, scene: number): readonly Fixture[] {
  let known = lists.get(rom);
  if (!known) lists.set(rom, (known = new Map()));
  let list = known.get(scene);
  if (list) return list;
  known.set(scene, (list = []));
  const section = (scene >> 3) & 7;
  // The guardians' rooms have none.
  if (scene < 0 || section > 1) return list;
  const parts = u32(rom, FIXTURES + (section * 8 + (scene >> 6)) * 4);
  // The three parts of the base in round two share one list.
  const from = u32(rom, parts + (scene >> 3 === sceneOf(2, 2) >> 3 ? 0 : (scene & 7) * 4));
  if (from === 0 || from >= rom.length) return list;
  for (let at = from; u16(rom, at) < 0x20 && list.length < 32; at += FIXTURE_SIZE)
    list.push({ number: list.length, kind: u16(rom, at), x: s16(rom, at + 10), y: s16(rom, at + 12), detail: u16(rom, at + 14) });
  return list;
}

/** Scenes where the camera never leaves the lowest part of the map: what is above is filling. */
const LOW = new Set([sceneOf(3, 1), ...[0, 1, 4, 5, 6].map((p) => sceneOf(6, 2, p)), ...[0, 2, 3].map((p) => sceneOf(7, 1, p))]);
const HIGHEST_Y = 0x14c;
/** The status display covers this much of the picture. */
const STATUS = 24;
const SCREEN_W = 320;
const SCREEN_H = 224;

/** The part of a scene a player can see: what a map of it shows. Null where the ground goes round and round. */
export function room(ram: Uint8Array): Area | null {
  const scene = sceneNumber(ram);
  if (scene < 0 || loops(scene) || filled(scene)) return null;
  const all = area(ram);
  if (!all) return null;
  const width = Math.max(SCREEN_W, Math.min(all.width, u16(ram, LAST_X) + SCREEN_W));
  const first = s16(ram, HIGHEST_Y);
  const last = s16(ram, HIGHEST_Y + 2);
  const low = scene >> 3 === 0 || LOW.has(scene) || (guarded(scene) && first === last);
  const top = low ? (last + STATUS) & ~15 : 0;
  return { left: 0, top, width, height: Math.max(SCREEN_H - STATUS, last + SCREEN_H - top) };
}

/** The eight rooms of the mansion in round six are one maze. */
export const maze = (scene: number): boolean => scene >> 3 === sceneOf(6, 2) >> 3;
/** Where a door comes out: a room of the maze by its part, or -1, the guardian. */
export const leads = (door: Fixture): number => door.detail - 1;

/** The number of the door that is on the shortest way from a room to the guardian, or -1. */
export function wayOut(rom: Uint8Array, scene: number): number {
  if (!maze(scene)) return -1;
  const first = scene & ~7;
  const doors = (part: number): Fixture[] => fixtures(rom, first + part).filter((f) => f.kind === DOOR);
  const seen = new Set([scene & 7]);
  let edge = doors(scene & 7).map((d) => ({ d, to: leads(d) }));
  while (edge.length) {
    const next: typeof edge = [];
    for (const { d, to } of edge) {
      if (to < 0) return d.number;
      if (seen.has(to)) continue;
      seen.add(to);
      for (const o of doors(to)) next.push({ d, to: leads(o) });
    }
    edge = next;
  }
  return -1;
}
