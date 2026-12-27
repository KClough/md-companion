// Where Ranger X (Ex-Ranza) keeps what this project reads. Work RAM offsets, the same in the American, European and
// Japanese cartridges; their code lies at different addresses and is found by its own words. Pure.
import { u16 as word } from "../shared/bytes.ts";

/** What the main program runs: $18 while a stage is played. */
export const SCENE = 0xbe04;
export const STAGE_PLAY = 0x18;
/** The stage record in use, counted over all the difficulty settings. */
export const STAGE = 0xcc76;
/** Not zero while the player's machine is lost. */
export const LOST = 0xd728;
/**
 * The pad after the game's own control types. High byte: 6 fire left, 5 fire right, 4 special weapon, 3 to 0 right,
 * left, down, up. Low byte: 2 bike left, 1 special weapon, 0 bike right. In the types from 3 on 4 and 1 change
 * places for the choice of weapon.
 */
export const PAD = 0xd72a;
/** The control type in force (the options screen's, less three with a three-button pad). The Japanese copy has only the second. */
export const TYPE = 0xf09c;
export const TYPE_CHOSEN = 0xfe06;

/** The player's machine: place, facing (0 left, 1 right), health of 62, power of $F80, heat left of 192. */
export const PLAYER_X = 0xc128;
export const PLAYER_Y = 0xc12c;
export const FACING = 0xd4b8;
export const HEALTH = 0xd722;
export const FULL_HEALTH = 0x3e;
export const POWER = 0xd6fc;
export const FULL_POWER = 0xf80;
export const COOL = 0xcc8c;
export const ALL_COOL = 0xc0;

/** The bike: comes along (1), its place, its health, and how the two stand: 0 apart, 1 standing on it, 2 going in, 3 joined, 4 coming out. */
export const HAS_BIKE = 0xd6c6;
export const BIKE_X = 0xd6ca;
export const BIKE_Y = 0xd6ce;
export const BIKE_HEALTH = 0xf016;
export const BIKE_STATE = 0xd6c8;
/** The dock that stands in for the bike in some stages. */
export const HAS_DOCK = 0xe318;
export const DOCK_X = 0xe31a;
/** 1 while joined to the bike or the dock: the only time the game changes weapons. */
export const JOINED = 0xe530;

/** Eight bytes: 1 for each weapon found. Then the chosen one, and not zero while the next one slides in. */
export const WEAPONS = 0xdafa;
export const WEAPON = 0xd6fa;
export const CHANGING = 0xdaf8;
/** Not zero while a weapon goes on by itself (the shield, the falcon); the great beam counts here until it is over. */
export const USING = 0xe534;
export const BEAM = 5;

/** The things of a stage: 256 records of 64 bytes; kind, place across and down, which weapon. */
export const THINGS = 0x7e04;
export const THING_SIZE = 64;
export const THING_COUNT = 256;
/** A repair dock (as often as wanted), a repair of one use, a weapon to pick up. */
export const DOCK = 43;
export const REPAIR = 200;
export const FIND = 163;

/** The camera in the stage's own pixels. */
export const CAMERA_X = 0xc094;
export const CAMERA_Y = 0xc090;

export function findWords(rom: Uint8Array, code: readonly number[], from: number, to: number): number {
  for (let at = from; at < to; at += 2) if (code.every((w, i) => word(rom, at + i * 2) === w)) return at;
  return -1;
}
