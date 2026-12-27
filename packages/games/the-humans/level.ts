// What The Humans keeps of the level being played, read from work RAM: its map of 32 x 20 squares,
// the people, the things and the animals in it, the clock and the tribe. Pure, and it only looks.
import { s16, u16, u32 } from "../shared/bytes.ts";
import { COLUMNS, ROWS } from "./art.ts";

/** The part of a level the console shows; the game's bar has the lines below. */
export const VIEW_W = 320;
export const VIEW_H = 184;

const LEVEL = 0x0818;
const WORLD = 0x081a;
const VIEW_X = 0x0822;
const VIEW_Y = 0x0824;
const CHOSEN = 0x086a;
const THING_KINDS = 0x08a7;
const HUMANS = 0x08bc;
const THINGS = 0x095e;
const RECORD = 0x12;
export const MOST_HUMANS = 8;
/** How many people, things and markers there are, nine more than the things. */
const THING_COUNT = 0x0868;
const SPRINGS = 0x0ad4;
const WITCH_DOCTOR = 0x3058;
const ROUTINE = 0x49f6;
/** The routine the game runs each frame while a level is played, menus and boxes closed. */
const PLAYING = 0x0003631a;
const PAUSED = 0x000371d6;
const TITLE = 0x0003f26e;
const CLIMBER = 0x4e38;
const PASSWORD = 0x000392d2;
const LOST = 0x4220;
const BUSY = 0x421a;
const MAP = 0x422c;
/** Where every level's map lies ends before this. */
const MAP_TOP = 0x4600;
const GOAL = 0x4240;
const ROPES = 0x4860;
const ROPE_BYTES = 0x1c;
const FLYERS = [0x48ce, 0x48e2];
const BEASTS = 0x48f6;
/** The box over a pause: its rows, the chosen one, and where in the screen's map the mark beside the first row is. */
const BOX_ROWS = 0x4c59;
const BOX_ROW = 0x4c5a;
const BOX_PLACE = 0x4c62;
/** Its lines and two more: only the boxes with rows have so many. */
const BOX_LINES = 0x4c68;
const BAR_RISES = 0x4a26;
const LIST = 0x4b87;
const LISTS = 0x4b5c;
const CLOCK = 0x4ba4;
const RESERVE = 0x4bc2;
const PAD_EDGES = 0x4f14;
const PAD_HELD = 0x4f15;

/** What a human is doing, the game's own numbers. */
export const DOING = { right: 0, left: 1, standing: 2, trapped: 0x1d, dead: 0x1e } as const;

export interface Human {
  /** Its place in the game's list (0 to 7). */
  at: number;
  /** The left and top of its picture, in level pixels; it is 16 wide and 24 high. */
  x: number;
  y: number;
  doing: number;
  /** What it holds, by THINGS' kinds, 0 for nothing. */
  holds: number;
}

export const mapAt = (r: Uint8Array) => u16(r, MAP + 2);
/** A level is on the screen, played or in a pause. */
export function inLevel(r: Uint8Array): boolean {
  const routine = u32(r, ROUTINE);
  return (
    (routine === PLAYING || routine === PAUSED) &&
    u16(r, MAP) === 0xff &&
    mapAt(r) + COLUMNS * ROWS <= MAP_TOP &&
    mapAt(r) >= 0x4240 &&
    r[LOST] !== 0 &&
    u16(r, WORLD) >= 1 &&
    u16(r, WORLD) <= 6
  );
}
/** A box with rows to choose from, or one that only waits for a button (no rows). The rows are 16 pixels apart from `top` on. */
export function box(r: Uint8Array): { rows: number; row: number; top: number } | null {
  if (u32(r, ROUTINE) !== PAUSED) return null;
  return { rows: u16(r, BOX_LINES) >= 6 ? r[BOX_ROWS] : 0, row: r[BOX_ROW], top: ((u16(r, BOX_PLACE) & 0x1fff) >> 7) * 8 - u16(r, VIEW_Y) };
}
/** The title's menu: the climber's place on the ladder, 16 pixels a row; null elsewhere. */
export const titleRow = (r: Uint8Array) => (u32(r, ROUTINE) === TITLE ? u16(r, CLIMBER) : null);
/** The wheel of letters a password is dialled on. */
export const dialling = (r: Uint8Array) => u32(r, ROUTINE) === PASSWORD;
/** The game takes orders: no box is open and its bar is up. */
export const inPlay = (r: Uint8Array) => inLevel(r) && u32(r, ROUTINE) === PLAYING && u16(r, BAR_RISES) === 0;
export const level = (r: Uint8Array) => u16(r, LEVEL);
export const world = (r: Uint8Array) => u16(r, WORLD);
export const view = (r: Uint8Array) => ({ x: u16(r, VIEW_X), y: u16(r, VIEW_Y) });
export const chosen = (r: Uint8Array) => u16(r, CHOSEN);

