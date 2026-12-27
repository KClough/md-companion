// Rocket Knight Adventures: what the cartridges and work RAM say about the stage, the finds, Sparkster and the
// guardians, and the spare buttons. Pure; the game's memory is only read.
//
// The three releases share work RAM, the tables of things and every figure of harm and strength; only the places of
// code and tables differ (`RELEASES`). What differs for the player is the list of difficulties: the same four steps
// under other names, of which Europe and Japan offer two.
import type { Sticks } from "../../machine/src/game.ts";
import { buttonMask, type Genesis } from "../../machine/src/genesis.ts";
import { s16, word } from "./map.ts";

export interface Release {
  /** The routine that writes the sprite list, and the one that draws the next column. */
  builder: number;
  column: number;
  /** The pictures of things, and the table of what stands in each area. */
  shapes: number;
  things: number;
  /** The four steps of difficulty as the menu calls them, and how many of them it offers. */
  steps: readonly string[];
  offered: number;
  /** The easiest step ends the story before the last fight. */
  short: boolean;
  name: "European" | "US" | "Japanese";
}
export const RELEASES: readonly Release[] = [
  {
    name: "European",
    builder: 0x1fee,
    column: 0x2dbc,
    shapes: 0x0bafc6,
    things: 0x86be,
    steps: ["Easy", "Hard", "Very hard", "Crazy hard"],
    offered: 2,
    short: true,
  },
  {
    name: "US",
    builder: 0x1fea,
    column: 0x2db8,
    shapes: 0x0bafc6,
    things: 0x8662,
    steps: ["Children", "Easy", "Normal", "Hard"],
    offered: 4,
    short: true,
  },
  {
    name: "Japanese",
    builder: 0x2038,
    column: 0x2e06,
    shapes: 0x0ba852,
    things: 0x87ea,
    steps: ["Normal", "Hard", "Very hard", "Crazy hard"],
    offered: 2,
    short: false,
  },
];

const w16 = (b: Uint8Array, at: number): number => (b[at] << 8) | b[at + 1];
const w32 = (b: Uint8Array, at: number): number => ((w16(b, at) << 16) | w16(b, at + 2)) >>> 0;

/** The release whose code stands in this cartridge, or null: another copy keeps the console's picture and no pages. */
export const releaseOf = (rom: Uint8Array): Release | null =>
  RELEASES.find(
    (r) =>
      w16(rom, r.builder) === 0x47f9 &&
      w32(rom, r.builder + 2) === r.shapes &&
      w16(rom, r.column) === 0x2078 &&
      w16(rom, r.column + 2) === 0xb1fa,
  ) ?? null;

// ---- the stages, part by part --------------------------------------------------------------------------------------

type Box = readonly [left: number, top: number, right: number, bottom: number];
interface Part {
  stage: number;
  part: number;
  boxes: readonly Box[];
}
const part = (stage: number, n: number, ...boxes: Box[]): Part => ({ stage, part: n, boxes });
/**
 * The land of each area ($FFFB12) inside the plan it shares with others, in pixels. The rest of a plan belongs to other
 * areas, whose tiles are not in video memory. The flights, some guardians and the story have no plan and no entry.
 */
