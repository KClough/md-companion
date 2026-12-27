// A stage's two layers. The game keeps a record of each in work RAM: where the camera is, and where in the cartridge
// the layer's plan, pages and tile sets are. The plan is a grid of pages, a page is 10 x 14 blocks of 16 pixels, and
// a block is four of the chip's entries. The routines that draw ahead of the camera ($11564 and $117A8 in the checked
// cartridge) read the same, so what comes next into the picture is known before it does.
const LAYERS = [0x1f7a, 0x1f98];
const PAGE_COLUMNS = 20;
const PAGE_ROWS = 28;
const SCREEN = 320;

export function word(bytes: Uint8Array, at: number): number {
  return (bytes[at] << 8) | bytes[at + 1];
}
export const long = (b: Uint8Array, at: number): number => ((b[at] << 24) | (b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]) >>> 0;
export const s16 = (v: number): number => (v << 16) >> 16;

/** What the game is doing: $0A a round, and in it 3 a stage. */
const DOING = 0xcd0;
const PART = 0xcd4;
/** The round and the stage in it, from 0. The fourth of the first four rounds is the bonus stage. */
const ROUND = 0xcc8;
const STAGE = 0xcca;
const BONUS = 3;
const LAST_ROUND = 4;
/** By round and stage: the parts of the stage where the camera stands still, by the player's place. */
const STANDS = 0x5ddc;
/** The same: where the layers begin, the camera's lowest place, and the lines that bring enemies. */
const STARTS = 0x14008;
const LOWEST = 0x5d60;
const LINES = 0x7f0d6;

/** The stage under way, eight numbers to a round, or -1: the title, the story, the bonus stage. */
export function stageNumber(ram: Uint8Array): number {
  const round = word(ram, ROUND);
  const stage = word(ram, STAGE);
  if (ram[DOING] !== 0x0a || ram[PART] !== 3 || round > LAST_ROUND || stage > 5 || (stage === BONUS && round < LAST_ROUND)) return -1;
  return round * 8 + stage;
}

/** A stage's ends, in pixels of its near layer. */
export function stageEnds(rom: Uint8Array, stage: number): [number, number] {
  const stands = word(rom, word(rom, STANDS + (stage >> 3) * 2) + (stage & 7) * 2);
  const parts = word(rom, stands);
  // A page of filling comes before the start.
  const start = PAGE_COLUMNS * 8;
  // In the last fight the camera never moves.
  if (parts === 0) return [start, start + SCREEN];
  // The player stands 128 pixels into the picture while the camera follows. One stage counts 2 pixels too many.
  return [start, (word(rom, stands + 2 + parts * 8) - 128 + SCREEN) & ~15];
}

/**
 * The rows of pages the camera shows, the first and the one after the last: from the highest line where an enemy comes
 * to the lowest place of the camera. The plans hold more: filling, and a second state of some buildings.
 */
export function stageRows(rom: Uint8Array, stage: number): [number, number] {
  const byRound = STARTS + word(rom, STARTS + (stage >> 3) * 2);
  const start = byRound + word(rom, byRound + (stage & 7) * 2);
  const y = (rom[start + 2] * PAGE_ROWS + rom[start + 3]) * 8;
  const down = y - word(rom, start + 6);
  const lowest = Math.max(word(rom, start + 6), word(rom, word(rom, LOWEST + (stage >> 3) * 2) + (stage & 7) * 2));
  let highest = y;
  for (let at = stageLines(rom, stage); word(rom, at) !== 0xffff; at += 6)
    highest = Math.min(highest, ((word(rom, at + 4) >> 2) & 0x3ff) * 8 + down);
  const page = PAGE_ROWS * 8;
  return [Math.max(1, Math.floor(highest / page)), Math.ceil((lowest + down) / page) + 1];
}

/** The cartridge's list of the enemies that come when the player reaches a line. */
export const stageLines = (rom: Uint8Array, stage: number): number => long(rom, long(rom, LINES + (stage >> 3) * 4) + (stage & 7) * 4);

export class Layer {
  /** The camera's place in the plan, in pixels. */
  x = 0;
  y = 0;
  /** The plane's scroll at that place. */
  scrollX = 0;
  scrollY = 0;
  /** The plan's size in cells of 8 pixels; 0 while there is none. */
  width = 0;
  height = 0;
  private plan = 0;
  private pages = 0;
  private sets = 0;
  private stride = 0;
  private readonly rom: Uint8Array;
  private readonly ram: Uint8Array;
  private readonly at: number;

  constructor(rom: Uint8Array, ram: Uint8Array, plane: number) {
    this.rom = rom;
    this.ram = ram;
    this.at = LAYERS[plane];
  }

  read(): void {
    const { rom, ram, at } = this;
    this.plan = long(ram, at + 0xe);
    this.pages = long(ram, at + 0x12);
    this.stride = word(ram, at + 0x18);
    this.sets = long(ram, at + 0x1a);
    this.scrollX = s16(word(ram, at));
    this.scrollY = s16(word(ram, at + 4));
    // The place is kept as a page and a column in it, 6 columns before the picture's; a column begun counts whole.
    this.x = (ram[at + 2] * PAGE_COLUMNS + ram[at + 3] + 6) * 8 - (this.scrollX & 7);
    this.y = (ram[at + 6] * PAGE_ROWS + ram[at + 7]) * 8 + (this.scrollY & 7);
    const fits =
      this.plan > 0x200 &&
      this.plan < rom.length &&
      this.pages < rom.length &&
      this.sets < rom.length &&
      this.stride > 0 &&
      this.stride < 64;
    this.width = fits ? this.stride * PAGE_COLUMNS : 0;
    // The pages' list follows the plan, or the tile sets do.
    const end = Math.min(...[this.pages, this.sets].filter((a) => a > this.plan));
    this.height = fits && end < rom.length ? Math.floor((end - this.plan) / this.stride) * PAGE_ROWS : 0;
  }

  /** The chip's entry for a cell of the plan. */
  entry(x: number, y: number): number {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return 0;
    const { rom } = this;
    const page = rom[this.plan + Math.floor(y / PAGE_ROWS) * this.stride + Math.floor(x / PAGE_COLUMNS)];
    const place = long(rom, this.pages + page * 4);
    const set = this.sets + (place >>> 28) * 8;
    const block = rom[(place & 0x7ffff) + ((y % PAGE_ROWS) >> 1) * (PAGE_COLUMNS / 2) + ((x % PAGE_COLUMNS) >> 1)];
    const entry = word(rom, long(rom, set) + block * 8 + (y & 1) * 4 + (x & 1) * 2);
    return ((entry + word(rom, set + 4)) & 0xffff) | word(rom, set + 6);
  }
}
