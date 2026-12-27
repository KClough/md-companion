// The stage's two layers as the game keeps them in work RAM. A record each: the plan of 256-pixel chunks (64 to a row,
// 0 = empty), the 16-pixel blocks of every chunk and the four tile entries of every block. The streamer ($7148) reads
// the same records, so what it will draw next is known before it does.
export const FRONT = 0xf000;
export const BACK = 0xf080;
const CHUNKS_WIDE = 64;
/** Bits the game adds to every block while it draws ($FFE72A). */
const ADDED = 0xe72a;

export function word(bytes: Uint8Array, at: number): number {
  return (bytes[at & 0xffff] << 8) | bytes[(at + 1) & 0xffff];
}

/** The chip's entry for an 8-pixel cell of a layer; 0 past the plan's left edge. */
export function mapEntry(ram: Uint8Array, layer: number, x: number, y: number): number {
  if (x < 0 || x >= CHUNKS_WIDE * 32) return 0;
  const chunk = y < 0 ? 0 : ram[(word(ram, layer + 0x12) + (y >> 5) * CHUNKS_WIDE + (x >> 5)) & 0xffff];
  // An empty chunk is drawn as block 0.
  const at = word(ram, layer + 0x16) + (chunk - 1) * 512 + ((y >> 1) & 15) * 32 + ((x >> 1) & 15) * 2;
  const block = (chunk ? word(ram, at) : 0) | word(ram, ADDED);
  const flipX = (block >> 10) & 1;
  const flipY = (block >> 11) & 1;
  const cell = word(ram, word(ram, layer + 0x1a) + (block & 0x1ff) * 8 + (((y & 1) ^ flipY) << 2) + (((x & 1) ^ flipX) << 1));
  return cell ^ (block & 0x8000) ^ (flipX << 11) ^ (flipY << 12);
}

/** The height of a layer in cells: down to the last row of its plan whose first chunks hold anything. */
export function rowsOf(ram: Uint8Array, layer: number): number {
  const plan = word(ram, layer + 0x12);
  let rows = 1;
  for (let y = 1; y < 8; y++) if (word(ram, plan + y * CHUNKS_WIDE) !== 0) rows = y + 1;
  return rows * 32;
}