const CART = part(2, 3, [0, 0, 8192, 512]);
const CART_ON = part(2, 4, [0, 0, 5632, 512]);
const LAKE = part(2, 1, [0, 0, 6400, 512]);
const SHIP = part(4, 2, [0, 192, 4096, 832]);
export const PARTS: Readonly<Record<number, Part>> = {
  1: part(1, 1, [0, 0, 8192, 256]),
  2: part(1, 2, [0, 256, 2048, 736]),
  3: part(1, 3, [0, 768, 768, 1280], [0, 1536, 2048, 2048]),
  11: part(1, 4, [1024, 0, 2048, 1024]),
  5: LAKE,
  37: LAKE,
  6: part(2, 2, [0, 0, 1024, 1024]),
  7: CART,
  8: CART,
  9: CART_ON,
  10: CART_ON,
  40: part(3, 1, [0, 512, 3776, 768]),
  41: part(3, 2, [0, 0, 4096, 256], [3456, 256, 4096, 1024]),
  42: part(3, 3, [0, 256, 3456, 512]),
  13: part(4, 1, [8192, 0, 8960, 256]),
  12: SHIP,
  36: SHIP,
  14: part(4, 3, [8960, 0, 11520, 256]),
  24: part(5, 2, [0, 3584, 1024, 4096]),
  16: part(5, 3, [0, 0, 1024, 256]),
  17: part(5, 4, [704, 256, 1024, 2528]),
  18: part(5, 5, [0, 2528, 1024, 3072]),
  19: part(5, 6, [32, 256, 352, 2528]),
  20: part(5, 7, [0, 0, 4032, 512]),
  21: part(5, 8, [4096, 0, 8192, 512]),
  27: part(7, 1, [0, 0, 1024, 256]),
  28: part(7, 2, [0, 256, 2048, 512]),
  29: part(7, 3, [1504, 512, 2048, 1024]),
  30: part(7, 4, [0, 512, 1280, 768]),
  31: part(7, 5, [2048, 0, 3072, 1024]),
  33: part(7, 7, [3584, 0, 4096, 1024]),
};

const MODE = 0xb002;
const AREA = 0xfb12;
const HERO = 0xc000;
const CAMERA_X = 0xb1d2;
const CAMERA_Y = 0xb1d6;
const HEALTH = HERO + 0x40;
const CHARGE = HERO + 0x5c;
const SCORE = 0xfb04;
const NEXT_LIFE = 0xfb08;
const LIVES = 0xfb0c;
const DIFFICULTY = 0xfb16;
const CREDITS = 0xfb1a;
/** The points of one crystal, and the full charge and health the game stops at. */
export const CRYSTAL = 500;
export const FULL = 63;

/** A stage is being played, not the title, the demo or the story. */
export const inGame = (ram: Uint8Array): boolean => word(ram, MODE) === 4 && word(ram, HERO) !== 0;

export interface Place {
  stage: number;
  part: number;
  left: number;
  top: number;
  width: number;
  height: number;
  /** The same for as long as the same land is played. */
  key: string;
}
export function place(ram: Uint8Array): Place | null {
  const p = inGame(ram) ? PARTS[word(ram, AREA)] : undefined;
  if (!p) return null;
  const left = Math.min(...p.boxes.map((b) => b[0]));
  const top = Math.min(...p.boxes.map((b) => b[1]));
  return {
    stage: p.stage,
    part: p.part,
    left,
    top,
    width: Math.max(...p.boxes.map((b) => b[2])) - left,
    height: Math.max(...p.boxes.map((b) => b[3])) - top,
    key: `${p.stage}-${p.part}`,
  };
}
/** Whether a pixel of the plan belongs to the part being played. */
export const belongs = (ram: Uint8Array, x: number, y: number): boolean =>
  PARTS[word(ram, AREA)]?.boxes.some((b) => x >= b[0] && x < b[2] && y >= b[1] && y < b[3]) ?? false;

// ---- what lies about ------------------------------------------------------------------------------------------------

export type Find = "life" | "apple" | "banana" | "crystal" | "way";
/** The doors and lifts that lead to the next part. */
const WAYS_ON = [0x38, 0x39, 0x3a, 0x62, 0x6f, 0x91, 0xa5, 0x165, 0x89, 0x8a, 0x8b, 0x8c, 0x8d, 0xb7, 0x111, 0x112, 0x114];
const KINDS: Readonly<Record<number, Find>> = {
  ...Object.fromEntries(WAYS_ON.map((kind) => [kind, "way" as const])),
  0x68: "life",
  0x17c: "life",
  0x64: "apple",
  0x65: "banana",
  0x128: "banana",
  0x66: "crystal",
  0x67: "crystal",
};

