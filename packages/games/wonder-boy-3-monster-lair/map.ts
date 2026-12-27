// The ground and the far view of a round, from the lists in the cartridge that the game draws its columns from.
// A round has two parts: the run through the land, then the flight to the guardian. Each part has a list of blocks for
// either layer; a block is 8 columns of 32 cells, packed. A list ends, or goes back to one of its own blocks for ever.

export const word = (m: Uint8Array, at: number): number => (m[at] << 8) | m[at + 1];
export const long = (m: Uint8Array, at: number): number => ((word(m, at) << 16) | word(m, at + 2)) >>> 0;
export const s16 = (v: number): number => (v << 16) >> 16;

/** The part being played in its low 7 bits, the round, and the word that is negative in a flight. */
export const PART = 0x92a2;
export const ROUND = 0x9090;
export const FLIGHT = 0x92b8;
/** Per layer: the camera's place across and down. */
export const CAMERA_X = [0x85f6, 0x85fa];
export const CAMERA_Y = [0x85ee, 0x85f2];

const ROWS = 32;
/** Two pointers to the lists of all parts, one a layer. */
const LISTS = 0x2e000;
/** Where the ground steps up or down in a run: a list a round of column and rows to add, counted from the first column drawn after the start. */
const STEPS = 0x12e8c;
const FIRST = 56;
const END = 0xffffffff;
/** What stands here in a list is the end of the run: the way into the lair, two blocks before it, is drawn over the ground when the player gets there. */
const LAIR = 0xffff;
const LAIR_ROWS = 12;
/** The game's calls for the way in, a round: how far down it stands. */
const LAIR_CODE = 0x12d12;

/** Goes along a table of distances, as the game does everywhere. */
export const hop = (rom: Uint8Array, at: number, n: number): number => at + s16(word(rom, at + 2 * n));

interface Layer {
  readonly blocks: readonly number[];
  /** The block a list goes back to, or -1 where it ends. */
  readonly again: number;
  /** Columns up to the end of the run; 0 for a list that goes round. */
  readonly length: number;
}

export class Round {
  /** Columns of the run; 0 in a flight, which goes round. */
  width = 0;
  private readonly rom: Uint8Array;
  private readonly ram: Uint8Array;
  private key = -1;
  private layers: Layer[] = [];
  private readonly columns = new Map<number, Uint16Array>();
  /** The row each column of the ground begins on. */
  private rows = new Int8Array(0);
  private lair: { readonly from: number; readonly down: number; readonly blocks: readonly number[] } | null = null;

  constructor(ram: Uint8Array, rom: Uint8Array) {
    this.ram = ram;
    this.rom = rom;
  }

  get flight(): boolean {
    return (this.ram[FLIGHT] & 0x80) !== 0;
  }

  /** Reads the lists of the part being played. False where there is none. `showing`: the round is on the screen. */
  read(showing = false): boolean {
    const { ram } = this;
    const part = word(ram, PART) & 0x7f;
    const round = word(ram, ROUND);
    // While words like "continue" are loaded the round's number is 0 for a few pictures of a round.
    if (round === 0 && showing && this.layers.length && part === ((this.key >> 1) & 0x7f)) return true;
    const key = (round << 8) | (part << 1) | (this.flight ? 1 : 0);
    if (key === this.key) return this.layers.length > 0;
    this.key = key;
    this.layers = [];
    this.columns.clear();
    this.width = 0;
    this.lair = null;
    this.rows = new Int8Array(0);
    // A run has an odd number, the flight after it the next.
    if (round < 1 || round > 9 || part !== round * 2 - (this.flight ? 0 : 1)) return false;
    const layers = [this.list(0, part), this.list(1, part)];
    if (this.flight !== (layers[0].length === 0)) return false;
    this.layers = layers;
    this.width = layers[0].length;
    if (this.width) this.readRun(round);
    return true;
  }

  private list(layer: number, part: number): Layer {
    const { rom } = this;
    const at = long(rom, long(rom, LISTS + layer * 4) + part * 4);
    const blocks: number[] = [];
    for (let n = 0; n < 128; n++) {
      const block = long(rom, at + n * 4);
      if (block === END || block === LAIR) return { blocks, again: -1, length: n * 8 };
      if (block === 0) return { blocks, again: word(rom, at + n * 4 + 4) >> 3, length: 0 };
      blocks.push(block);
    }
    return { blocks, again: -1, length: blocks.length * 8 };
  }

  private readRun(round: number): void {
    const { rom } = this;
    this.rows = new Int8Array(this.width);
    let at = hop(rom, STEPS, round - 1) + 4;
    let row = 0;
    for (let c = FIRST; c < this.width; c++) {
      if (word(rom, at) === ((c - FIRST - 1) & 0xffff)) {
        row += s16(word(rom, at + 2));
        at += 4;
      }
      this.rows[c] = row & (ROWS - 1);
    }
    const code = hop(rom, LAIR_CODE, round - 1);
    const across = word(rom, code + 6);
    const picture = long(rom, LISTS + word(rom, code + 18));
    this.lair = {
      from: this.width - 16,
      down: (word(rom, code + 2) + (across >> 6)) & (ROWS - 1),
      blocks: [long(rom, picture), long(rom, picture + 4)],
    };
  }

  /** The 32 cells of a column of a block. */
  private column(block: number, n: number): Uint16Array {
    const at = block + n * 2;
    let cells = this.columns.get(at);
    if (cells) return cells;
    cells = new Uint16Array(ROWS);
    const { rom } = this;
    let from = at + word(rom, at);
    for (let y = 0; y < ROWS && from + 1 < rom.length; ) {
      const v = word(rom, from);
      from += 2;
      if (v >> 8 !== 0xff) {
        cells[y++] = v;
        continue;
      }
      const same = word(rom, from);
      from += 2;
      for (let n = (v & 0xff) + 1; n > 0 && y < ROWS; n--) cells[y++] = same;
    }
    this.columns.set(at, cells);
    return cells;
  }

  /** What a layer's plane holds in column `x` of the part, row `y` of the plane. */
  entry(layer: number, x: number, y: number): number {
    const list = this.layers[layer];
    if (!list) return 0;
    const { blocks, again } = list;
    const whole = blocks.length * 8;
    if (layer === 0 && this.width) {
      if (x < 0 || x >= this.width) return 0;
      const { lair } = this;
      const down = lair ? (y - lair.down) & (ROWS - 1) : 0;
      if (lair && x >= lair.from && down < LAIR_ROWS) return this.column(lair.blocks[(x - lair.from) >> 3], x & 7)[down];
      return this.column(blocks[x >> 3], x & 7)[(y - this.rows[x]) & (ROWS - 1)];
    }
    let c = x;
    if (c >= whole && again >= 0) {
      const on = (c - whole) % (whole - again * 8);
      // The first column after the way back is always the list's own first.
      c = on === 0 ? 0 : again * 8 + on;
    } else if (c < 0) c = ((c % whole) + whole) % whole;
    return this.column(blocks[Math.min(c >> 3, blocks.length - 1)], c & 7)[y & (ROWS - 1)];
  }
}
