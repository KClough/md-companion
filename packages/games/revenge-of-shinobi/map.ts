// A stage's two layers as the game keeps them in work RAM: a plan of 16 x 16 pixel blocks for each plane, and one
// dictionary of blocks, four of the chip's entries each. The routine that draws ahead of the camera ($C73E in the
// checked cartridge) reads the same words, so what comes next into the picture is known before it does.
const LAYERS = [0xe080, 0xe0c0];
const BLOCKS = 0xd800;

export function word(bytes: Uint8Array, at: number): number {
  return (bytes[at & 0xffff] << 8) | bytes[(at + 1) & 0xffff];
}
export const s16 = (v: number): number => (v << 16) >> 16;

export class Layer {
  /** The plan's size in cells of 8 pixels; 0 while there is none. */
  width = 0;
  height = 0;
  /** The camera's place in this layer. */
  cameraX = 0;
  cameraY = 0;
  private plan = 0;
  private readonly ram: Uint8Array;
  private readonly at: number;

  constructor(ram: Uint8Array, plane: number) {
    this.ram = ram;
    this.at = LAYERS[plane];
  }

  read(): void {
    const { ram, at } = this;
    this.plan = word(ram, at + 2);
    this.width = word(ram, at + 4) * 2;
    this.height = word(ram, at + 0x24) * 2;
    this.cameraX = s16(word(ram, at + 0x10));
    this.cameraY = s16(word(ram, at + 0x30));
    if (word(ram, at) !== 0x00ff || this.width > 1024 || this.height > 512) this.width = this.height = 0;
  }

  /** The number of the block that holds a cell. The plan goes round at its ends, as the game's own reader does. */
  block(x: number, y: number): number {
    const { width, height } = this;
    x = ((x % width) + width) % width;
    y = ((y % height) + height) % height;
    return word(this.ram, this.plan + (y >> 1) * width + (x >> 1) * 2);
  }

  /** The chip's entry for a cell. */
  entry(x: number, y: number): number {
    return word(this.ram, BLOCKS + this.block(x, y) * 8 + (y & 1) * 4 + (x & 1) * 2);
  }
}
