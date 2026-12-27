// Where Alien Soldier keeps what this project reads. Work RAM offsets, the same in the European and
// the Japanese cartridge (their code sits at different addresses). Pure.

import { u16 as word } from "../shared/bytes.ts";

/** The game's own copy of the pad after its last read: bits as the pad has them, buttons as the options screen gives them out. */
export const PAD_HELD = 0xf706;
/** Bit 6: a fight is on and may be paused. Bit 7: paused. */
export const CONTROL = 0xf705;
/** Which of the pad's bits the options screen gives to weapon select, shot and jump (6, 4 and 5 at first). */
export const SELECT_SOURCE = 0xff20;
export const SHOT_SOURCE = 0xff22;
export const JUMP_SOURCE = 0xff24;
/** Frames the game stands still after a hard hit; negative while it runs. */
export const FREEZE = 0x813c;
/** Not zero while the hero falls in defeat. */
export const DEFEAT = 0x80e6;
/** Not zero while the game itself moves the hero. */
export const SCRIPTED = 0xa02a;
export const HEALTH = 0xa216;
export const FULL_HEALTH = 0xa218;
/** The weapon in use; $12 and up while weapons are being chosen. */
export const WEAPON_STATE = 0xa21c;
export const CHOOSING = 0x12;
/** 0: he shoots while moving. 2: he stands still to shoot. */
export const SHOT_MODE = 0xa22a;
/** The chosen slot, times two. */
export const SLOT = 0xa24e;
/** Four words: the weapon in each slot, times two. */
export const WEAPONS = 0xa250;
/** Four words each: ammunition now, and at most. */
export const AMMO = 0xa260;
export const FULL_AMMO = 0xa268;
/** Seconds left, as minutes and seconds in decimal digits ($0158 is 1:58). */
export const TIME = 0xa270;
export const BOSS_HEALTH = 0x8200;
export const FULL_BOSS_HEALTH = 0x8202;
/** The hero's record: its kind (8) and its attribute word, bit 11 facing right, bit 12 head down. */
export const HERO = 0xa400;
export const HERO_LOOK = 0xa40e;

/** `subq.w #1,(counter's timer)`, `bmi`, `btst #4,(pressed)`: the routine that waits for the second press of shot. */
const COUNTER_ROUTINE = [0x5378, 0x826a, 0x6b10, 0x082d, 0x0004, 0x006a];
const known = new WeakMap<Uint8Array, boolean>();
/** True for a copy whose code reads the pad and the hero where the two checked cartridges have them. */
export function knownCode(rom: Uint8Array): boolean {
  let found = known.get(rom);
  if (found === undefined) {
    found = false;
    for (let at = 0x16000; at < 0x18000 && !found; at += 2) found = COUNTER_ROUTINE.every((w, i) => word(rom, at + i * 2) === w);
    known.set(rom, found);
  }
  return found;
}

/** The player has the hero in hand: a fight is on, not paused, and nothing else moves him. */
export function inHand(ram: Uint8Array): boolean {
  return (ram[CONTROL] & 0xc0) === 0x40 && word(ram, HERO) === 8 && word(ram, SCRIPTED) === 0 && word(ram, DEFEAT) === 0;
}

/** What the main loop runs: $10 while a stage is played. */
export const SCENE = 0xa284;
export const STAGE_PLAY = 0x10;
/** The stage, counted from 0, times two. */
export const STAGE = 0xa204;
/** The camera in the stage's own pixels. */
export const CAMERA_X = 0xa900;
export const CAMERA_Y = 0xa904;
/**
 * The stage as the game unpacks it for its column drawing: a layout of 32 by 32 chunk numbers, chunks of
 * 8 by 8 block numbers, blocks of 4 by 4 entries in the chip's own form.
 */
export const LAYOUT = 0x7000;
export const CHUNKS = 0x6000;
export const BLOCKS = 0x4000;
