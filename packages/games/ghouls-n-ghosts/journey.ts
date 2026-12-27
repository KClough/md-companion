// The journey map the game pans over before a stage and after a life is lost ($6654), read from the cartridge: its
// tiles (packed at $4C786), the four rectangles of them laid on a plane ($4C1BA), its line of colours, and the place
// of the marker for each stage and half ($4B30, read by $4AB2).
import { u16 } from "../shared/bytes.ts";
import { bytesToBase64 } from "../shared/artmap.ts";
import { unpackNemesis } from "../shared/nemesis.ts";
import type { Code } from "./code.ts";

const ART_AT = 0x4c786;
const ART_TILES = 173;
/** The rectangles: each one's columns, rows and place on the plane, as the chip addresses it from $2000. */
const TABLE_AT = 0x4c1ba;
export const RECTANGLES: readonly (readonly [across: number, down: number, at: number])[] = [
  [16, 3, 0x0f04],
  [15, 3, 0x0e24],
  [14, 7, 0x0a42],
  [29, 19, 0x045e],
];
const CELLS = RECTANGLES.reduce((sum, [across, down]) => sum + across * down, 0);
const STAGES = 6;

export interface JourneyData {
  /** The tiles and the rectangles' entries, as the cartridge has them. */
  art: string;
  table: string;
  /** 32 colours: the status display's line (the marker's), then the map's. */
  colours: string[];
  /** The marker's top left corner on the picture, for stage * 2 + half; null where the table has none. */
  marks: ([number, number] | null)[];
}

const css = (w: number) => "#" + [(w >> 1) & 7, (w >> 5) & 7, (w >> 9) & 7].map((c) => (c * 36).toString(16).padStart(2, "0")).join("");

export function readJourney(rom: Uint8Array, code: Code): JourneyData | null {
  const art = unpackNemesis(rom, ART_AT, ART_TILES);
  if (!art || art.length !== ART_TILES * 32) return null;
  const table = rom.subarray(TABLE_AT, TABLE_AT + CELLS * 2);
  // Every entry is in the map's line of colours and one of the map's tiles.
  for (let i = 0; i < CELLS; i++) {
    const entry = u16(table, i * 2);
    if (entry >> 13 !== 3 || (entry & 0x7ff) >= ART_TILES) return null;
  }
  const colours: string[] = [];
  for (const line of [code.hudColours, code.mapColours])
    for (let i = 0; i < 16; i++) colours.push(i ? css(u16(rom, line + (i - 1) * 2)) : "#000000");
  const marks: JourneyData["marks"] = [];
  for (let n = 0; n < STAGES * 2; n++) {
    const x = u16(rom, code.marks + n * 4);
    // The table counts 16 to the right of the picture's place and 40 above it.
    marks.push(x ? [x - 16, u16(rom, code.marks + n * 4 + 2) + 40] : null);
  }
  return { art: bytesToBase64(art), table: bytesToBase64(table), colours, marks };
}
