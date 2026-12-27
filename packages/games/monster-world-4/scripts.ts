// The rooms as the cartridge describes them: every way out and where it leads, every chest and what is in it.
// The game keeps two lists of commands for a room. The first ($C806 reads it) builds the room when Asha comes in; the
// second ($12F8A reads it, once a frame) holds the doors, the edges, the signs and the hidden chests. Both can branch on
// the story's flags. They are read here, never run: both sides of a branch are followed, and the flags met on the way
// are kept, so that a way still shut is known as well as an open one. Every recognised copy has them at the same place.

import { u16, u32 } from "../shared/bytes.ts";
import { hasFlag } from "./goals.ts";
import { itemName } from "./names.ts";
import { areaName } from "./rooms.ts";

const AREAS = 0x7c000;
const DOORS = 0x7c020;
/** The areas with rooms of their own (the others point at Estafan's list), and the number of the one that has no first room. */
export const AREA_LIST = [0, 1, 4, 5, 6, 7, 8, 10, 12, 13, 14, 15, 16, 17];
const TOWER = 13;
/** Flags up to here are forgotten when Asha leaves the room; those after it are kept in a save. */
const KEPT = 0x100;

/** Bytes after a command of the second list below $C0, by number ($1303A), and of the first ($C86A). */
const LIVE = [9, 9, 9, 9, 6, 6, 4, 2, 4, 2, 6, 3, 11, 8, 7, 7, 8, 4, 3, 6, 10, 4, 0, 0, 8, 6, 4, 6];
const BUILD = [3, 4, 2, 2, 0, 0, 4, 2, 3, 4, 2, 0, 0, 0, 2, 2, 2, 2, 1, 1, 2, 1, 2, 0, 2, 0, 1, 2, 4, 11, 0, 1, 6];
/** The commands both lists share, from $FF down ($13056); a branch holds its test's bytes and then two for the way. */
const SHARED = [0, 0, 2, 2, 1, 2, 0, 2, 8, 8, 4, 5, 5, 5, 5, 1, 1, 2, 8, 9, 2, 10, 2, 1, 1, 4, 9, 2, 0, 0, 1];
/** The sign command, and the words of the one that stands at a tree with a chest at its roots. */
const [SIGN, ROOTS] = [0xf1, 0x105];
const [END, GOTO, UNLESS, IF, IN_BOX, HAS, CHEST, LACKS, LACKS_TOO, CHANCE] = [0xff, 0xfe, 0xfd, 0xfc, 0xf2, 0xf0, 0xed, 0xe8, 0xe7, 0xe4];
const BRANCHES = new Set([GOTO, UNLESS, IF, IN_BOX, HAS, LACKS, LACKS_TOO, CHANCE]);
/** Commands of the first list: read a part from elsewhere, come back, where the second list is, and one of any length. */
const [LIST_AT, CALL, RETURN, PIECES] = [2, 4, 5, 0x17];

/** A test of a story flag met on the way to a command: it must be set, or clear. */
interface Test {
  flag: number;
  set: boolean;
}
interface Command {
  code: number;
  at: number;
  tests: Test[];
}

/** Follows one list down every branch. */
function commands(rom: Uint8Array, start: number, build: boolean): Command[] {
  const signed = (at: number) => (u16(rom, at) << 16) >> 16;
  const out: Command[] = [];
  const seen = new Set<string>();
  const todo: { at: number; tests: Test[]; back: number[] }[] = [{ at: start, tests: [], back: [] }];
  while (todo.length && out.length < 4000) {
    let { at, tests, back } = todo.pop()!;
    while (at > 0 && at < rom.length - 16) {
      const key = `${at}|${back.join()}|${tests.map((t) => `${t.flag}${t.set}`).join()}`;
      if (seen.has(key)) break;
      seen.add(key);
      const code = rom[at++]!;
      if (code === END) break;
      if (build && code === CALL) {
        back = [...back, at + 2];
        at += signed(at);
      } else if (build && code === RETURN) {
        at = back.at(-1) ?? 0;
        back = back.slice(0, -1);
      } else if (build && code === PIECES) {
        for (at += 3; rom[at] !== END; ) at += 6;
        at++;
      } else {
        const size = code >= 0xc0 ? SHARED[END - code] : (build ? BUILD : LIVE)[code];
        if (size === undefined) break;
        out.push({ code, at, tests });
        at += size;
        if (!BRANCHES.has(code)) continue;
        const to = at + signed(at);
        at += 2;
        if (code === GOTO) at = to;
        else if (code === IF || code === UNLESS) {
          const flag = u16(rom, at - 4);
          // A test already made on this way has one answer.
          const known = tests.find((t) => t.flag === flag);
          const jumps = code === IF;
          if (known) {
            if (known.set === jumps) at = to;
          } else {
            todo.push({ at: to, tests: [...tests, { flag, set: jumps }], back });
            tests = [...tests, { flag, set: !jumps }];
          }
        } else todo.push({ at: to, tests, back });
      }
    }
  }
  return out;
}

