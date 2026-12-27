import { u32 } from "../shared/bytes.ts";

/** The two checked cartridges: the second revision, whose addresses are used here, and the first, where most of the code lies $1A further on. */
const REVISIONS: readonly Code[] = [
  {
    moved: 0,
    sent: [0x48a, 0x4b0],
    trees: 0x2eae,
    leaning: 0x3e12,
    root: 0x2ea6,
    floor: 0x31fa,
    hudColours: 0x1812,
    mapColours: 0x17f4,
    marks: 0x4b30,
  },
  {
    moved: 0x1a,
    sent: [0x484, 0x4aa],
    trees: 0x2e9c,
    leaning: 0x3e32,
    root: 0x2e94,
    floor: 0x31e8,
    hudColours: 0x1800,
    mapColours: 0x17e2,
    marks: 0x4b50,
  },
];

/** What this module was read from: four bytes at places in the code (second revision). */
const CODE: readonly (readonly [number, number])[] = [
  [0xe196, 0x70001340],
  [0xe30e, 0x70001340],
  [0x104fa, 0x41f8f800],
  [0x10b0c, 0x36290000],
  // The chest, its two tables, the drops, the counters of the pots.
  [0x195a6, 0x246d32ce],
  [0x195ca, 0x004a0010],
  [0x1962c, 0x00040804],
  [0x1ab04, 0x54290042],
  [0x1a676, 0x532e0010],
  // Each weapon's limit of shots, and what a shot counts for.
  [0xe482, 0x0c2d0002],
  [0xe6f4, 0x0c2d0003],
  [0xeb56, 0x0c2d0002],
  [0xf1ea, 0x0c2d0001],
  [0xf290, 0x117c0002],
  [0xf524, 0x0c2d0002],
  [0xf7bc, 0x0c2d0002],
  [0xfc40, 0x0c2d0002],
  [0xfca2, 0x117c0003],
];

export interface Code {
  /** What to add to an address of the second revision. */
  moved: number;
  /** The sprite list at $F800, and the one at $C100, goes to the chip. */
  sent: readonly [number, number];
  /** Where the trees that lean in the wind stand, how they look when they lean, the foot of one, and the third stage's rising floor. */
  trees: number;
  leaning: number;
  root: number;
  floor: number;
  /** The 15 colours, from colour 1, of the status display's line and of the journey map's line. */
  hudColours: number;
  mapColours: number;
  /** Where the journey map's marker stands, a place across and down for each stage and half. */
  marks: number;
}

/** The first cells of the leaning trees and of the rising floor. */
const TREES = 0x0b800b91;
const FLOOR = 0xe7d0e7d1;

/** Where the code lies in this cartridge, or null for one we do not know. */
export function codeOf(rom: Uint8Array): Code | null {
  if (rom.length < 0xa0000) return null;
  const known = ({ moved, trees, floor }: Code): boolean =>
    u32(rom, trees) === TREES && u32(rom, floor) === FLOOR && CODE.every(([at, code]) => u32(rom, at + moved) === code);
  return REVISIONS.find(known) ?? null;
}
