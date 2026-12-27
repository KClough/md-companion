// Ecco Jr.'s tasks: what a level asks the player to find, which of them are done, and where the
// wanted things are while the game has them in memory. Pure reads.
//
// Read from the game's routines and seen in its first level:
//   - The byte at $FFD8EC has a bit for each task of the level and the byte at $FFD8ED a bit for
//     each task done. The game compares the two (ROM $97116, $99FCC) to know the level is finished.
//   - Each picture in the two boxes at the top left of the screen is an object of kind $F0 in the
//     object list (objects.ts). Its word at +$12 is its task's bit number, its word at +$6C the
//     picture's number in the set at ROM $FB0B8, and its byte at +$7C is not 0 once its task is done.
//   - A box whose routine is the one at ROM $9A222 asks for one thing: the object whose kind is the
//     box's byte at +$70 and whose words at +$18 and +$1A equal the box's words at +$64 and +$66
//     (the search at ROM $99D52). When the dolphin is near enough to it the routine sets the task's
//     bit (ROM $9A2CA). Boxes with another routine have other rules, not read: their wanted thing
//     is not looked for here.

import { RECORD_FLAGS, RECORD_KIND, RECORD_X, RECORD_Y, LIST } from "./objects.ts";
import { u16 as word, u32 as long } from "../shared/bytes.ts";

export const WANTED = 0xd8ec;
export const DONE = 0xd8ed;
/** The kind of a task's box. */
export const BOX_KIND = 0xf0;
/** The routine of a box that asks for one thing by kind and place number. */
export const FIND_ROUTINE = 0x9a222;
/** The sprite set the boxes' pictures come from. */
export const ICON_SET = 0xfb0b8;

const ROUTINE = 0x0c;
const BIT = 0x12;
const ID_A = 0x18;
const ID_B = 0x1a;
const WANT_A = 0x64;
const WANT_B = 0x66;
const PICTURE = 0x6c;
const WANT_KIND = 0x70;
const FINISHED = 0x7c;
const MAX_RECORDS = 128;

export interface Task {
  /** The task's bit number in the two bytes. */
  bit: number;
  /** The number of its picture in the set of task pictures. */
  picture: number;
  done: boolean;
  /** Where the wanted thing is now (level pixels), when the game has it in memory and the task is one that names a thing. */
  seen: { x: number; y: number } | null;
}

export interface Tasks {
  /** The level's tasks that have a box on the screen, in bit order. */
  list: Task[];
  /** Tasks not done yet, from the game's two bytes. */
  left: number;
  /** Tasks in all, from the game's byte. */
  total: number;
}

const bits = (n: number) => {
  let c = 0;
  for (let b = n & 0xff; b; b >>= 1) c += b & 1;
  return c;
};

/** The records of the object list, as work-RAM offsets. */
function records(ram: Uint8Array): number[] {
  const out: number[] = [];
  let p = long(ram, LIST);
  while (p >>> 16 === 0xffff && out.length < MAX_RECORDS) {
    const at = p & 0xffff;
    if (at + 0x80 > ram.length || out.includes(at)) break;
    out.push(at);
    p = long(ram, at);
  }
  return out;
}

/** The level's tasks as the game holds them now. */
export function readTasks(ram: Uint8Array): Tasks {
  const wanted = ram[WANTED];
  const done = ram[DONE];
  const all = records(ram);
  const list: Task[] = [];
  for (const at of all) {
    if (ram[at + RECORD_KIND] !== BOX_KIND || word(ram, at + RECORD_FLAGS) === 0) continue;
    const bit = word(ram, at + BIT);
    if (bit > 7 || list.some((t) => t.bit === bit)) continue;
    const finished = ram[at + FINISHED] !== 0 || (done & (1 << bit)) !== 0;
    let seen: Task["seen"] = null;
    if (!finished && long(ram, at + ROUTINE) === FIND_ROUTINE) {
      const thing = all.find(
        (o) =>
          ram[o + RECORD_KIND] === ram[at + WANT_KIND] &&
          word(ram, o + RECORD_FLAGS) !== 0 &&
          word(ram, o + ID_A) === word(ram, at + WANT_A) &&
          word(ram, o + ID_B) === word(ram, at + WANT_B),
      );
      if (thing !== undefined) seen = { x: word(ram, thing + RECORD_X), y: word(ram, thing + RECORD_Y) };
    }
    list.push({ bit, picture: word(ram, at + PICTURE), done: finished, seen });
  }
  list.sort((a, b) => a.bit - b.bit);
  return { list, left: bits(wanted & ~done), total: bits(wanted) };
}
