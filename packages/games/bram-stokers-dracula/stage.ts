// A stage as the game keeps it, and what it wants of the player. When a stage begins its whole ground is unpacked into
// work RAM: 128 by 70 blocks of 32 x 32 pixels, a byte each, and the plane is drawn from there. Doors that open change
// it. Every place below is a pixel of that ground.
import { u16, u32 } from "../shared/bytes.ts";

export const COLUMNS = 512;
export const ROWS = 280;
const GROUND = 0x0d78;
/** For each stage, where its blocks lie in the cartridge: 16 words each, as the plane takes them. */
const BLOCKS = 0x19472;

/** 0 to 15. */
const STAGE = 0x9aa;
export const STAGES = 16;
const CAMERA_X = 0x9de;
const CAMERA_Y = 0x9e2;
/** 1 from the moment a stage is all there until it ends. */
const IN_PLAY = 0x4b0;
/** The player, counted as the camera is when he stands in the middle. */
const PLAYER_X = 0x9ce;
const PLAYER_Y = 0x9d2;

/** The missile weapon in hand and what is left of it. Both 0: none. */
const WEAPON = 0xa96;
const AMMO = 0xaae;
/** The blade: the sword, or 0 for the dagger. */
const BLADE = 0xa94;
/** 2: the hard game, which starts with the dagger and lays out swords. */
const DIFFICULTY = 0x974;
/** The key or the book in hand. */
const CARRIED = 0xa92;
/** Ten things to pick up: x, y, kind, and whether it is there before Van Helsing was found. */
export const THINGS = 0x308c;
export const THING_COUNT = 10;
/** Van Helsing: x, y; which way he faces; the weapon he thinks of; 1 once he was found. */
export const HELSING = 0x986;
const HINT = 0x9a6;
const MET = 0xaa0;
/** Where he stands in each stage: x (0: he is not there), y, facing, weapon. */
const HELSINGS = 0xd75c;
/** The way out of each stage that has him. */
const EXITS = 0x225fe;
/** Where the game's own pointing hand points in the stages of the guardians. */
const HAND_X = 0x4da;
const HAND_Y = 0x4dc;
/** The weapon that costs the guardian of this stage two points a hit; every other hit costs one. */
const FEARS = 0x4d8;
/** What the guardian has left; 0 until he wakes. */
const GUARDIAN = 0x49d0;

/** Code this was read from, so that nothing is asked of another cartridge. */
const CODE: readonly (readonly [number, number])[] = [
  [0x6dac, 0x3039ffff],
  [0x19d58, 0x33fc8f02],
  [0x1939a, 0x43fa00d6],
  [0x1f3b2, 0x5279ffff],
  [0x1f3c0, 0x45f9ffff],
  [0x20c14, 0x3a39ffff],
  [0x2254c, 0x43f90002],
  [0x226c8, 0x45f9ffff],
  [0xd390, 0x45f9ffff],
  [0x26212, 0x3039ffff],
];
export const sameCode = (rom: Uint8Array): boolean => rom.length >= 0x100000 && CODE.every(([at, code]) => u32(rom, at) === code);

/** Near an edge of the stage these fall below 0. */
const s16 = (ram: Uint8Array, at: number): number => (u16(ram, at) << 16) >> 16;
export const stageNumber = (ram: Uint8Array): number => (u16(ram, STAGE) < STAGES ? u16(ram, STAGE) : -1);
export const cameraX = (ram: Uint8Array): number => u16(ram, CAMERA_X);
export const cameraY = (ram: Uint8Array): number => u16(ram, CAMERA_Y);
export const inPlay = (ram: Uint8Array): boolean => ram[IN_PLAY] === 1;
export const hard = (ram: Uint8Array): boolean => u16(ram, DIFFICULTY) > 1;
export const met = (ram: Uint8Array): boolean => u16(ram, MET) === 1;
const block = (ram: Uint8Array, x: number, y: number): number => ram[GROUND + y * 128 + x];

