// The Humans' own pictures, read from the cartridge as the game reads them: the ground of a level
// (background pieces and the squares of its map) and every sprite frame. The two sets of squares
// of a world are packed; the game's own routine unpacks them in a scratch processor. Pure.
import { s16, u16, u32 } from "../shared/bytes.ts";
import { scratchCpu } from "../shared/scratchcpu.ts";

/** A level is this many squares of 16 pixels, always. */
export const COLUMNS = 32;
export const ROWS = 20;
export const LEVEL_W = COLUMNS * 16;
export const LEVEL_H = ROWS * 16;

const WORLDS = 0x66d42;
const WORLD_COUNT = 6;
const UNPACK = 0x51722;
const PACKED = 0x524e4301;
/** Which worlds have a sky: one colour of the background that changes every 8 lines down the picture. */
const SKIES = 0x365b0;
const SKY = 31;
const SKY_BANDS = 23;
/** The background's own size: it scrolls half as far as the ground, so the whole level needs no more. */
const FAR_W = 416;
const FAR_H = 256;
/** Squares from this number on are the starting places of people and things, not ground. */
const FIRST_PLACE = 0xa9;
const HUT = 0xb9;
const HUT_DOWN = 0x37f40;

/** Sprite frames: which picture (or none) and its palette and mirroring, then the pictures. */
const FRAMES = 0x31a5e;
export const FRAME_COUNT = 0x11e;
const PICTURES = 0x54202;
const SMALL = 0x64942;
const SMALL_EACH = 0x600;
const SMALLEST = 0x64342;
const SMALLEST_EACH = 0x100;
/** Frames whose picture is in one packed set, by the frame's picture number. */
const SET = 0x5e536;
const SET_TILE = 0x31ed6;
const SET_SIZE = 0x31fd0;

export const worldFits = (world: number) => Number.isInteger(world) && world >= 1 && world <= WORLD_COUNT;
const worldAt = (rom: Uint8Array, world: number, field: number) => u32(rom, u32(rom, WORLDS + (world - 1) * 4) + field);

function unpack(rom: Uint8Array, from: number): Uint8Array {
  if (u32(rom, from) !== PACKED) throw new Error("not a packed picture");
  const size = u32(rom, from + 4);
  const { cpu, bytes, ok } = scratchCpu(rom);
  // Its own stack and tables lie at the top; no set of the game's comes near.
  if (size > 0xf000) throw new Error("too big a picture");
  cpu.r[8] = from;
  cpu.r[9] = 0xff0000;
  cpu.r[15] = 0xfffff0;
  // The return address is 0, where the cartridge's vectors are: getting there is the end.
  cpu.pc = UNPACK;
  for (let i = 0; cpu.pc !== 0; i++) {
    if (i > 4_000_000 || !ok()) throw new Error("the picture did not unpack");
    cpu.step();
  }
  return bytes.slice(0, size);
}

/** 0xRRGGBB from the console's colour word. */
export const colour = (c: number) => (((c >> 1) & 7) * 0x24 * 0x10000) | (((c >> 5) & 7) * 0x24 * 0x100) | (((c >> 9) & 7) * 0x24);

export interface WorldArt {
  tiles: Uint8Array;
  /** The first tile of the background's set. */
  second: number;
  /** The world's 64 colours, and those of its sky down the picture (none where it has no sky). */
  colours: number[];
  sky: number[];
}
export function worldArt(rom: Uint8Array, world: number): WorldArt {
  const first = unpack(rom, worldAt(rom, world, 0)),
    second = unpack(rom, worldAt(rom, world, 4));
  const tiles = new Uint8Array(first.length + second.length);
  tiles.set(first);
  tiles.set(second, first.length);
  const palette = worldAt(rom, world, 0x1c),
    sky = worldAt(rom, world, 0x2c);
  const colours = Array.from({ length: 64 }, (_, i) => colour(u16(rom, palette + i * 2)));
  return {
    tiles,
    second: first.length >> 5,
    colours,
    sky: rom[SKIES + world - 1] ? Array.from({ length: SKY_BANDS }, (_, i) => colour(u16(rom, sky + i * 2))) : [],
  };
}

/** One 8 x 8 tile of `tiles` into a picture of colour numbers; colour 0 of a palette leaves what is there. */
function tile(to: Uint8Array, w: number, x: number, y: number, tiles: Uint8Array, at: number, word: number): void {
  const palette = (word >> 9) & 0x30;
  for (let row = 0; row < 8; row++) {
    const line = at + (word & 0x1000 ? 7 - row : row) * 4;
    for (let col = 0; col < 8; col++) {
      const c = word & 0x800 ? 7 - col : col;
      const two = tiles[line + (c >> 1)];
      const ink = c & 1 ? two & 15 : two >> 4;
      if (ink) to[(y + row) * w + x + col] = palette | ink;
    }
  }
}

