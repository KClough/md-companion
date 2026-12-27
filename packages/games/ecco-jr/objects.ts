// Ecco Jr.'s objects: the fish, shells and other animals the game keeps in work RAM, read so that
// the wide view can draw the far ones in the margins. The reading itself is shared with the other
// two Ecco games (shared/eccoobjects.ts); this file holds this game's addresses. Pure.
//
// Read from the game's own routines and seen in its first level:
//   Records of $80 bytes in a linked list whose head is the long at $FFD8B0, laid out as in Ecco:
//   The Tides of Time: +0 the next record; +$C its routine; +$10 a word of flags (bit 14 it has a
//   picture; bit 4 of the low byte the loop found it off the picture); +$14 its kind; +$24 x and
//   +$28 y in the level, longs of 16.16 pixels; +$44 and +$48 half its width and height; +$68 a
//   pointer to its animation; +$6C a word, the frame.
//   The loop at ROM $91EA2 (it returns at $92086) walks the list. For each object with a picture it
//   steps the animation, then has x and y on the picture in d5 and d6 (ROM $91EFE: the record's
//   place less the camera words at $FFB5A6 and $FFB5A8) and marks the object off the picture when
//   its middle is more than half its size outside. The loop after it draws the ones not marked,
//   through the routine at ROM $2514 (the same routine as the sequel's, at another address).
//   Kinds $45 and $4F are drawn only on some frames, by a rule not read yet: they are left out of
//   the margins.
//   The main loop waits for the vertical blank at ROM $2962 (until the word at $FFA528 is 0).

import type { EccoObjectFacts } from "../shared/eccoobjects.ts";
import { ObjectWatch as SharedWatch } from "../shared/eccoobjects.ts";
import type { Watched } from "../shared/eccoobjects.ts";
import { s16 as signedWord, u16 as word } from "../shared/bytes.ts";

export type { Piece, Seen } from "../shared/eccoobjects.ts";
export { TILE_BANK, framePieces, placeSeen } from "../shared/eccoobjects.ts";

/** The list the loop walks. */
export const LIST = 0xd8b0;
/** Words: the level pixel at the console picture's top-left, as the object loop uses it. */
export const CAMERA_X = 0xb5a6;
export const CAMERA_Y = 0xb5a8;
/** Word: the flags the loop hands the draw routine with every object. */
export const DRAW_FLAGS = 0xa580;
/** The game's sprite list in work RAM (sent to the chip at the blank). */
export const SPRITE_LIST = 0xa200;
/** Long: the level's table of small pictures. */
export const SMALL_PICTURES = 0xa562;
export const RECORD_BYTES = 0x80;
export const RECORD_FLAGS = 0x10;
export const RECORD_KIND = 0x14;
export const RECORD_X = 0x24;
export const RECORD_Y = 0x28;

const SOMETIMES = new Set([0x45, 0x4f]);

export const FACTS: EccoObjectFacts = {
  loopStart: 0x91ea2,
  loopEnd: 0x92086,
  placed: [0x91efe],
  xRegister: 5,
  yRegister: 6,
  waitFrom: 0x2962,
  waitTo: 0x2970,
  expect: [
    [0x91ea2, 0x48e7],
    [0x92086, 0x4e75],
    [0x91efe, 0x3003],
    [0x2962, 0x4a78],
    [0x2514, 0x206f],
  ],
  kind: RECORD_KIND,
  animation: 0x68,
  frame: 0x6c,
  half: (ram, at) => [signedWord(ram, at + 0x44), signedWord(ram, at + 0x48)],
  hidden: (ram, at) => SOMETIMES.has(ram[at + RECORD_KIND]),
  noSprites: (ram) => word(ram, SPRITE_LIST) === 0,
  flags: (ram) => word(ram, DRAW_FLAGS),
  animationMask: 0xff,
  loaded: (sort) => sort !== 0,
  loadedCounted: true,
  smallPictures: SMALL_PICTURES,
};

export class ObjectWatch extends SharedWatch {
  constructor(machine: Watched) {
    super(machine, FACTS);
  }
}
