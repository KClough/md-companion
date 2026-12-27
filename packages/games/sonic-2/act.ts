// What the second-screen pages know of an act beyond the figures in status.ts: the whole ground in the
// game's own art, everything placed on it, the guardian's hits, the rings still wanted, the special stage.
// All of it from work RAM and the cartridge; nothing is written.
//
// Facts from the Sonic Retro community's disassembly (s2disasm: LevelSizeLoad, ObjectsManager,
// RingsManager_Setup, Obj26, Obj79, Obj2F, Obj32, SSObjectsManager, Obj5A and the guardians' own objects;
// addresses and formats only), each found again in revision 01. Placed things: six bytes each, x, then y
// in 12 bits under four flags (bit 15: it keeps a byte that says it is gone), kind, variant.
import type { Genesis } from "../../machine/src/genesis.ts";
import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import { ART_MAP_EVENT, artMapWatch, bytesToBase64 } from "../shared/artmap.ts";
import { u16 } from "../shared/bytes.ts";
import { LIST, LIST_BYTES } from "./rings.ts";
import { BLOCKS, CAMERA_X, CAMERA_Y, CHUNKS, GAME_MODE, LAYOUT, MODE_LEVEL, OBJECTS, TWO_PLAYER, ZONE, layoutCell } from "./wideview.ts";

/** Per act eight bytes: the camera's least and greatest x, then y. */
const SIZES = 0xc054;
/** Offsets by act to the things and the rings placed on it. */
const PLACED = 0xe6800;
const PLACED_RINGS = 0xe4300;
/** A byte for each thing that keeps one: bit 7 loaded, bit 0 broken or used. */
const KEPT = 0xfc02;
const KEPT_INDEX = 0x23;
const LAST_POST = 0xfe30;
const CLOCK_RUNS = 0xfe1e;
const LIFE_FLAGS = 0xfe1b;
const RINGS = 0xfe20;
const RINGS_TAILS = 0xfed0;
const RINGS_LYING = 0xff40;
const EMERALDS = 0xffb1;
const EMERALD_LIST = 0xffb2;
const SUPER = 0xfe19;
const PLAYER_MODE = 0xff70;
const WATER_ON = 0xf730;
const WATER_Y = 0xf646;
const NORMAL_PALETTE = 0xfb00;
const TILE_QUEUE = 0xf680;
/** Rings a new star post, or a jump with every emerald, asks for. */
export const RINGS_FOR_STAGE = 50;

const MONITOR = 0x26,
  POST = 0x79,
  SIGN = 0x0d,
  CAPSULE = 0x3e,
  GROUND_BREAKS = 0x2f,
  ROCK_BREAKS = 0x32;

/** The chunks' picture: 16 by 16 of them, 128 pixels each, then a row of the monitors' signs. */
export const CHUNK = 128;
export const ATLAS = CHUNK * 16;
/** Monitor variants a one-player act uses, and the first of the four tiles of each one's sign (Obj26's frames). */
export const SIGNS: Record<number, number> = { 1: 0x7d4, 4: 0x26a4, 5: 0x6a8, 6: 0x6ac, 7: 0x6b0 };
const SIGN_ORDER = Object.keys(SIGNS).map(Number);
/** Where a monitor's sign, 16 by 16, lies in the chunks' picture. */
export const signAt = (holds: number): [number, number] => [SIGN_ORDER.indexOf(holds) * 16, ATLAS];
/** Dark blue behind the ground: the far background moves at a speed of its own and cannot be in a map. */
const BEHIND = 0x420;

/** The build whose tables these are: the three places that name them. */
export function knownTables(rom: Uint8Array): boolean {
  return u16(rom, 0x17ac6) === 0x000e && u16(rom, 0x17ac8) === 0x6800 && u16(rom, 0x172ce) === 0x43f9 && u16(rom, 0x172d2) === 0x4300;
}

export const inOnePlayerAct = (ram: Uint8Array): boolean => ram[GAME_MODE] === MODE_LEVEL && u16(ram, TWO_PLAYER) === 0;
export const actKey = (ram: Uint8Array): string => `act ${ram[ZONE]}-${ram[ZONE + 1]}`;
const actIndex = (ram: Uint8Array): number => ram[ZONE] * 2 + (ram[ZONE + 1] & 1);

