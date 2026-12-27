// The sign the game's own mixing screen shows for each mix, the only thing it ever says about it. Read from the player's
// cartridge when the pages open ($1280E: twelve pictures of one plain sprite each); none is kept in this project.
import { u16 } from "../shared/bytes.ts";

export interface Sign {
  width: number;
  height: number;
  /** One letter a pixel: "." nothing, "-" the edge, "o" the sign. */
  pixels: string;
}

const ART = 0x1280e;

export function symbols(rom: Uint8Array | null): Sign[] | null {
  if (!rom || rom.length < ART + 0x1000 || rom[ART] !== 0x14 || rom[ART + 1] !== 12) return null;
  const list: Sign[] = [];
  for (let i = 0; i < 12; i++) {
    const head = ART + 36 + i * 20;
    const piece = ART + u16(rom, ART + u16(rom, head + 18) + 2);
    const size = u16(rom, piece);
    if (rom[head + 16] !== 1 || size > 15) return null;
    const across = (size >> 2) + 1;
    const down = (size & 3) + 1;
    let pixels = "";
    for (let y = 0; y < down * 8; y++) {
      for (let x = 0; x < across * 8; x++) {
        const byte = rom[piece + 2 + ((x >> 3) * down * 8 + y) * 4 + ((x & 7) >> 1)];
        const colour = x & 1 ? byte & 15 : byte >> 4;
        pixels += colour === 0 ? "." : colour < 9 ? "-" : "o";
      }
    }
    list.push({ width: across * 8, height: down * 8, pixels });
  }
  return list;
}