export function human(r: Uint8Array, at: number): Human | null {
  const a = HUMANS + at * RECORD;
  if (at < 0 || at >= MOST_HUMANS || r[a + 6] & 0x80) return null;
  const doing = u16(r, a + 8);
  if (doing === DOING.dead) return null;
  const thing = r[a + 7];
  return { at, x: s16(r, a), y: s16(r, a + 2), doing, holds: thing && thing <= MOST_THINGS ? r[THING_KINDS + thing - 1] & 0x3f : 0 };
}
export const isDoctor = (r: Uint8Array, at: number) => u32(r, WITCH_DOCTOR) === 0xff0000 + HUMANS + at * RECORD;
export const humans = (r: Uint8Array) => Array.from({ length: MOST_HUMANS }, (_, i) => human(r, i)).filter((one) => one !== null);
const MOST_THINGS = 20;

/** One picture of the level: which, and where its left and top go. */
export interface Figure {
  art: "frame" | "beast" | "flyer" | "spring" | "rope";
  n: number;
  x: number;
  y: number;
}

/** The game's tables of how a human and what it holds are drawn: by the human's frame, then by that and the thing. */
const HOLD_LOOKS = 0x313c0;
const THING_LOOKS = 0x313b6;
const HOLD_KINDS = 0x314da;
const HOLD_PLACES = 0x315b6;
const BEAST_DOWN = 39;
const FLYER_DOWN = 8;

/** A human as the game draws it: its body, what it holds, and an arm over that. */
function person(r: Uint8Array, rom: Uint8Array, a: number, to: Figure[]): void {
  const x = s16(r, a),
    y = s16(r, a + 2),
    frame = u16(r, a + 4);
  if (r[a + 6] & 0x80 || frame > 0x11d) return;
  const look = rom[HOLD_LOOKS + frame];
  const body: Figure = { art: "frame", n: frame, x, y };
  if (!(look & 0x80)) to.push(body);
  const thing = r[a + 7];
  const kind = thing && thing <= MOST_THINGS ? rom[THING_LOOKS + (r[THING_KINDS + thing - 1] & 0x3f)] : 0;
  if (kind && look) {
    const place = HOLD_PLACES + rom[HOLD_KINDS + (look & 0x7f) * 3 + kind] * 4;
    const signed = (n: number) => (n << 24) >> 24;
    if (rom[place + 2]) to.push({ art: "frame", n: rom[place + 2], x: x + signed(rom[place]), y: y + signed(rom[place + 1]) });
    if (rom[place + 3]) to.push({ art: "frame", n: rom[place + 3], x, y });
  }
  if (look & 0x80) to.push(body);
}

/** The dinosaurs that walk: the step each is at, and the left and top of its picture. */
export const walkers = (r: Uint8Array) =>
  Array.from({ length: Math.min(2, u16(r, BEASTS)) }, (_, i) => {
    const a = BEASTS + 2 + i * 16;
    return { n: u16(r, a + 12), x: s16(r, a + 6) - 16, y: s16(r, a + 8) + BEAST_DOWN };
  });

