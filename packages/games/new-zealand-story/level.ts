// One round, as the game holds it in work RAM: the whole maze unpacked, a list of things that is made when the round begins,
// and the clock. All of it is read, nothing is written.
import type { Genesis } from "../../machine/src/genesis.ts";
import { s16, u16, u32 } from "../shared/bytes.ts";

/** The maze: 64 x 64 blocks of 16 pixels, one byte each ($6DCC reads a row of it); a block's four entries, ready for the chip. */
const BLOCKS = 0x0000;
const ENTRIES = 0x82b0;
/** Where the maze was unpacked, a long word; 0 until the first round. */
const UNPACKED = 0x809e;
/** The round whose maze that is, times four ($6B36). */
const LOADED = 0x809c;
/** How far the picture can go down and to the right ($6C26): the maze's size less the console's picture. */
const LAST_Y = 0x80a6;
const LAST_X = 0x80a8;
/** The camera for the next picture. */
export const CAMERA_Y = 0xf81e;
export const CAMERA_X = 0xf822;
/** Not 0 while a finished picture waits for the vertical interrupt ($2E8). */
export const WAITING = 0xf82a;

/** The game's own names of its rounds ($9E24, shown as "READY ROUND 1-1"). */
export const ROUNDS = ["1-1", "1-2", "1-3", "1-4", "2-1", "2-2", "2-3", "2-4", "3-1", "3-2", "3-3", "3-4", "4-1", "Final"] as const;

/** Things: 145 places of 44 bytes. The first is the player's; the pointers name the player and the kiwi in its cage. */
export const THINGS = 0x9454;
export const THING = 0x2c;
export const COUNT = 0x91;
const PLAYER = 0x93b4;
const KIWI = 0x93ba;
/** In a thing's place: flags and kind, its routine, its place in the maze in pixels. */
const ROUTINE = 0x02;
export const DOWN = 0x12;
export const ACROSS = 0x14;

/** The six letters are things of these kinds, from E to D ($A5CC); the ones the player has, a byte each. All six give a life ($A776). */
const LETTER = 0x44;
export const LETTERS = "EXTEND";
const LETTERS_HELD = 0x9402;
const LYING = 0xa6f0;
/** A way to another place: hidden until it has been shot ($50, eight times) or open from the start ($51); where it leads ($ABAA). */
const WARP = 0x50;
const WARP_OPEN = 0x51;
/** Shots a thing still takes. */
const SHOTS = 0x19;
const LEADS_ROUND = 0x943d;
const LEADS_Y = 0x9442;
const LEADS_X = 0x9444;

/** Frames until the chaser comes ($5568); 0 once it has. */
const CLOCK = 0x8006;
const LIVES = 0x8003;
/** The air used up, 256 a step and full at 38 steps; 10 go a frame under water ($A9E4), 15 come back a frame above it. */
const AIR = 0x9438;
export const AIR_FULL = 0x2600;
const AIR_USED = 10;
export const SECOND = 60;

/** The cartridge reads its mazes and lists as this file expects. */
export function knownCartridge(rom: Uint8Array): boolean {
  return (
    rom.length >= 0x80000 &&
    u32(rom, 0x6dd4) === 0x2278809e &&
    u32(rom, 0x5568) === 0x4a788006 &&
    u32(rom, 0xa9e4) === 0x0478000a &&
    u32(rom, 0xb9ec) === 0x4a28001e
  );
}

/** The round whose maze is in work RAM, 0 to 13; -1 for none. */
export function loadedRound(ram: Uint8Array): number {
  if (u32(ram, UNPACKED) !== 0xff0000) return -1;
  const round = u16(ram, LOADED) >> 2;
  return round < ROUNDS.length ? round : -1;
}

export const mazeWidth = (ram: Uint8Array): number => Math.min(1024, u16(ram, LAST_X) + 256);
export const mazeHeight = (ram: Uint8Array): number => Math.min(1024, u16(ram, LAST_Y) + 224);

/** The chip's entry for the 8-pixel cell of the maze. */
export function mazeEntry(ram: Uint8Array, x: number, y: number): number {
  if (x < 0 || y < 0 || x >= 128 || y >= 128) return 0;
  return u16(ram, ENTRIES + ram[BLOCKS + (y >> 1) * 64 + (x >> 1)] * 8 + (y & 1) * 4 + (x & 1) * 2);
}

