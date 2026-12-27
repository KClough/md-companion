// A stage as the game keeps it. When a stage begins its whole ground is unpacked into work RAM: 448 by 64 cells, each
// the very word the chip's plane A takes, and the game draws columns of the plane from there. What the player blows up
// is changed in both. Every place below is a pixel of that ground.
import { u16, u32 } from "../shared/bytes.ts";

export const COLUMNS = 448;
export const ROWS = 64;
export const WIDTH = COLUMNS * 8;
export const HEIGHT = ROWS * 8;
const GROUND = 0x1a88;

/** 0 to 5: the future, the streets twice, the club, the police station, the factory. */
const STAGE = 0xfe2c;
const CAMERA_X = 0x147e;
const CAMERA_Y = 0x1480;
/** Not 0 while the pause screen is up. The ground and the camera wait as they were. */
const PAUSED = 0xff2b;
/** The player: on the screen, counted as the chip counts sprites. */
const PLAYER_X = 0x184a;
const PLAYER_Y = 0x184c;
/** Everybody and everything else: 4 big things and 13 small ones, 32 bytes each. */
export const THINGS = 0x1868;
export const BIG = 4;
export const ALL = 17;
export const THING_SIZE = 32;
/** A small thing that gives energy. */
const ENERGY = 0x13;
/**
 * The first stage lays out its gun, once, and grenades, again and again, at places of its own when the player is near
 * ($FCC96): how many grenades the player has, whether there is a gun, and the difficulty, where 0 moves the gun.
 */
const GRENADES = 0xff20;
const MOST_GRENADES = 9;
const ARMED = 0xfe34;
const DIFFICULTY = 0x1490;
/** Not 0 once the generator in the first stage has blown up. */
const BLOWN = 0xff29;

/** Code this was read from, so that nothing is asked of another cartridge. */
const CODE: readonly (readonly [number, number])[] = [
  [0xf969a, 0x48e7f0e0],
  [0xf98fa, 0x41f900ff],
  [0xf9eec, 0x45f900ff],
  [0xfa0be, 0x23f84300],
  [0xfa186, 0x4a3900ff],
  [0xfa1aa, 0x41f900ff],
  [0xfa296, 0x38280006],
  [0xfc752, 0x303900ff],
  [0xff83e, 0x207900ff],
];
export const sameCode = (rom: Uint8Array): boolean => rom.length >= 0x100000 && CODE.every(([at, code]) => u32(rom, at) === code);

export const stageNumber = (ram: Uint8Array): number => (ram[STAGE] < 6 ? ram[STAGE] : -1);
export const cameraX = (ram: Uint8Array): number => u16(ram, CAMERA_X);
export const cameraY = (ram: Uint8Array): number => u16(ram, CAMERA_Y);
export const paused = (ram: Uint8Array): boolean => ram[PAUSED] !== 0;

/** The word of a cell, as plane A takes it. Empty past the ends. */
export function ground(ram: Uint8Array, x: number, y: number): number {
  return x < 0 || y < 0 || x >= COLUMNS || y >= ROWS ? 0 : u16(ram, GROUND + (y * COLUMNS + x) * 2);
}

/** Scraps of art that were left in the sky over the streets, by stage: first cell across and down, cells across and down. */
const SCRAPS: Readonly<Record<number, readonly (readonly [number, number, number, number])[]>> = {
  1: [
    [84, 1, 19, 13],
    [83, 18, 4, 2],
    [302, 5, 3, 3],
    [426, 2, 22, 10],
  ],
  2: [[426, 2, 22, 10]],
};

/** The ground without those scraps. */
export function scenery(ram: Uint8Array, x: number, y: number): number {
  const scraps = y < 20 ? SCRAPS[ram[STAGE]] : undefined;
  return scraps?.some(([left, top, across, down]) => x >= left && x < left + across && y >= top && y < top + down) ? 0 : ground(ram, x, y);
}

/** Columns up to the last one with anything in it: the club takes up less than half of the space. */
export function usedColumns(ram: Uint8Array): number {
  for (let x = COLUMNS - 1; x >= 0; x--) {
    const top = ground(ram, x, 0);
    for (let y = 1; y < ROWS; y++) if (ground(ram, x, y) !== top) return x + 1;
  }
  return 0;
}

export interface Spot {
  x: number;
  y: number;
  what: string;
}

export interface Place {
  stage: number;
  /** The middle of the player's body. */
  x: number;
  y: number;
  screenX: number;
  screenY: number;
  /** What the stage wants next, and what lies ready to be picked up. */
  goal: Spot;
  supplies: Spot[];
}

/** Where each stage lets the player go on, from the game's own test of the player's place. */
const EXITS: readonly Spot[] = [
  { x: 3470, y: 120, what: "Go to the lab" },
  { x: 3500, y: 440, what: "Go to the end of the street" },
  { x: 3540, y: 440, what: "Go to the end of the street" },
  { x: 1420, y: 440, what: "Get out of the club" },
  { x: 467, y: 190, what: "Find Sarah" },
  { x: 3438, y: 400, what: "Lure the Terminator under the press" },
];
const GENERATOR: Spot = { x: 3187, y: 430, what: "Blow up the generator" };

export function place(ram: Uint8Array): Place | null {
  const stage = stageNumber(ram);
  if (stage < 0) return null;
  const screenX = cameraX(ram);
  const screenY = cameraY(ram);
  const supplies: Spot[] = [];
  for (let i = BIG; i < ALL; i++) {
    const at = THINGS + i * THING_SIZE;
    if (ram[at] === ENERGY) supplies.push({ x: u16(ram, at + 2) - 128 + 12, y: u16(ram, at + 4) - 128 + 16, what: "Energy" });
  }
  if (stage === 0 && !ram[ARMED]) supplies.push(ram[DIFFICULTY] ? { x: 40, y: 464, what: "Gun" } : { x: 2486, y: 248, what: "Gun" });
  if (stage === 0 && ram[GRENADES] < MOST_GRENADES)
    supplies.push({ x: 254, y: 122, what: "Grenades" }, { x: 60, y: 248, what: "Grenades" });
  return {
    stage,
    x: screenX + u16(ram, PLAYER_X) - 128 + 24,
    y: screenY + u16(ram, PLAYER_Y) - 128 + 32,
    screenX,
    screenY,
    goal: stage === 0 && ram[BLOWN] === 0 ? GENERATOR : EXITS[stage],
    supplies,
  };
}