/** Everything of the level that is not ground, the hindmost first, wherever it is; the game's arrow is left out. */
export function figures(r: Uint8Array, rom: Uint8Array): Figure[] {
  const all: Figure[] = [];
  for (const one of walkers(r)) all.push({ art: "beast", ...one });
  for (let i = 0; i < Math.min(8, u16(r, SPRINGS)); i++)
    all.push({ art: "spring", n: 0, x: s16(r, SPRINGS + 2 + i * 12), y: s16(r, SPRINGS + 4 + i * 12) });
  for (const a of [ROPES, ROPES + ROPE_BYTES]) {
    if (r[a] & 0x80) continue;
    for (let down = 0; down < Math.min(0x60, s16(r, a + 6)); down += 16)
      all.push({ art: "rope", n: 0, x: s16(r, a + 2), y: s16(r, a + 4) + down });
  }
  for (const a of FLYERS)
    if (!(r[a + 16] & 0x80)) all.push({ art: "flyer", n: u16(r, a + 12), x: s16(r, a) - 16, y: s16(r, a + 2) + FLYER_DOWN });
  for (let i = 0; i < MOST_HUMANS; i++) person(r, rom, HUMANS + i * RECORD, all);
  for (let i = 0; i < Math.min(MOST_THINGS, u16(r, THING_COUNT) - 8); i++) {
    const a = THINGS + i * RECORD;
    // In someone's hands, or gone.
    if (r[THING_KINDS + i] & 0x80 || r[a + 6] & 0x80) continue;
    if (r[a + 7]) person(r, rom, a, all);
    else all.push({ art: "frame", n: u16(r, a + 4), x: s16(r, a), y: s16(r, a + 2) });
  }
  return all;
}

/** The kinds of things, the game's own numbers. */
export const THING = { door: 9, bush: 3, wheel: 4, spear: 5, torch: 6, rope: 7, pet: 2 } as const;
/** The squares people go to: a goal, and a plate that keeps a door open while enough stand on it. */
const GOAL_SQUARE = 0xa8;
const PLATE = 0xba;
/** How many it takes for that. */
const PLATE_NEEDS = 0x423e;
const NEEDED = 0x4542;
const DOCTORS_BAG = 0x471c;
const BAG_BYTES = 12;

export interface Place {
  x: number;
  y: number;
}
interface Thing extends Place {
  kind: number;
  /** Nobody has it, and it is there. */
  free: boolean;
  at: number;
}
function things(r: Uint8Array): Thing[] {
  return Array.from({ length: Math.min(MOST_THINGS, Math.max(0, u16(r, THING_COUNT) - 8)) }, (_, i) => {
    const a = THINGS + i * RECORD;
    return {
      at: a,
      kind: r[THING_KINDS + i] & 0x3f,
      free: !(r[THING_KINDS + i] & 0x80) && !(r[a + 6] & 0x80),
      x: s16(r, a),
      y: s16(r, a + 2),
    };
  });
}

/** What the player may choose from, as the game's bar shows it. */
export interface Bar {
  /** Which of the game's lists is up, from 1; the actions in it, and the place of the chosen one. */
  list: number;
  actions: number[];
  at: number;
}
export function bar(r: Uint8Array): Bar | null {
  const list = r[LIST];
  if (list < 1 || list > 6) return null;
  const a = LISTS + u16(r, LISTS + (list - 1) * 2);
  const count = r[a];
  if (count < 1 || count > 4 || r[a + 1] < 1 || r[a + 1] > count) return null;
  return { list, actions: Array.from(r.subarray(a + 2, a + 2 + count)), at: r[a + 1] - 1 };
}
/** The game's actions by its own numbers. */
export const DO = {
  ladder: 1,
  pick: 2,
  throw: 3,
  jump: 4,
  wave: 5,
  drop: 6,
  lower: 7,
  raise: 8,
  burn: 9,
  wheel: 10,
  spear: 11,
  rope: 12,
} as const;
const DOCTORS_LIST = 5;
/** Actions that need someone who faces a side, not the player. */
export const SIDEWAYS: ReadonlySet<number> = new Set([DO.throw, DO.jump, DO.wave, DO.lower]);