export interface WayOut {
  /** The area and room it leads to, as `room().key` has them. */
  to: number;
  /** A door, or the room's edge it goes over. */
  by: "door" | "up" | "down" | "left" | "right";
  /** A door's foot in the room, or the middle of the stretch of edge that leads on. */
  x: number;
  y: number;
  /** How long that stretch is, in pixels; 0 for a door. */
  long: number;
  /** One for each way the lists reach it: the tests on flags that a save keeps. It is open when all of one hold. */
  when: Test[][];
}
export interface Chest {
  flag: number;
  x: number;
  y: number;
  /** An item's number, or what falls out of it. */
  item: number | null;
  drops: number;
  hearts: number;
  /** The least gold that falls out. */
  gold: number;
  /** It only shows once something has been done in the room. */
  hidden: boolean;
  /** Hidden at the roots of a tree: Up there brings it out. */
  roots: boolean;
  when: Test[][];
}
export interface RoomPlan {
  ways: WayOut[];
  chests: Chest[];
}

/** What falls out of a chest: a pause and a kind, to a zero. Kinds are read as the game does ($2988A). */
function contents(rom: Uint8Array, at: number): Pick<Chest, "drops" | "hearts" | "gold"> {
  const all = { drops: 0, hearts: 0, gold: 0 };
  for (; rom[at]; at += 2) {
    const kind = rom[at + 1]! & 15;
    if (kind === 8) all.drops++;
    else if (kind === 6 || kind === 7) all.hearts++;
    // The least a coin or bag of this kind gives ($298C6).
    else all.gold += u16(rom, 0x298c6 + 4 * kind + 2);
  }
  return all;
}

function readPlan(rom: Uint8Array, area: number, number: number): RoomPlan {
  const rooms = u32(rom, u32(rom, AREAS) + 4 * area);
  const doors = u32(rom, DOORS);
  const plan: RoomPlan = { ways: [], chests: [] };
  if (area === TOWER && number === 0) return plan;
  const built = commands(rom, rooms + ((u16(rom, rooms + 2 * number) << 16) >> 16), true);
  const lists = built.filter((c) => c.code === LIST_AT);
  const kept = (tests: Test[]) => tests.filter((t) => t.flag >= KEPT);
  const add = <T extends { when: Test[][] }>(list: T[], same: (one: T) => boolean, one: T) => {
    const old = list.find(same);
    if (!old) list.push(one);
    else if (!old.when.some((w) => JSON.stringify(w) === JSON.stringify(one.when[0]))) old.when.push(one.when[0]!);
    return old;
  };
  const way = (to: number, by: WayOut["by"], x: number, y: number, long: number, tests: Test[]) =>
    add(plan.ways, (w) => w.to === to && w.by === by && w.x === x && w.y === y, { to, by, x, y, long, when: [kept(tests)] });
  const all = [...built];
  for (const list of lists)
    for (const c of commands(rom, list.at + ((u16(rom, list.at) << 16) >> 16), false))
      all.push({ ...c, tests: [...list.tests, ...c.tests] });
  const roots = all.some((c) => c.code === SIGN && u16(rom, c.at + 3) === ROOTS);
  for (const { code, at, tests } of all) {
    const live = !built.some((b) => b.at === at);
    if (code === CHEST) {
      const flag = u16(rom, at + 4) & 0x7fff;
      const item = rom[at + 4]! & 0x80 ? null : u16(rom, at + 6);
      const inside = item === null ? contents(rom, at + 6 + ((u16(rom, at + 6) << 16) >> 16)) : { drops: 0, hearts: 0, gold: 0 };
      const hidden = tests.some((t) => t.set && t.flag < KEPT);
      const [x, y] = [u16(rom, at) - 0x1000, u16(rom, at + 2) - 0x1000];
      // Its own flag is what "opened" means, not a reason for it to be missing.
      const when = [kept(tests).filter((t) => t.flag !== flag)];
      const old = add(plan.chests, (c) => c.flag === flag && c.item === item && c.drops === inside.drops, {
        flag,
        x,
        y,
        item,
        ...inside,
        hidden,
        roots: hidden && roots,
        when,
      });
      if (old && !hidden) old.hidden = false;
    } else if (!live) continue;
    else if (code < 4) {
      // Places are in eighths of a cell's row of 128 pixels, with a border of 16 of them.
      const x = ((((rom[at]! >> 4) << 8) | rom[at + 1]!) - 16) * 8;
      const y = ((((rom[at]! & 15) << 8) | rom[at + 2]!) - 16) * 8;
      const long = rom[at + 3]! * 16;
      const by = (["up", "down", "left", "right"] as const)[code]!;
      const flat = code < 2;
      way(rom[at + 4]! * 65536 + rom[at + 5]!, by, flat ? x + (long >> 1) : x, flat ? y : y - (long >> 1), long, tests);
    } else if (code >= 6 && code <= 8) {
      const door = doors + 8 * u16(rom, at);
      const to = code === 6 ? at + 2 : code === 7 ? door + 2 : doors + 8 * u16(rom, at + 2) + 2;
      way(rom[to]! * 65536 + rom[to + 1]!, "door", (rom[door]! - 8) * 16, (rom[door + 1]! - 8) * 16, 0, tests);
    }
  }
  return plan;
}