function atlasCell(ram: Uint8Array, x: number, y: number): number {
  if (y >= 256) {
    const holds = SIGN_ORDER[x >> 1];
    // Sprites count their tiles downwards first.
    return holds ? 0x8000 | (SIGNS[holds]! + (x & 1) * 2 + (y & 1)) : 0;
  }
  const chunk = (y >> 4) * 16 + (x >> 4);
  const block = u16(ram, CHUNKS + chunk * 0x80 + ((y >> 1) & 7) * 0x10 + ((x >> 1) & 7) * 2);
  const [xf, yf] = [(block >> 10) & 1, (block >> 11) & 1];
  const cell = u16(ram, BLOCKS + (block & 0x3ff) * 8 + (((y & 1) ^ yf) * 2 + ((x & 1) ^ xf)) * 2);
  return cell ^ (xf << 11) ^ (yf << 12);
}

/** One bit a tile of video memory, as hex: set where at least three quarters of it is drawn, so that it hides what is behind. */
function solidTiles(vram: Uint8Array): string {
  let out = "";
  for (let tile = 0; tile < 0x800; tile += 4) {
    let bits = 0;
    for (let n = 0; n < 4; n++) {
      let drawn = 0;
      for (let at = (tile + n) * 32, end = at + 32; at < end; at++) drawn += (vram[at]! & 0xf0 ? 1 : 0) + (vram[at]! & 15 ? 1 : 0);
      if (drawn >= 48) bits |= 8 >> n;
    }
    out += bits.toString(16);
  }
  return out;
}

/** Makes the chunks' picture once for each act, in the act's dry colours. */
export function actWatch(machine: Genesis, sink: WatchFeed): GameWatch {
  const cram = new Uint16Array(64);
  const regs = new Uint8Array(32);
  const vdp = Object.create(machine.vdp, {
    cram: {
      get: () => {
        for (let i = 0; i < 64; i++) cram[i] = u16(machine.ram, NORMAL_PALETTE + i * 2);
        cram[0] = BEHIND;
        return cram;
      },
    },
    reg: {
      get: () => {
        regs.set(machine.vdp.reg);
        regs[7] = 0;
        return regs;
      },
    },
  });
  const seen = Object.create(machine, { vdp: { value: vdp } }) as Genesis;
  const feed: WatchFeed = Object.create(sink, {
    push: {
      value: (kind: string, fields: Record<string, string>, data?: Uint8Array) =>
        sink.push(kind, kind === ART_MAP_EVENT ? { ...fields, solid: solidTiles(machine.vdp.vram) } : fields, data),
    },
  });
  return artMapWatch({
    areaSize: () => [ATLAS, ATLAS + 16],
    areaKey: (_rom, ram) => actKey(ram),
    // The clock starts once the title card has gone and its tiles have made way for the monitors'.
    inPlay: ({ ram }) => inOnePlayerAct(ram) && ram[CLOCK_RUNS] !== 0 && u16(ram, TILE_QUEUE) === 0 && u16(ram, TILE_QUEUE + 2) === 0,
    cell: (_rom, ram, layer, x, y) => (layer ? 0 : atlasCell(ram, x, y)),
    // The act's own lines cycle; the players' does not.
    settleSum: (colours) => colours.subarray(1, 16).reduce((a, b) => a + b, 0),
  })(seen, feed);
}

export type MarkKind = "post" | "end" | "monitor" | "breaks";
export interface Mark {
  x: number;
  y: number;
  kind: MarkKind;
  /** A star post's number, what a monitor holds. */
  n: number;
  /** Easily missed: behind the scenery, an extra life, a shield, ground that breaks. Shown once asked for. */
  secret: boolean;
  /** Wholly behind the scenery. */
  behind: boolean;
  /** A star post passed, or one before it: it no longer counts. */
  used: boolean;
}
export interface ActMap {
  key: string;
  /** The act's part of the ground, in pixels. */
  left: number;
  top: number;
  width: number;
  height: number;
  /** Chunks: 16 rows of 128, as base64. */
  chunks: string;
  /** Rings lying in sight: x and y by turns. Then those behind the scenery. */
  rings: number[];
  behind: number[];
  marks: Mark[];
  /** Where the water stands, or null. */
  water: number | null;
  x: number;
  y: number;
  view: { x: number; y: number };
}