/** The maze's plane, 128 x 32 cells, and its sideways scroll in video memory. */
const PLANE = 0xe000;
const SCROLL = 0xb802;
/** Cells of the console's picture that may differ from the maze. */
const ODD = 24;

/** The place in the maze the chip shows. Its scroll counts to 1024, the size of the largest maze, and so tells it whole. */
export const shownAt = ({ vdp }: Genesis): Place => ({ x: -u16(vdp.vram, SCROLL) & 1023, y: vdp.vsram[1] & 1023 });
/** The place the next picture is made for. */
export const cameraAt = (ram: Uint8Array): Place => ({ x: u16(ram, CAMERA_X) & 1023, y: u16(ram, CAMERA_Y) & 1023 });

/** The plane holds the maze round a picture at this place, and not a title or the board between two rounds. */
export function holdsMaze({ ram, vdp }: Genesis, { x, y }: Place): boolean {
  const { reg, vram } = vdp;
  if (
    (reg[12] & 0x81) !== 0 ||
    reg[2] !== 0x30 ||
    reg[4] !== 7 ||
    reg[11] !== 0 ||
    reg[13] !== 0x2e ||
    reg[16] !== 3 ||
    loadedRound(ram) < 0
  )
    return false;
  let odd = 0;
  for (let cy = (y + 7) >> 3; cy < (y + 224) >> 3; cy++)
    for (let cx = (x + 7) >> 3; cx < (x + 256) >> 3; cx++)
      if (u16(vram, PLANE + ((cy & 31) * 128 + (cx & 127)) * 2) !== mazeEntry(ram, cx, cy) && ++odd > ODD) return false;
  return true;
}

export interface Place {
  x: number;
  y: number;
}
export interface Status {
  /** 0 to 13. */
  round: number;
  lives: number;
  /** Seconds until the chaser comes, 0 once it is there. */
  seconds: number;
  /** Seconds of air left while any has been used; null with full lungs. */
  air: number | null;
  you: Place;
  /** The kiwi in its cage; round 4-1 has none, there the way out is a door ($51). */
  kiwi: Place | null;
  /** The hidden way, where there is one: shots until it opens, the round it leads to and where it comes out. */
  warp: (Place & { shots: number; to: number; out: Place }) | null;
  /** Letters that still lie in the maze. */
  letters: (Place & { letter: string })[];
  /** Which of the six the player has. */
  held: boolean[];
}

/** The middle of a thing 16 pixels wide and high. */
const middle = (ram: Uint8Array, at: number): Place => ({ x: s16(ram, at + ACROSS) + 8, y: s16(ram, at + DOWN) + 8 });

export function status(ram: Uint8Array): Status | null {
  const round = loadedRound(ram);
  const you = u16(ram, PLAYER);
  const kiwi = u16(ram, KIWI);
  if (round < 0 || you < THINGS || kiwi < THINGS || u16(ram, you) === 0 || u16(ram, kiwi) === 0) return null;
  const letters: Status["letters"] = [];
  let warp: Status["warp"] = null;
  for (let i = 0, at = THINGS; i < COUNT; i++, at += THING) {
    const kind = ram[at + 1];
    if (u32(ram, at + ROUTINE) === LYING && kind >= LETTER && kind < LETTER + 6)
      letters.push({ ...middle(ram, at), letter: LETTERS[kind - LETTER] });
    // A cage of 32 x 32; bit 6 marks a thing that can be shot ($AB70).
    if (ram[at] & 0x40 && (kind === WARP || kind === WARP_OPEN) && ram[LEADS_ROUND] < ROUNDS.length) {
      const place = middle(ram, at);
      warp = {
        x: place.x + 8,
        y: place.y + 8,
        shots: kind === WARP ? ram[at + SHOTS] : 0,
        to: ram[LEADS_ROUND],
        out: { x: (u16(ram, LEADS_X) >> 5) + 8, y: (u16(ram, LEADS_Y) >> 5) + 8 },
      };
    }
  }
  const used = AIR_FULL - s16(ram, AIR);
  return {
    round,
    lives: ram[LIVES],
    seconds: Math.ceil(u16(ram, CLOCK) / SECOND),
    air: used >= 0x100 ? Math.max(0, Math.ceil(s16(ram, AIR) / AIR_USED / SECOND)) : null,
    you: middle(ram, you),
    kiwi: s16(ram, kiwi + ACROSS) < 0 ? null : middle(ram, kiwi),
    warp,
    letters,
    held: [...LETTERS].map((_, i) => ram[LETTERS_HELD + i] !== 0),
  };
}