/** The background's and the level's size in tiles. */
const FAR = { w: FAR_W >> 3, h: FAR_H >> 3 };
const NEAR = { w: LEVEL_W >> 3, h: LEVEL_H >> 3 };
type Plane = { w: number; h: number; words: Uint16Array };

/** One of the game's pieces, a block of tiles from a table of them, laid at a place in tiles. */
function lay(to: Plane, rom: Uint8Array, table: number, n: number, x: number, y: number, base = 0, palette = 0): void {
  if (n >= u16(rom, table + 2)) return;
  let a = table + u16(rom, table + 4 + n * 2);
  const across = u16(rom, a),
    down = u16(rom, a + 2);
  a += 4;
  for (let row = y; row < y + down; row++)
    for (let col = x; col < x + across; col++, a += 2) {
      const word = u16(rom, a) + base;
      if (row >= 0 && row < to.h && col >= 0 && col < to.w) to.words[row * to.w + col] = palette ? (word & 0x1fff) | palette : word;
    }
}

/** A level's ground, ready to be drawn anywhere: only the tiles it uses, and which goes where. */
export interface Ground {
  tiles: Uint8Array;
  /** The background, and before it the squares of the level. */
  far: Uint16Array;
  near: Uint16Array;
  colours: number[];
  sky: number[];
}
export function groundOf(rom: Uint8Array, world: number, art: WorldArt, map: Uint8Array): Ground {
  const far = { ...FAR, words: new Uint16Array(FAR.w * FAR.h) },
    near = { ...NEAR, words: new Uint16Array(NEAR.w * NEAR.h) };
  const table = worldAt(rom, world, 0x10);
  for (let a = worldAt(rom, world, 0x0c); s16(rom, a) >= 0; a += 6)
    // The game gives places in bytes of its screen map: two a tile.
    lay(far, rom, table, u16(rom, a), u16(rom, a + 2) >> 1, u16(rom, a + 4) >> 1, art.second, 0x2000);
  const squares = worldAt(rom, world, 0x20);
  for (let i = 0; i < COLUMNS * ROWS; i++)
    if (map[i] < FIRST_PLACE) lay(near, rom, squares, map[i], (i % COLUMNS) * 2, Math.floor(i / COLUMNS) * 2);
  // The hut everyone comes from: the last piece of the table, by the square that marks its place.
  const hut = map.indexOf(HUT);
  if (hut >= 0)
    lay(
      near,
      rom,
      squares,
      u16(rom, squares + 2) - 1,
      (hut % COLUMNS) * 2,
      Math.floor(hut / COLUMNS) * 2 - 4 + (rom[HUT_DOWN + world - 1] >> 1),
    );
  const numbers = new Map<number, number>();
  for (const { words } of [far, near])
    words.forEach((word, i) => {
      const from = word & 0x7ff;
      let n = numbers.get(from);
      if (n === undefined) numbers.set(from, (n = numbers.size));
      words[i] = (word & 0xf800) | n;
    });
  const tiles = new Uint8Array(numbers.size * 32);
  for (const [from, n] of numbers) tiles.set(art.tiles.subarray(from * 32, from * 32 + 32), n * 32);
  return { tiles, far: far.words, near: near.words, colours: art.colours, sky: art.sky };
}

/** The ground as colours (0xRRGGBB), LEVEL_W x LEVEL_H: the background drawn out to the level's size, then the squares. */
export function groundPixels(g: Ground): Uint32Array {
  const draw = (words: Uint16Array, w: number, h: number) => {
    const px = new Uint8Array(w * h * 64);
    for (const [i, word] of words.entries()) tile(px, w * 8, (i % w) * 8, Math.floor(i / w) * 8, g.tiles, (word & 0x7ff) * 32, word);
    return px;
  };
  const far = draw(g.far, FAR.w, FAR.h),
    near = draw(g.near, NEAR.w, NEAR.h);
  const to = new Uint32Array(LEVEL_W * LEVEL_H);
  for (let y = 0; y < LEVEL_H; y++) {
    const row = Math.floor((y * FAR_H) / LEVEL_H) * FAR_W;
    const sky = g.sky.length ? g.sky[Math.floor((y * g.sky.length) / LEVEL_H)] : g.colours[SKY];
    for (let x = 0; x < LEVEL_W; x++) {
      const ink = near[y * LEVEL_W + x] || far[row + Math.floor((x * FAR_W) / LEVEL_W)];
      to[y * LEVEL_W + x] = ink === SKY ? sky : g.colours[ink];
    }
  }
  return to;
}

/** A sprite as colour numbers (0: see through), its size in pixels. */
export interface Sprite {
  w: number;
  h: number;
  px: Uint8Array;
}
/** Tiles as the console draws a sprite: down first, then across. `word` carries palette and mirroring. */
function sprite(tiles: Uint8Array, at: number, across: number, down: number, word: number): Sprite {
  const w = across * 8,
    h = down * 8;
  const px = new Uint8Array(w * h);
  for (let col = 0; col < across; col++)
    for (let row = 0; row < down; row++)
      tile(px, w, (word & 0x800 ? across - 1 - col : col) * 8, row * 8, tiles, at + (col * down + row) * 32, word);
  return { w, h, px };
}