interface Placed {
  x: number;
  y: number;
  kind: number;
  variant: number;
  /** Its byte in KEPT, or 0 for none. */
  index: number;
}
function placed(rom: Uint8Array, act: number): Placed[] {
  const out: Placed[] = [];
  let index = 0;
  for (let at = PLACED + u16(rom, PLACED + act * 2); at + 6 <= rom.length && u16(rom, at) !== 0xffff && out.length < 600; at += 6) {
    const y = u16(rom, at + 2);
    out.push({ x: u16(rom, at), y: y & 0xfff, kind: rom[at + 4]!, variant: rom[at + 5]!, index: y & 0x8000 ? ++index : 0 });
  }
  return out;
}
/** Loaded, and yet none of its kind is there: broken. */
function broken(ram: Uint8Array, p: Placed): boolean {
  if (!p.index || !(ram[KEPT + p.index]! & 0x80)) return false;
  for (let n = 0, at = OBJECTS.base; n < OBJECTS.count; n++, at += OBJECTS.stride)
    if (ram[at] === p.kind && ram[at + KEPT_INDEX] === p.index) return false;
  return true;
}
/** Is a square of `cells` by `cells` round this place covered by ground drawn in front of everything? */
function covered(ram: Uint8Array, solid: string, x: number, y: number, cells: number): boolean {
  const [left, top] = [(x >> 3) - (cells >> 1), (y >> 3) - (cells >> 1)];
  for (let row = 0; row < cells; row++)
    for (let column = 0; column < cells; column++) {
      const cell = layoutCell(ram, 0, left + column, top + row);
      const tile = cell & 0x7ff;
      if (!(cell & 0x8000) || !(Number.parseInt(solid[tile >> 2]!, 16) & (8 >> (tile & 3)))) return false;
    }
  return true;
}

/** Everything the act holds that is still there. `rom` null: a build whose tables are not known. */
export function marks(rom: Uint8Array | null, ram: Uint8Array, solid: string): Mark[] {
  if (!rom) return [];
  const out: Mark[] = [];
  const all = placed(rom, actIndex(ram));
  const last = ram[LAST_POST]! & 0x7f;
  const plain = { n: 0, secret: false, behind: false, used: false };
  for (const p of all) {
    const at = { ...plain, x: p.x, y: p.y };
    if (p.kind === MONITOR && SIGNS[p.variant] && !(p.index && ram[KEPT + p.index]! & 1)) {
      const behind = covered(ram, solid, p.x, p.y, 4);
      out.push({ ...at, kind: "monitor", n: p.variant, behind, secret: behind || p.variant === 1 || p.variant === 6 });
    } else if (p.kind === POST) out.push({ ...at, kind: "post", n: p.variant & 0x7f, used: (p.variant & 0x7f) <= last });
    else if ((p.kind === GROUND_BREAKS && !(p.variant & 0x0f)) || p.kind === ROCK_BREAKS) {
      if (!broken(ram, p)) out.push({ ...at, kind: "breaks", secret: true });
    }
  }
  // An act with a guardian ends at its capsule; its signpost belongs to the race for two.
  const end = all.find((p) => p.kind === CAPSULE) ?? all.find((p) => p.kind === SIGN);
  if (end) out.push({ ...plain, x: end.x, y: end.y, kind: "end" });
  return out;
}