/** A bit for every thing that has come into the picture; it is taken back when the thing is left behind untouched. */
const WOKEN = 0xb880;
const THINGS = 0xc100;
const THINGS_END = 0xe000;
const RECORD = 0x80;

export interface Thing {
  find: Find;
  x: number;
  y: number;
}
/**
 * What the area's table lists and is still there, in pixels of the plan. The table holds, for each square of 256 pixels,
 * where its list begins; a list has eight bytes a thing: across, down, kind, place in memory, number in the square.
 */
export function things(ram: Uint8Array, rom: Uint8Array, r: Release): Thing[] {
  const area = word(ram, AREA);
  const table = w32(rom, r.things + area * 4);
  const across = (word(ram, 0xb1e4) + 32) >> 8;
  const squares = Math.min(64, across * ((word(ram, 0xb1e6) + 32) >> 8));
  if (table === 0 || table > rom.length - 256 || across < 1) return [];
  // The things awake in memory, by square and number.
  const awake = new Set<number>();
  for (let a = THINGS; a < THINGS_END; a += RECORD)
    if (word(ram, a) !== 0 && (ram[a + 0x27] & 8) !== 0) awake.add(((word(ram, a + 0x32) - WOKEN) >> 2) * 32 + (word(ram, a + 0x34) & 31));
  const out: Thing[] = [];
  for (let square = 0; square < squares; square++) {
    const from = table + w16(rom, table + square * 2);
    const to = table + w16(rom, table + square * 2 + 2);
    for (let at = from; at < to && at + 8 <= rom.length; at += 8) {
      const [x, y, find] = [w16(rom, at), w16(rom, at + 2), KINDS[w16(rom, at + 4)]];
      if (!find || !belongs(ram, x, y)) continue;
      const number = rom[at + 7] & 31;
      const bits = WOKEN + square * 4;
      const woken = (((word(ram, bits) << 16) | word(ram, bits + 2)) >>> number) & 1;
      if (find !== "way" && woken && !awake.has(square * 32 + number)) continue;
      out.push({ find, x, y });
    }
  }
  return out;
}

// ---- Sparkster --------------------------------------------------------------------------------------------------------

/** Two decimal digits a byte. */
function bcd(ram: Uint8Array, at: number, bytes: number): number {
  let n = 0;
  for (let i = 0; i < bytes; i++) n = n * 100 + (ram[at + i] >> 4) * 10 + (ram[at + i] & 15);
  return n;
}

export interface Hero {
  /** What is left of 64; a heart of the bar is 8. */
  health: number;
  /** 0 to 63; from 59 on the rocket goes when the button is let go. */
  charge: number;
  lives: number;
  credits: number;
  score: number;
  nextLife: number;
  difficulty: number;
  /** The console's buttons the options menu gave the sword and the jump. */
  sword: Given;
  jump: Given;
}
export type Given = "A" | "B" | "C";
/** What the options menu gave the console's A, B and C: bit 6 is the sword, bit 4 the jump. */
const GIVEN = 0xb07b;
const given = (ram: Uint8Array, bit: number, usual: Given): Given =>
  (["A", "B", "C"] as const).find((_, i) => ram[GIVEN + i] & bit) ?? usual;
const swordOf = (ram: Uint8Array): Given => given(ram, 0x40, "A");
export function hero(ram: Uint8Array): Hero {
  return {
    health: s16(word(ram, HEALTH)) < 0 ? 0 : Math.min(64, word(ram, HEALTH) + 1),
    charge: Math.min(FULL, word(ram, CHARGE)),
    lives: bcd(ram, LIVES + 1, 1),
    credits: word(ram, CREDITS),
    score: bcd(ram, SCORE, 4),
    nextLife: bcd(ram, NEXT_LIFE, 4),
    difficulty: word(ram, DIFFICULTY) & 3,
    sword: swordOf(ram),
    jump: given(ram, 0x10, "B"),
  };
}
/** Hits of the usual strength (16, two hearts) that end a life, by difficulty: the game takes 1, 1 and 1½ times that, and everything on the hardest. */
export const hitsLeft = (health: number, difficulty: number): number =>
  difficulty === 3 ? 1 : Math.ceil(health / (difficulty === 2 ? 24 : 16));