const plans = new WeakMap<Uint8Array, Map<number, RoomPlan>>();
export function roomPlan(rom: Uint8Array, key: number): RoomPlan {
  let known = plans.get(rom);
  if (!known) plans.set(rom, (known = new Map()));
  let plan = known.get(key);
  if (!plan) known.set(key, (plan = rom.length < 0x160000 ? { ways: [], chests: [] } : readPlan(rom, key >> 16, key & 0xffff)));
  return plan;
}

/** How many rooms an area's list has: the first one's list begins where the table of rooms ends. */
export function roomCount(rom: Uint8Array, area: number): number {
  const rooms = u32(rom, u32(rom, AREAS) + 4 * area);
  let first = 0x7fff;
  let n = 0;
  for (; 2 * n < first; n++) {
    const at = (u16(rom, rooms + 2 * n) << 16) >> 16;
    if (at > 0) first = Math.min(first, at);
  }
  return n;
}

/** True when all the tests of one of the ways to it hold. */
export const holds = (ram: Uint8Array, when: Test[][]): boolean => when.some((all) => all.every((t) => hasFlag(ram, t.flag) === t.set));

/** True when it is there, or can still come to be: no flag that takes it away is set. */
export const mayCome = (ram: Uint8Array, when: Test[][]): boolean => when.some((all) => all.every((t) => t.set || !hasFlag(ram, t.flag)));

/** What is in a chest, in a player's words. */
export function insides(rom: Uint8Array, c: Chest): string {
  if (c.item === 0x37) return "All hearts back";
  if (c.item !== null) return c.item < 0x30 ? itemName(rom, c.item) : "The spirit";
  const parts = [];
  if (c.drops) parts.push(c.drops === 1 ? "1 Life Drop" : `${c.drops} Life Drops`);
  if (c.hearts) parts.push(c.hearts === 1 ? "1 heart" : `${c.hearts} hearts`);
  if (c.gold) parts.push(`${c.gold} gold or more`);
  return parts.join(", ");
}

/** Areas a spirit's freeing, or the ride out of the tower, shuts for good, by the flag that says so. */
const SHUT_BY: Record<number, number> = {
  0: 0x3eb,
  5: 0x3eb,
  13: 0x3eb,
  8: 0x10b,
  15: 0x10b,
  7: 0x10c,
  14: 0x10c,
  10: 0x10d,
  17: 0x10d,
  6: 0x10e,
  16: 0x10e,
};

export interface AreaLeft {
  area: number;
  chests: number;
  drops: number;
}
/** What the chests of each area still hold, for the areas Asha can still get to. */
export function chestsLeft(rom: Uint8Array, ram: Uint8Array): AreaLeft[] {
  const out: AreaLeft[] = [];
  for (const area of AREA_LIST) {
    const shut = SHUT_BY[area];
    if (shut !== undefined && hasFlag(ram, shut)) continue;
    const flags = new Set<number>();
    let drops = 0;
    for (let n = 0; n < roomCount(rom, area); n++)
      for (const c of left(roomPlan(rom, area * 65536 + n), ram)) {
        if (flags.has(c.flag)) continue;
        flags.add(c.flag);
        drops += c.drops;
      }
    if (flags.size) out.push({ area, chests: flags.size, drops });
  }
  return out;
}

export const chestLine = (a: AreaLeft): string =>
  `${areaName(a.area)}: ${a.chests === 1 ? "1 chest" : `${a.chests} chests`}${a.drops ? `, ${a.drops} Life Drops` : ""}`;

/** A room's chests still shut, one for each flag: of several with the same flag the one the story now puts there. */
export function left(plan: RoomPlan, ram: Uint8Array): Chest[] {
  const out = new Map<number, Chest>();
  for (const c of plan.chests) {
    if (hasFlag(ram, c.flag) || !mayCome(ram, c.when)) continue;
    const old = out.get(c.flag);
    if (!old || (!holds(ram, old.when) && holds(ram, c.when))) out.set(c.flag, c);
  }
  return [...out.values()];
}