export const throwing = (doing: number) => doing === 0x12 || doing === 0x14;
export const jumping = (doing: number) => doing === 0x17 || doing === 0x18;
/** Of those who stand, throw or jump. */
export const facesLeft = (doing: number) => doing === DOING.left || doing === 0x14 || doing === 0x18;
export const waving = (doing: number) => doing === 0x1f || doing === 0x20;
export const supporting = (doing: number) => doing === 6 || doing === 8;
/** The game measures how long B is held: the strength of a throw or a jump. */
export const charging = (r: Uint8Array) => r[BUSY] !== 0;
export const strength = (r: Uint8Array) => u16(r, HUMANS + chosen(r) * RECORD + 14);
/** 0 (flat), 1 or 2 (steep): how high a throw is aimed. */
export function tilt(r: Uint8Array): number {
  const frame = u16(r, HUMANS + chosen(r) * RECORD + 4);
  return frame >= 0x91 ? Math.min(2, frame - 0x91) : Math.max(0, Math.min(2, frame - 0x8c));
}
/** The buttons the game has seen held, its own bits: Start 80, A 40, C 20, B 10. */
export const held = (r: Uint8Array) => r[PAD_HELD] | r[PAD_EDGES];

/** How many of a thing the witch doctor can still make, by the action's number. */
export function inBag(r: Uint8Array, action: number): number {
  const row = [2, 3, 0, 1][action - DO.burn];
  return row === undefined ? 0 : r[DOCTORS_BAG + row * BAG_BYTES];
}

/** Whether the chosen human can do one of the actions on the bar where it is, as far as the game's own tests tell. */
export function canDo(r: Uint8Array, action: number): boolean {
  const me = human(r, chosen(r)),
    up = bar(r);
  if (!me || !up?.actions.includes(action)) return false;
  const free = me.doing <= DOING.standing,
    riding = me.doing === 0x0f;
  switch (action) {
    case DO.ladder:
      return free || supporting(me.doing);
    case DO.pick:
      return (
        (free || riding) &&
        things(r).some((t) => {
          if (!t.free || Math.abs(t.x - me.x) >= 16 || t.y - me.y < 0 || t.y - me.y >= 24) return false;
          if (t.kind === THING.wheel) return !(r[t.at + 6] & 0x40) && (r[t.at + 14] & 0x80) !== 0;
          return t.kind >= THING.spear && t.kind <= THING.rope && u32(r, t.at + 8) === 0xffff0000;
        })
      );
    case DO.drop:
      return free || riding;
    case DO.wave:
      return free || waving(me.doing);
    case DO.raise:
      return [ROPES, ROPES + ROPE_BYTES].some((a) => u16(r, a) === me.at);
  }
  if (!free) return false;
  if (up.list === DOCTORS_LIST)
    return (
      inBag(r, action) > 0 &&
      humans(r).some(
        (one) => one.at !== me.at && one.doing <= DOING.standing && Math.abs(one.x - me.x) <= 32 && Math.abs(one.y - me.y) <= 8,
      )
    );
  if (action === DO.burn) {
    const reach = me.doing === DOING.right ? [16] : me.doing === DOING.left ? [0] : [0, 16];
    return things(r).some((t) => {
      const down = me.y + 12 - t.y;
      return (
        t.kind === THING.bush &&
        !(r[t.at + 6] & 0x80) &&
        u16(r, t.at + 8) !== 2 &&
        down > 0 &&
        down <= 24 &&
        reach.some((d) => me.x + d - t.x > 0 && me.x + d - t.x <= 16)
      );
    });
  }
  return true;
}