const BEASTS = 0x5f206;
const BEAST_FRAMES = 0x30662;
const FLYERS = 0x5ec06;
const FLYER_LOOKS = 0x30530;
const FLYER_FRAMES = 0x305aa;
const SPRINGS = 0x62f26;
const SPRING_EACH = 0x302;
/** The pictures of the actions, 16 x 24 each, and after them the rope. */
const BAR = 0x53242;
const ACTION_BYTES = 6 * 32;
const ROPE_TILE = 0x48 + 0x1e;

/** A walking dinosaur's 24 tiles at a step, and how the game shows them; from the fifteenth step on it looks the other way. */
export function beastTiles(rom: Uint8Array, step: number): { tiles: Uint8Array; word: number } | null {
  if (step < 0 || step >= 28) return null;
  const at = BEASTS + u16(rom, BEAST_FRAMES + (step % 14) * 2);
  return { tiles: rom.subarray(at, at + 24 * 32), word: step >= 14 ? 0x6800 : 0x6000 };
}

/** Every sprite of one world, each read once. */
export class Sprites {
  private readonly rom: Uint8Array;
  private readonly world: number;
  private readonly set: Uint8Array;
  private readonly made = new Map<string, Sprite | null>();
  constructor(rom: Uint8Array, world: number) {
    this.rom = rom;
    this.world = world;
    this.set = unpack(rom, SET);
  }
  private keep(key: string, make: () => Sprite | null): Sprite | null {
    let one = this.made.get(key);
    if (one === undefined) this.made.set(key, (one = make()));
    return one;
  }
  /** A frame of people and things, by the game's own number. */
  frame(n: number): Sprite | null {
    return this.keep(`f${n}`, () => {
      const { rom } = this;
      if (n < 0 || n >= FRAME_COUNT) return null;
      const picture = s16(rom, FRAMES + n * 4),
        look = u16(rom, FRAMES + n * 4 + 2);
      if (picture < 0) return null;
      if (picture >= 0x3b6) return sprite(rom, SMALLEST + (this.world - 1) * SMALLEST_EACH + (picture - 0x3b6) * 128, 2, 2, look);
      if (picture >= 0x384) return sprite(rom, SMALL + (this.world - 1) * SMALL_EACH + (picture - 0x384) * 128, 2, 2, look);
      const count = u16(rom, PICTURES);
      if (picture >= count) return null;
      const packed = rom[SET_TILE + picture];
      const size = packed === 0xff ? rom[PICTURES + 4 + picture * 4] : rom[SET_SIZE + picture];
      const across = ((size >> 2) & 3) + 1,
        down = (size & 3) + 1;
      if (packed !== 0xff) return sprite(this.set, packed * 32, across, down, look);
      return sprite(rom, PICTURES + 4 + count * 4 + u16(rom, PICTURES + 4 + picture * 4 + 2) * 32, across, down, look);
    });
  }
  /** Two sprites of 32 x 24 side by side. */
  private pair(tiles: Uint8Array, at: number, look: number): Sprite {
    const parts = [sprite(tiles, at, 4, 3, look), sprite(tiles, at + 12 * 32, 4, 3, look)];
    if (look & 0x800) parts.reverse();
    const px = new Uint8Array(64 * 24);
    for (let y = 0; y < 24; y++) for (const [i, one] of parts.entries()) px.set(one.px.subarray(y * 32, y * 32 + 32), y * 64 + i * 32);
    return { w: 64, h: 24, px };
  }
  /** A dinosaur that walks, by its step. */
  beast(step: number): Sprite | null {
    return this.keep(`b${step}`, () => {
      const one = beastTiles(this.rom, step);
      return one && this.pair(one.tiles, 0, one.word);
    });
  }
  /** A flying dinosaur, by the beat of its wings. */
  flyer(beat: number): Sprite | null {
    return this.keep(`p${beat}`, () => {
      if (beat < 0 || beat >= 12) return null;
      const look = this.rom[FLYER_LOOKS + beat];
      return sprite(this.rom, FLYERS + u16(this.rom, FLYER_FRAMES + (look & 3) * 2), 4, 3, look & 0x80 ? 0x6800 : 0x6000);
    });
  }
  spring(): Sprite {
    const at = SPRINGS + (this.world - 1) * SPRING_EACH;
    return this.keep("s", () => this.pair(this.rom, at + 2, u16(this.rom, at)))!;
  }
  /** One 8 x 16 length of a rope let down. */
  rope(): Sprite {
    return this.keep("r", () => sprite(this.rom, BAR + ROPE_TILE * 32, 1, 2, 0x6000))!;
  }
  /** The game's picture of an action (its number from 1), as on its bar. */
  action(n: number): Sprite {
    return this.keep(`a${n}`, () => sprite(this.rom, BAR + (n - 1) * ACTION_BYTES, 2, 3, 0x6000))!;
  }
}