export const position = (ram: Uint8Array) => ({
  x: s16(word(ram, HERO + 6)),
  y: s16(word(ram, HERO + 10)),
  screenX: s16(word(ram, CAMERA_X)),
  screenY: s16(word(ram, CAMERA_Y)),
});

// ---- guardians ----------------------------------------------------------------------------------------------------------

/** What one blow takes from a guardian, close up or far off. The guardian cannot be hurt again until it has recovered. */
export const HARM = { sword: 12, rocket: 32, spin: 1 };
/** Weaker than this is an ordinary enemy; stronger than the most any guardian has is a mark for "cannot be hurt". */
const LEAST = 24;
const MOST = 0x0a00;
/** The fish of the lava keeps its strength in the body while its mouth is shut. */
const FISH = 0x105;
const MOUTH = 0x108;

export interface Foe {
  /** Its place in memory, so that the same one is known again. */
  at: number;
  kind: number;
  left: number;
  /** It can be hurt just now. */
  open: boolean;
}
/** Everything with a guardian's strength that is awake. */
export function foes(ram: Uint8Array): Foe[] {
  const out: Foe[] = [];
  let body = 0;
  let mouth = 0;
  for (let at = THINGS; at < THINGS_END; at += RECORD) {
    const kind = word(ram, at);
    if (kind === 0) continue;
    const open = (ram[at + 0x27] & 0x40) !== 0;
    const left = s16(word(ram, at + 0x40));
    if (kind === FISH) body = s16(word(ram, at + 0x56));
    else if (kind === MOUTH) mouth = open ? left : 0;
    else if (left > 0 && left <= MOST) out.push({ at, kind, left, open });
  }
  if (body > 0 && body <= MOST) out.unshift({ at: THINGS, kind: FISH, left: mouth > 0 ? mouth : body, open: mouth > 0 });
  return out;
}

export interface Guardian {
  id: number;
  kind: number;
  left: number;
  full: number;
  open: boolean;
  /** What the last blow took, or 0 before the first. */
  blow: number;
}
interface Seen extends Guardian {
  opened: boolean;
  falling: number;
  fell: number;
}
/** Follows the guardians from one look at the memory to the next: their full strength and what each blow took. */
export class Watcher {
  private seen = new Map<number, Seen>();
  private area = -1;
  private last = 0;

  look(ram: Uint8Array, frame: number): Guardian[] {
    const area = word(ram, AREA);
    if (area !== this.area || frame < this.last || frame > this.last + 120 || !inGame(ram)) this.seen.clear();
    this.area = area;
    this.last = frame;
    if (!inGame(ram)) return [];
    const now = foes(ram);
    for (const id of this.seen.keys()) if (!now.some((f) => f.at === id)) this.seen.delete(id);
    for (const f of now) {
      let s = this.seen.get(f.at);
      // Another thing in the same place, or strength given back: a new count.
      if (!s || s.kind !== f.kind || f.left > s.left) {
        if (f.left < LEAST) continue;
        s = { id: f.at, kind: f.kind, left: f.left, full: f.left, open: f.open, blow: 0, opened: false, falling: 0, fell: 0 };
        this.seen.set(f.at, s);
      }
      if (f.left < s.left) {
        // A blow may touch for several frames: all it takes in one go is one blow.
        s.falling = frame - s.fell <= ONE_BLOW ? s.falling + s.left - f.left : s.left - f.left;
        s.fell = frame;
        s.blow = s.falling;
      }
      s.left = f.left;
      s.open = f.open;
      s.opened ||= f.open;
    }
    return [...this.seen.values()]
      .filter((s) => s.opened || s.kind === FISH)
      .sort((a, b) => b.full - a.full)
      .slice(0, 3)
      .map(({ id, kind, left, full, open, blow }) => ({ id, kind, left, full, open, blow }));
  }
}
const ONE_BLOW = 14;