export interface Goal {
  words: string;
  /** Where it is, the middle of it in level pixels. */
  marks: Place[];
}
/** What ends the level, in words, from the game's own rule for it. */
export function goal(r: Uint8Array): Goal {
  const kind = r[GOAL] & 0x7f,
    what = r[GOAL + 1];
  const map = r.subarray(mapAt(r), mapAt(r) + COLUMNS * ROWS);
  const squares = (n: number) => {
    const all: Place[] = [];
    map.forEach((one, i) => {
      if (one === n) all.push({ x: (i % COLUMNS) * 16 + 8, y: Math.floor(i / COLUMNS) * 16 + 8 });
    });
    return all;
  };
  const kinds = (n: number) => things(r).flatMap((t) => (t.kind === n && !(r[t.at + 6] & 0x80) ? [{ x: t.x + 8, y: t.y + 8 }] : []));
  switch (kind) {
    case 0:
      return { words: "Goal: take one human to the mark and wait there.", marks: squares(GOAL_SQUARE) };
    case 1:
      return {
        words: "Goal: walk to the trapped human.",
        marks: humans(r).flatMap((one) => (one.doing === DOING.trapped ? [{ x: one.x + 8, y: one.y + 12 }] : [])),
      };
    case 2: {
      const name = what === THING.spear ? "spear" : what === THING.torch ? "torch" : what === THING.wheel ? "wheel" : "rope";
      return { words: `Goal: pick up the ${name}.`, marks: kinds(what) };
    }
    case 3:
      return { words: "Goal: get on the pet's back.", marks: kinds(THING.pet) };
    case 4:
      return { words: "Goal: get rid of every dinosaur that walks.", marks: beasts(r) };
    case 5:
      return { words: what === 0xc1 ? "Goal: reach the queen." : "Goal: reach the idol.", marks: squares(what) };
  }
  return { words: "", marks: [] };
}
function beasts(r: Uint8Array): Place[] {
  return Array.from({ length: Math.min(2, u16(r, BEASTS)) }, (_, i) => BEASTS + 2 + i * 16)
    .filter((a) => u16(r, a + 4) !== 5)
    .map((a) => ({ x: s16(r, a + 6) + 16, y: s16(r, a + 8) + BEAST_DOWN + 12 }));
}
/** Plates that open a door, one place each, and how many people they want at once; none where the level has no door to open. */
export function plates(r: Uint8Array): { needs: number; places: Place[] } {
  const all: Place[] = [];
  if (things(r).some((t) => t.kind === THING.door)) {
    const map = mapAt(r);
    for (let i = 0; i < COLUMNS * ROWS; i++)
      if (r[map + i] === PLATE && r[map + i - 1] !== PLATE) all.push({ x: (i % COLUMNS) * 16 + 8, y: Math.floor(i / COLUMNS) * 16 + 8 });
  }
  return { needs: r[PLATE_NEEDS], places: all };
}

export interface Figures {
  minutes: number;
  seconds: number;
  /** People who can be played now (the witch doctor apart, as in the game's own count), how many the level asks for, and how many of the tribe wait to take a place. */
  here: number;
  needed: number;
  waiting: number;
}
export function counts(r: Uint8Array): Figures {
  // The game keeps the place of each figure's picture: eight for 0, sixteen for 1.
  const digit = (a: number) => Math.max(0, Math.min(9, (r[a] >> 3) - 1));
  return {
    minutes: digit(CLOCK),
    seconds: digit(CLOCK + 10) * 10 + digit(CLOCK + 20),
    here: humans(r).filter((one) => one.doing !== DOING.trapped && !isDoctor(r, one.at)).length,
    needed: r[NEEDED],
    waiting: digit(RESERVE) * 10 + digit(RESERVE + 10),
  };
}

/** The part of the level the picture shows with widescreen, by work RAM: the panel's frame needs it, and only the running game knows. */
export const shownPart = new WeakMap<Uint8Array, { left: number; width: number }>();