/** The word of a cell of the ground, as the plane takes it. Empty past the ends. */
export function ground(rom: Uint8Array, ram: Uint8Array, x: number, y: number): number {
  const stage = stageNumber(ram);
  if (stage < 0 || x < 0 || y < 0 || x >= COLUMNS || y >= ROWS) return 0;
  return u16(rom, u32(rom, BLOCKS + stage * 4) + block(ram, x >> 2, y >> 2) * 32 + (y & 3) * 8 + (x & 3) * 2);
}

/** The part of each stage a player gets to, in blocks: across, down, width, height. The rest is filling. */
const PARTS: readonly (readonly [number, number, number, number])[] = [
  [3, 16, 36, 11],
  [0, 22, 75, 39],
  [10, 10, 51, 33],
  [2, 3, 94, 49],
  [3, 3, 110, 18],
  [0, 10, 42, 26],
  [0, 14, 126, 43],
  [24, 8, 42, 25],
  [0, 0, 127, 52],
  [3, 45, 54, 18],
  [2, 25, 125, 16],
  [4, 23, 105, 38],
  [5, 16, 71, 20],
  [3, 9, 108, 54],
  [6, 0, 25, 14],
  [2, 18, 124, 43],
];
export interface Part {
  left: number;
  top: number;
  width: number;
  height: number;
}
export function part(stage: number): Part {
  const [left, top, width, height] = PARTS[stage];
  return { left: left * 32, top: top * 32, width: width * 32, height: height * 32 };
}

export const DAGGER = 0;
export const STAKE = 1;
export const DYNAMITE = 2;
export const PISTOL = 3;
export const SWORD = 4;
export const AXE = 5;
export const RIFLE = 6;
/** Not a thing to take: the sign over the way out. */
export const SIGN = 8;
const KEY = 9;
const BOOK = 10;
const NAMES: Readonly<Record<number, string>> = {
  [DAGGER]: "Dagger",
  [STAKE]: "Stakes",
  [DYNAMITE]: "Dynamite",
  [PISTOL]: "Pistol",
  [SWORD]: "Sword",
  [AXE]: "Axes",
  [RIFLE]: "Rifle",
  [KEY]: "Key",
  [BOOK]: "Book",
  11: "Health",
  12: "Life",
};
export const nameOf = (kind: number): string => NAMES[kind] ?? "";

/** The stage that is a guardian's room and nothing else. */
const ROOM = 14;
/** The one stage with a key and a book: what each opens, where, and the block that stands there once it is open. */
const LOCKED = 12;
const DOORS = [
  { kind: KEY, x: 976, y: 1088, column: 30, row: 33, open: 113, fetch: "Fetch the key", bring: "Take the key to the locked door" },
  { kind: BOOK, x: 2080, y: 1088, column: 65, row: 31, open: 29, fetch: "Fetch the book", bring: "Take the book to the bookcase" },
] as const;
const isOpen = (ram: Uint8Array, d: (typeof DOORS)[number]): boolean => block(ram, d.column, d.row) === d.open;
/** How many of them are open: the picture of the stage changes with it. */
export const opened = (ram: Uint8Array): number => (stageNumber(ram) === LOCKED ? DOORS.filter((d) => isOpen(ram, d)).length : 0);

export interface Spot {
  x: number;
  y: number;
  name: string;
}
export interface Place {
  stage: number;
  /** The middle of the player's body. */
  x: number;
  y: number;
  /** What to do next, and why or how. */
  task: string;
  more: string;
  /** Where; null where the guardian is already here. */
  goal: Spot | null;
  /** What lies ready to be picked up. */
  things: Spot[];
}