/** The guardians whose weak place was looked at in the running game; the others are "Guardian". */
export const GUARDIANS: Readonly<Record<number, { name: string; how: string }>> = {
  0x20: { name: "The pigs' car", how: "Hit the pigs in the back of the car, not its front." },
  0x5a: { name: "Lake machine", how: "Only the red light in its middle counts." },
  0x5b: { name: "Chain worm", how: "Only the head counts. The rest of the chain takes nothing." },
  0x5d: { name: "Flying pig head", how: "Hit its face from below or beside. The blades take nothing." },
  [FISH]: { name: "Lava fish", how: "Only inside its open mouth, when it rises. Keep a charge ready for that." },
  0xac: { name: "Pig armour", how: "Only the red core in its belly, bared when it crouches. The rest takes nothing." },
  0x132: { name: "Ship's gun", how: "Each gun has its own strength. Finish one before the next." },
};

// ---- the spare buttons ------------------------------------------------------------------------------------------------------

const [UP, DOWN, LEFT, RIGHT, X] = ["Up", "Down", "Left", "Right", "X"].map((b) => buttonMask(b));
const WAYS = UP | DOWN | LEFT | RIGHT;
const SWORDS = buttonMask("A+B+C");
const EIGHT = [UP, UP | RIGHT, RIGHT, DOWN | RIGHT, DOWN, DOWN | LEFT, LEFT, UP | LEFT];
const PUSHED = 0.5;
/** The game lets the rocket go from here on. */
export const READY = 0x3b;

/** The way the right stick points, or 0. */
export function aimOf(sticks?: Sticks): number {
  if (!sticks || Math.hypot(sticks.rightX, sticks.rightY) < PUSHED) return 0;
  return EIGHT[(Math.round((Math.atan2(sticks.rightX, -sticks.rightY) * 4) / Math.PI) + 8) & 7];
}

/** Where X stands by itself: on the lower right shoulder, so that the charge is held there while the thumb jumps. */
export const SPARE_BUTTONS = { pad: { X: ["7"], panelNext: [""] }, keys: { X: ["KeyF"] } };

class Hands {
  private aim = 0;
  private go = 0;

  /**
   * X is the attack once more, for a finger that is not the jumping thumb. The right stick pushed holds the attack, and
   * let go it starts the rocket the way it pointed; the left stick and the jump stay the player's own meanwhile.
   */
  give(ram: Uint8Array, mask: number, sticks?: Sticks): number {
    const own = mask & ~X;
    const attack = buttonMask(swordOf(ram));
    const held = mask & X ? own | attack : own;
    if (!inGame(ram)) {
      this.aim = this.go = 0;
      return held;
    }
    const aim = aimOf(sticks);
    if (aim) {
      this.aim = aim;
      this.go = 0;
      return held | attack;
    }
    if (this.aim && !this.go) this.go = word(ram, CHARGE) >= READY ? 3 : 0;
    if (!this.go) {
      this.aim = 0;
      return held;
    }
    // The button is seen let go with the direction held, for as long as a slow frame may take to read it.
    const out = (own & ~(WAYS | SWORDS)) | this.aim;
    if (--this.go === 0) this.aim = 0;
    return out;
  }
}
const hands = new WeakMap<Uint8Array, Hands>();

export function mapButtons(machine: Genesis, mask: number, sticks?: Sticks): number {
  if (!releaseOf(machine.rom)) return mask & ~X;
  let own = hands.get(machine.ram);
  if (!own) hands.set(machine.ram, (own = new Hands()));
  return own.give(machine.ram, mask, sticks);
}
