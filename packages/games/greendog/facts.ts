// Places in work RAM and in the cartridge, all read from the cartridge's own code. Work RAM as its low 16 bits.

/** The scene being shown ($69EE sets it while the screen is black). */
export const SCENE = 0x0014;
/** Counts the pictures; things that come by the clock look at its low bits. */
export const CLOCK = 0x000a;
/** The regions of the scene, 64 bytes each. */
export const REGION_COUNT = 0x0040;
export const REGIONS = 0x0042;
/** By map number: the map's header, and the record of its tiles in video memory. */
export const MAPS = 0x0ca4;
/** How far the camera may go: left and right. */
export const LIMIT_LEFT = 0x08ac;
export const LIMIT_RIGHT = 0x08b0;
/** Turned over in every sprite's attributes. */
export const TURNED = 0x1816;
/** 32 things of 154 bytes; the head of their two lists: by turn (+$72), and by which stands in front (+$10). */
export const THINGS = 0x2190;
export const THING = 154;
export const HEAD = 0x3550;
/** Set while a stage is first filled: the list of things is then asked for the whole picture. */
export const FILLING = 0x2086;
/** The low word of the pointer to the region the list's places are in. */
export const LIST_REGION = 0x0884;

/** The routines: things come in from the stage's list, every thing takes its turn, the sprites are listed. */
export const COME_IN = 0x5b28;
export const TAKE_TURNS = 0xa77a;
export const LIST_SPRITES = 0x9890;

export const word = (bytes: Uint8Array, at: number): number => (bytes[at & 0xffff] << 8) | bytes[(at + 1) & 0xffff];
export const s16 = (v: number): number => (v << 16) >> 16;