export function actMap(rom: Uint8Array | null, ram: Uint8Array, solid: string): ActMap {
  const list = marks(rom, ram, solid);
  let [columns, first, rows] = [0, 16, 0];
  for (let row = 0; row < 16; row++)
    for (let column = 0; column < 128; column++)
      if (ram[LAYOUT + row * 0x100 + column]) {
        columns = Math.max(columns, column + 1);
        first = Math.min(first, row);
        rows = row + 1;
      }
  let [top, right, bottom] = [0, columns * CHUNK, rows * CHUNK];
  if (rom) {
    const at = SIZES + actIndex(ram) * 8;
    const signed = (a: number) => (u16(rom, a) << 16) >> 16;
    const [far, from, to] = [signed(at + 2), signed(at + 4), signed(at + 6)];
    right = Math.min(right, Math.max(far + 320, ...list.map((m) => m.x + 240)));
    // Above 0 the act goes round from bottom to top.
    if (from < 0) bottom = 2048;
    else if (to > 0) [top, bottom] = [from, Math.min(2048, to + 224)];
    // Without the empty sky above all of it and the empty rows below.
    top = Math.max(top, Math.min(first * CHUNK, ...list.map((m) => m.y - 64)));
    bottom = Math.min(bottom, Math.max(rows * CHUNK, ...list.map((m) => m.y + 64)));
  }
  const chunks = new Uint8Array(16 * 128);
  for (let row = 0; row < 16; row++) chunks.set(ram.subarray(LAYOUT + row * 0x100, LAYOUT + row * 0x100 + 128), row * 128);
  const rings: number[] = [];
  const behind: number[] = [];
  for (let at = LIST + 6; at < LIST + LIST_BYTES; at += 6) {
    const [x, y] = [u16(ram, at + 2), u16(ram, at + 4)];
    if (x === 0xffff) break;
    if (u16(ram, at) === 0 && (x || y)) (covered(ram, solid, x, y, 2) ? behind : rings).push(x, y);
  }
  return {
    key: actKey(ram),
    left: 0,
    top,
    width: right,
    height: bottom - top,
    chunks: bytesToBase64(chunks),
    rings,
    behind,
    marks: list,
    water: ram[WATER_ON] && ram[ZONE] !== 10 ? u16(ram, WATER_Y) : null,
    x: u16(ram, OBJECTS.base + 8),
    y: u16(ram, OBJECTS.base + 12) & 2047,
    view: { x: u16(ram, CAMERA_X), y: u16(ram, CAMERA_Y) & 2047 },
  };
}

/** The rings and emeralds of the game so far and what the next ones give. */
export interface Hunt {
  rings: number;
  /** Rings the act was laid out with, those still lying, and those left in ring monitors. */
  laid: number;
  lying: number;
  boxed: number;
  /** Rings for the next extra life, or null once both are won in this act. */
  life: number | null;
  /** Star posts that can still open a special stage, of how many. */
  posts: number;
  allPosts: number;
  emeralds: boolean[];
  /** Tails cannot turn super. */
  tails: boolean;
  super: boolean;
}
export function hunt(rom: Uint8Array | null, ram: Uint8Array): Hunt {
  let laid = 0;
  if (rom)
    for (let at = PLACED_RINGS + u16(rom, PLACED_RINGS + actIndex(ram) * 2); laid < 400 && u16(rom, at) !== 0xffff; at += 4)
      laid += ((rom[at + 2]! >> 4) & 7) + 1;
  const all = rom ? placed(rom, actIndex(ram)) : [];
  const posts = all.filter((p) => p.kind === POST);
  const flags = ram[LIFE_FLAGS]!;
  return {
    rings: u16(ram, RINGS),
    laid,
    lying: u16(ram, RINGS_LYING),
    boxed: 10 * all.filter((p) => p.kind === MONITOR && p.variant === 4 && !(p.index && ram[KEPT + p.index]! & 1)).length,
    life: !(flags & 2) ? 100 : !(flags & 4) ? 200 : null,
    posts: posts.filter((p) => (p.variant & 0x7f) > (ram[LAST_POST]! & 0x7f)).length,
    allPosts: posts.length,
    emeralds: Array.from({ length: 7 }, (_, n) => ram[EMERALDS]! >= 7 || ram[EMERALD_LIST + n]! !== 0),
    tails: u16(ram, PLAYER_MODE) === 2,
    super: ram[SUPER]! !== 0,
  };
}

const MODE_STAGE = 0x10,
  STAGE = 0xfe16,
  STAGE_PART = 0xfe17,
  STAGE_WANTS = 0xdb8c,
  STAGE_NEXT = 0xdb88,
  STAGE_RING = 0x60,
  STAGE_BLOCK_END = 0x9000;