export interface Arms {
  sword: number;
  /** The missile weapon, or -1. */
  missile: number;
  left: number;
  /** Without one: how to come by one. */
  none: string;
}
export function arms(rom: Uint8Array, ram: Uint8Array): Arms {
  const missile = u16(ram, WEAPON);
  const helsing = u16(rom, HELSINGS + Math.max(0, stageNumber(ram)) * 8) !== 0;
  return {
    sword: u16(ram, BLADE) === SWORD ? SWORD : DAGGER,
    missile: missile > 0 && missile < SIGN ? missile : -1,
    left: u16(ram, AMMO),
    none: !helsing ? "You have your blade" : met(ram) ? "Some lie ready here" : "Find Van Helsing first",
  };
}
/** The missile weapon the coming guardian fears most, once Van Helsing has shown it; in a guardian's stage, his own. 0: none, or not yet. */
export function feared(rom: Uint8Array, ram: Uint8Array): number {
  const stage = stageNumber(ram);
  if (stage < 0) return 0;
  const kind = u16(rom, HELSINGS + stage * 8) === 0 ? u16(ram, FEARS) : met(ram) ? u16(ram, HINT) : 0;
  return kind < SIGN && kind !== SWORD ? kind : 0;
}
export const guardianUp = (ram: Uint8Array): boolean => stageNumber(ram) >= 0 && u16(ram, GUARDIAN) > 0 && u16(ram, GUARDIAN) < 0x100;

function next(rom: Uint8Array, ram: Uint8Array, stage: number, lying: ReadonlyMap<number, Spot>): Pick<Place, "task" | "more" | "goal"> {
  const at = HELSINGS + stage * 8;
  if (!u16(rom, at)) {
    const fears = feared(rom, ram);
    const more = fears ? `${nameOf(fears)}: twice the harm to this guardian.` : "";
    if (stage === ROOM || guardianUp(ram)) return { task: "Beat the guardian", more, goal: null };
    return { task: "Go to the guardian", more, goal: { x: u16(ram, HAND_X), y: u16(ram, HAND_Y), name: "Guardian" } };
  }
  if (!met(ram)) {
    if (stage === LOCKED) {
      const door = DOORS.find((d) => !isOpen(ram, d));
      if (door) {
        if (u16(ram, CARRIED) === door.kind - SIGN)
          return { task: door.bring, more: "It opens as you get there.", goal: { x: door.x, y: door.y, name: "Bring it here" } };
        const lies = lying.get(door.kind);
        if (lies) return { task: door.fetch, more: "Hold Down on it to pick it up.", goal: lies };
      }
    }
    return {
      task: "Find Van Helsing",
      more: "He brings out the weapons and the way out.",
      goal: { x: u16(rom, at) + 16, y: u16(rom, at + 2) + 32, name: "Van Helsing" },
    };
  }
  const wanted = u16(ram, HINT);
  const lies = lying.get(wanted);
  if (lies && u16(ram, WEAPON) !== wanted)
    return {
      task: `Pick up the ${nameOf(wanted).toLowerCase()}`,
      more: "Twice the harm to the next guardian.",
      goal: lies,
    };
  const exit = EXITS + stage * 4;
  return {
    task: "Go to the exit",
    more: "Stand under its sign and press Up.",
    goal: { x: u16(rom, exit) + 176, y: u16(rom, exit + 2) + 96, name: "Exit" },
  };
}

export function place(rom: Uint8Array, ram: Uint8Array): Place | null {
  const stage = stageNumber(ram);
  if (stage < 0) return null;
  const things: Spot[] = [];
  const lying = new Map<number, Spot>();
  const { left, top, width, height } = part(stage);
  for (let i = 0, at = THINGS; i < THING_COUNT; i++, at += 8) {
    const x = u16(ram, at) + 16;
    const y = u16(ram, at + 2) + 16;
    const kind = u16(ram, at + 4);
    if (!u16(ram, at) || !nameOf(kind) || !isShown(ram, kind, u16(ram, at + 6) !== 0)) continue;
    // One lies walled in, where nobody gets.
    if (x < left || y < top || x >= left + width || y >= top + height) continue;
    const spot = { x, y, name: nameOf(kind) };
    things.push(spot);
    if (!lying.has(kind)) lying.set(kind, spot);
  }
  const todo = next(rom, ram, stage, lying);
  return { stage, x: s16(ram, PLAYER_X) + 160, y: s16(ram, PLAYER_Y) + 96, ...todo, things: things.filter((t) => t !== todo.goal) };
}

/** Whether a thing can be seen and taken: most only after Van Helsing was found, and swords only in the hard game. */
export const isShown = (ram: Uint8Array, kind: number, early: boolean): boolean => (early || met(ram)) && (kind !== SWORD || hard(ram));