export interface Stage {
  /** 1 to 7; its part, 1 to 3. */
  stage: number;
  part: number;
  parts: number;
  rings: number;
  wants: number;
  /** Rings of this part on the track or still to come. */
  ahead: number;
  emeralds: boolean[];
}
/** The special stage under way, once it has said what it wants. For two players it is a race. */
export function specialStage(ram: Uint8Array): Stage | null {
  const [part, wants, next] = [ram[STAGE_PART]!, u16(ram, STAGE_WANTS), u16(ram, STAGE_NEXT + 2)];
  if (ram[GAME_MODE] !== MODE_STAGE || u16(ram, 0xfe00) || !part || part > 3 || !wants) return null;
  let ahead = 0;
  // Two bytes a ring or (bit 6) a bomb; $FE is the hand that counts, $FD the emerald, $FF and $FC go on.
  for (let at = next; at < STAGE_BLOCK_END; at++) {
    const code = ram[at]!;
    if (code === 0xfe || code === 0xfd) break;
    if (code >= 0x80) continue;
    if (!(code & 0x40)) ahead++;
    at++;
  }
  for (let n = 0, at = OBJECTS.base; n < 128; n++, at += OBJECTS.stride) if (ram[at] === STAGE_RING && ram[at + 0x24]! < 6) ahead++;
  return {
    stage: ram[STAGE]! + 1,
    part,
    parts: 3,
    rings: u16(ram, RINGS) + u16(ram, RINGS_TAILS),
    wants,
    ahead,
    emeralds: Array.from({ length: 7 }, (_, n) => ram[EMERALD_LIST + n]! !== 0),
  };
}

export interface Guardian {
  name: string;
  left: number;
  all: number;
  /** A blow would count at this moment. */
  open: boolean;
  how: string;
}
/** Hits left stand at +$21 or +$32 of the guardian's first object; the parts that come with it hold 0 there. */
const GUARDIANS: Record<number, [name: string, at: number, all: number, how: string]> = {
  0x56: ["Drill car", 0x21, 8, "Jump onto him from above. The drill in front hurts, and he shoots it off when one hit is left."],
  0x5d: ["Slime pump", 0x21, 8, "Hit him while the pump fills the tank. Stay out from under a full tank: the slime hurts."],
  0x89: [
    "Hammer",
    0x32,
    8,
    "A pillar he strikes shoots an arrow into the other one. Step on the arrow to reach him, on the side away from the hammer.",
  ],
  0x51: ["Claws", 0x32, 8, "The sparks under him hurt. Hit him from above or from the side, never from below."],
  0x52: ["Lava boat", 0x32, 8, "He comes up out of the lava. The flame shoots out in front: hit him from behind or above before he sinks."],
  0x57: [
    "Drills",
    0x32,
    8,
    "While he flies, the drills point up: hit him from the side. While he drives, they point ahead: jump onto him. Stones and spikes fall in between.",
  ],
  0x55: [
    "Oil boat",
    0x32,
    8,
    "Hit him each time he comes up out of the oil. The spiked chain and the laser cannot be beaten, only dodged.",
  ],
  0x54: [
    "Ring of balls",
    0x32,
    8,
    "Jump in between the balls. Each hit lets one ball go, which then bounces about. Later he fires a laser.",
  ],
  0xc5: [
    "Laser cage",
    0x21,
    8,
    "He can be hit only while the case is open for its laser. The small platforms carry you up, but hurt from below.",
  ],
  0xaf: ["Silver Sonic", 0x21, 8, "Hit him while he stands or walks. While he rolls or shows his spikes, he hurts you."],
  0xc7: ["Death Egg Robot", 0x21, 12, "Hit the front of his body. His arms, his bombs and his weight hurt, and there are no rings here."],
};
export function guardian(ram: Uint8Array): Guardian | null {
  if (!inOnePlayerAct(ram)) return null;
  for (let n = 16, at = OBJECTS.base + 16 * OBJECTS.stride; n < 128; n++, at += OBJECTS.stride) {
    const known = GUARDIANS[ram[at]!];
    if (!known) continue;
    const [name, where, all, how] = known;
    const left = ram[at + where]!;
    if (left < 1 || left > all) continue;
    const touch = ram[at + 0x20]!;
    return { name, left, all, open: touch !== 0 && (touch & 0xc0) === 0, how };
  }
  return null;
}
