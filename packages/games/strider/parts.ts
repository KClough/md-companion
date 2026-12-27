// Strider's stages part by part, and what stands in them: which stretch of the game's own map is the
// part being played, where the next part begins, the things lying about, the guardians and their
// strength, the sword and the robots. Pure; everything is read from work RAM or the cartridge.
//
// How the game keeps it (its own code read, then tried on the running game):
//   A stage is one grid of 256-pixel sections (wideview.ts), but only the sections of the part being
//   played are in memory: two banks, the lower at $FF0000 and the upper at $FF3000, are filled again
//   as the player goes on, so the same section number shows other land in another part. `PARTS` says for
//   each part (stage $FFFC0A, part $FFFC26) which stretches belong to it and what the banks hold
//   then: a sum over the first sections of each. A bank with other land in it is left blank.
//   The stretches come from the limits the game sets its camera ($FFEA2A-$FFEA31) in the stage
//   scripts at $26500, $26CC2, $274CE, $278C6 and $27F90; the way on is where those scripts, or the
//   starting table at $23600, put the next part.
import { u16, u32 } from "../shared/bytes.ts";
import { BLOCK_TABLE, CAMERA_X, CAMERA_Y } from "./wideview.ts";

type Box = readonly [left: number, top: number, right: number, bottom: number];
interface Part {
  boxes: readonly Box[];
  /** What the lower and the upper bank hold in this part (`bankSum`); 0: the part draws nothing from it. */
  low: number;
  high: number;
  /** Where the next part begins, by its number. */
  on: readonly (readonly [part: number, x: number, y: number])[];
}
const part = (low: number, high: number, boxes: readonly Box[], on: Part["on"] = []): Part => ({ boxes, low, high, on });

export const PARTS: readonly Readonly<Record<number, Part>>[] = [
  {
    1: part(0x1d4a, 0x3f9b, [[0x480, 0x5e0, 0xd80, 0x700]], [[2, 0xc20, 0x620]]),
    2: part(
      0x5262,
      0x3f9b,
      [
        [0xc00, 0x3c0, 0x1300, 0x780],
        [0x1300, 0x500, 0x1400, 0x780],
      ],
      [[8, 0x1200, 0x720]],
    ),
    3: part(
      0x49be,
      0xfe21,
      [
        [0x1280, 0x240, 0x1980, 0x400],
        [0x1280, 0x400, 0x1600, 0x600],
      ],
      [[4, 0x1900, 0x3c0]],
    ),
    4: part(0x49be, 0, [[0x1600, 0x240, 0x1980, 0x400]], [[5, 0x1800, 0x3e0]]),
    5: part(0x5562, 0x65d3, [[0x1680, 0x400, 0x1940, 0x5f0]]),
    6: part(0x5562, 0x65d3, [[0x1680, 0x400, 0x1940, 0x5f0]], [[7, 0x1900, 0x590]]),
    7: part(0x3201, 0x27bb, [[0x18e0, 0x400, 0x1c20, 0x5f0]]),
    8: part(0x5262, 0xfe21, [[0x1100, 0x500, 0x1400, 0x780]], [[3, 0x12e0, 0x520]]),
  },
  {
    1: part(0xe326, 0x409f, [[0, 0x700, 0x600, 0x7e0]], [[2, 0x560, 0x790]]),
    2: part(0x412c, 0x409f, [[0x400, 0x400, 0x600, 0x7e0]], [[3, 0x540, 0x430]]),
    3: part(0x0430, 0x8220, [[0x300, 0x200, 0x600, 0x400]], [[4, 0x510, 0x220]]),
    4: part(
      0x0430,
      0x5080,
      [
        [0x4c8, 0x80, 0x600, 0x200],
        [0x600, 0x80, 0xd00, 0x7f0],
      ],
      [[5, 0xd00, 0x740]],
    ),
    5: part(0x5ea6, 0x5080, [[0xd44, 0x380, 0x1084, 0x7f0]], [[6, 0xfa0, 0x420]]),
    6: part(0x5ea6, 0x5080, [[0xd44, 0x200, 0x1084, 0x7f0]], [[7, 0xf00, 0x1f0]]),
    7: part(0x89b9, 0, [[0xd00, 0, 0x1240, 0x260]]),
  },
  {
    1: part(
      0xc804,
      0x5fa7,
      [
        [0, 0x380, 0x900, 0x740],
        [0x900, 0x400, 0xa00, 0x740],
      ],
      [[7, 0x4f0, 0x600]],
    ),
    2: part(0x1459, 0x7bab, [[0x800, 0x100, 0xb40, 0x510]], [[8, 0x9e0, 0x1e0]]),
    3: part(0x2415, 0xfa95, [[0xd00, 0x300, 0x1640, 0x440]], [[4, 0x1565, 0x430]]),
    4: part(0x16be, 0xfa95, [[0x13c0, 0x300, 0x17c0, 0x660]], [[5, 0x1573, 0x619]]),
    5: part(0x16be, 0xfa95, [[0x13c0, 0x5c0, 0x1b40, 0x7a0]], [[6, 0x1880, 0x640]]),
    6: part(0x16be, 0, [[0x1800, 0x500, 0x1c80, 0x780]]),
    7: part(0xc804, 0x5fa7, [[0x200, 0x4c0, 0xa00, 0x740]], [[2, 0x8c0, 0x4c0]]),
    8: part(0x2415, 0x7bab, [[0x980, 0x100, 0xe80, 0x480]], [[3, 0xd40, 0x3a0]]),
  },
  {
    1: part(0xc908, 0x49a6, [[0, 0x200, 0x840, 0x7f0]], [[2, 0x5fa, 0x5dc]]),
    2: part(0xc0b2, 0x49a6, [[0x400, 0x200, 0x840, 0x7f0]], [[6, 0x562, 0x3f0]]),
    3: part(0xc0b2, 0x49a6, [[0x780, 0x200, 0xc00, 0x700]], [[4, 0xbf0, 0x3e0]]),
    4: part(0, 0xd000, [[0xc00, 0x300, 0x1800, 0x600]], [[5, 0x1490, 0x520]]),
    5: part(0, 0xd000, [[0x1380, 0x300, 0x1800, 0x600]]),
    6: part(0xc0b2, 0x49a6, [[0x400, 0x200, 0xb80, 0x7f0]], [[3, 0x830, 0x2a0]]),
  },
  {
    1: part(0x80ab, 0xb080, [[0, 0x400, 0x700, 0x7f0]], [[8, 0x3f0, 0x5d0]]),
    2: part(
      0x4241,
      0xf000,
      [
        [0x700, 0, 0xf00, 0x500],
        [0x700, 0x500, 0xa00, 0x700],
      ],
      [
        [3, 0x84e, 0x21e],
        [4, 0xc27, 0x371],
      ],
    ),
    3: part(
      0x4241,
      0xf000,
      [
        [0x700, 0, 0xf00, 0x500],
        [0x700, 0x500, 0xa00, 0x700],
      ],
      [[2, 0x900, 0x240]],
    ),
    4: part(0xc7fb, 0xf000, [[0xa00, 0x200, 0xf00, 0x500]], [[5, 0xc80, 0x4c4]]),
    5: part(0xc7fb, 0xf000, [[0xa00, 0x200, 0xf00, 0x700]], [[6, 0xd20, 0x5a0]]),
    6: part(0xc7fb, 0xe660, [[0xb00, 0x500, 0x1600, 0x7f0]], [[7, 0x1260, 0x680]]),
    7: part(0x57eb, 0xe660, [[0x1200, 0x400, 0x1b00, 0x7f0]]),
    8: part(0x4241, 0xb080, [[0x340, 0x300, 0x940, 0x7f0]], [[2, 0x720, 0x420]]),
    9: part(0x57eb, 0xe660, [[0x1200, 0x400, 0x1b00, 0x7f0]], [[10, 0x1944, 0x560]]),
    10: part(0x57eb, 0, [[0x1780, 0x320, 0x1b00, 0x7f0]]),
  },
];

/** The ship of 2-7 moves by turns of its sections: three sums for the one bank. */
const MOVING = new Set([0x0ef9, 0x0199]);
/** The sum that tells what a section bank holds: its second and third section, or the upper bank's first two. */
export function bankSum(r: Uint8Array, upper: boolean): number {
  let sum = 0;
  for (let i = 0, at = upper ? 0x3000 : 0x200; i < 0x400; i += 2) sum = (Math.imul(sum, 31) + u16(r, at + i)) | 0;
  sum &= 0xffff;
  return MOVING.has(sum) ? 0x89b9 : sum;
}

export interface Place {
  stage: number;
  part: number;
  left: number;
  top: number;
  width: number;
  height: number;
  /** The same for as long as the same part of the same stage is played. */
  key: string;
}
/** The part being played as a rectangle of the stage, or null where the game names none (a story, the title). */
export function place(r: Uint8Array): Place | null {
  const stage = r[0xfc0a]! + 1;
  const number = r[0xfc26]!;
  const boxes = PARTS[stage - 1]?.[number]?.boxes;
  if (!boxes) return null;
  // Whole cells, so that no tile is cut.
  const left = Math.min(...boxes.map((b) => b[0])) & ~7;
  const top = Math.min(...boxes.map((b) => b[1])) & ~7;
  return {
    stage,
    part: number,
    left,
    top,
    width: (Math.max(...boxes.map((b) => b[2])) - left + 7) & ~7,
    height: (Math.max(...boxes.map((b) => b[3])) - top + 7) & ~7,
    key: [stage, number, u32(r, BLOCK_TABLE)].join(":"),
  };
}

/** Which banks hold this part's land: 1 the lower, 2 the upper, 3 both. */
export function banksReady(r: Uint8Array): number {
  const p = PARTS[r[0xfc0a]!]?.[r[0xfc26]!];
  if (!p) return 0;
  return (p.low === 0 || p.low === bankSum(r, false) ? 1 : 0) | (p.high === 0 || p.high === bankSum(r, true) ? 2 : 0);
}

/** Whether the land at a place of the stage belongs to the part, given the banks that hold it. */
export function belongs(r: Uint8Array, x: number, y: number, banks: number): boolean {
  const p = PARTS[r[0xfc0a]!]?.[r[0xfc26]!];
  if (!p || x < 0 || y < 0 || !p.boxes.some((b) => x >= b[0] && x < b[2] && y >= b[1] && y < b[3])) return false;
  const section = r[0xeb00 + (y >> 8) * 32 + (x >> 8)]!;
  if ((section & 0x7f) === 0) return false;
  return section & 0x80 ? p.high !== 0 && (banks & 2) !== 0 : p.low !== 0 && (banks & 1) !== 0;
}

/** Art still on its way to the video chip: the list the game works through frame by frame. */
export const artWaits = (r: Uint8Array): boolean => u32(r, 0xe200) !== 0;

// ---- the things lying about -------------------------------------------------------------------

/** What a thing is, by the game's own number (the routine at $12F6E, each tried on the running game). */
export const THING = {
  sword: 0,
  health: 1,
  bar: 2,
  full: 3,
  robot: 4,
  life: 5,
  points400: 6,
  points200: 7,
  safe: 8,
  panther: 12,
  hawk: 13,
};
export interface Thing {
  kind: number;
  x: number;
  y: number;
  /** Nothing is seen there until the sword strikes the place. */
  hidden: boolean;
}
/** The frame of a closed capsule nobody sees; the seen one has $6DC. */
const UNSEEN = 0x6e8;
const THINGS = [0xb9a0, 0xbfe0] as const;
const GUARDS = [0xa6e0, 0xb040] as const;
const RECORD = 0x50;

/** The capsules and pick-ups of this part that are still there: records of type $1A in the game's list. */
export function things(r: Uint8Array): Thing[] {
  const out: Thing[] = [];
  for (let a = THINGS[0]; a < THINGS[1]; a += RECORD) {
    if (r[a] !== 1 || r[a + 0x17] !== 0x1a || r[a + 2]! >= 4) continue;
    const awake = r[a + 2] === 2;
    const raw = awake ? r[a + 0x3c]! : r[a + 6] ? r[a + 0x3c]! : r[a + 0x16]!;
    out.push({
      kind: !awake && raw >= 14 ? raw - 14 : raw,
      x: u16(r, a + 8),
      y: u16(r, a + 12),
      hidden: awake ? u16(r, a + 0x12) === UNSEEN : raw >= 14,
    });
  }
  return out;
}

// ---- guardians --------------------------------------------------------------------------------

export interface Guardian {
  id: "strongman" | "ouroboros" | "gorilla" | "kuniang" | "core" | "lago" | "master";
  /** Blows left and blows in all. */
  left: number;
  all: number;
  x: number;
  y: number;
}
/** Blows a fighter of the Kuniang team stands, less one, by the difficulty the game is at ($FFFC09). */
const KUNIANG_TABLE = 0x29efe;
/** The guardians awake on the screen, and what is left of them: the game counts the blows each has taken. */
export function guardians(r: Uint8Array, rom: Uint8Array): Guardian[] {
  const out: Guardian[] = [];
  const [cx, cy] = [u16(r, CAMERA_X[0]!), u16(r, CAMERA_Y[0]!)];
  const add = (id: Guardian["id"], a: number, taken: number, all: number) => {
    const [x, y] = [u16(r, a + 8), u16(r, a + 12)];
    // Some are drawn from a middle that lies off the picture: a little room round it.
    if (x < cx - 64 || x > cx + 384 || y < cy - 64 || y > cy + 288) return;
    if (all > 0 && taken < all) out.push({ id, left: all - taken, all, x, y });
  };
  for (let a = GUARDS[0]; a < GUARDS[1]; a += RECORD) {
    if (r[a] !== 1 || r[a + 2] !== 2) continue;
    const [type, sub, taken] = [r[a + 0x17]!, r[a + 6]!, r[a + 0x1e]!];
    if (type === 0x02 && sub === 5) add("strongman", a, r[a + 0x3d]!, 5);
    if (type === 0x06) add("gorilla", a, taken, 24);
    if (type === 0x20 && sub === 4) add("ouroboros", a, r[a + 0x40]!, r[0xf22e]!);
    if (type === 0x23) add("kuniang", a, taken, rom[KUNIANG_TABLE + (r[0xfc09]! & 15)]! + 1);
    if (type === 0x17 && sub === 0) add("lago", a, r[a + 0x39]!, r[0xf25e]!);
    if (type === 0x24 && sub === 2) add("master", a, taken, 24);
  }
  for (let a = THINGS[0]; a < THINGS[1]; a += RECORD)
    if (r[a] === 1 && r[a + 2] === 2 && r[a + 0x17] === 0x2a && r[a + 6] === 0) add("core", a, r[a + 0x1e]!, 25);
  return out;
}

// ---- Hiryu ------------------------------------------------------------------------------------

/** How far the sword reaches from the middle of Hiryu, in dots: the box of a blow at $3D50 and where it is put ($3D2C). */
export const REACH = { now: 96, long: 176 };
/** Blows the long sword lasts ($12F98), and the frames of the panther and of being safe ($13166, $130DC). */
export const LASTS = { blows: 100, panther: 1800, safe: 900 };

export function gear(r: Uint8Array) {
  const max = r[0xfc27]!;
  const bar = r.subarray(0xfc3e, 0xfc3e + max);
  const panther = u16(r, 0xfc50);
  return {
    max,
    // An empty slot is $80; a full one that a robot shares is $83, or $84 with the panther.
    health: bar.filter((n) => n > 0x80).length,
    /** Blows left of the long sword. */
    blows: u16(r, 0xfc3a),
    /** Seconds. */
    safe: Math.ceil(u16(r, 0xfc4c) / 60),
    panther: Math.ceil(panther / 60),
    robots: panther ? 0 : Math.min(2, r[0xfc3c]!),
    /** An extra life was picked up in this stage: the next capsule of the kind gives points. */
    lifeTaken: r[0xfc58] !== 0,
    /** The score that brings the next extra life. */
    nextLife: u16(r, 0xfd0a) * 10,
  };
}
export type Gear = ReturnType<typeof gear>;

export interface PowerUp {
  kind: number;
  name: string;
  gives: string;
  more: string;
  /** False when it gives only points as things stand. */
  good: boolean;
}
const POINTS = "Now only";
/** Every pick-up with what it changes as things stand now, by the game's own rules at $12E10 and $12F6E. */
export function powerUps(g: Gear, spare: number): PowerUp[] {
  const { health, max, robots, panther } = g;
  const full = health >= max;
  const points = (n: number) => ({ gives: POINTS, more: `${n} points`, good: false });
  const good = (gives: string, more: string) => ({ gives, more, good: true });
  const third = robots === 2 || panther > 0;
  // With one robot, the second comes only while more than one bar is left.
  const alone = robots === 1 && health <= 1;
  return [
    {
      kind: THING.sword,
      name: "Long sword",
      ...(g.blows ? points(400) : good(`Reach ${REACH.now} to ${REACH.long}`, `for ${LASTS.blows} blows`)),
    },
    {
      kind: THING.robot,
      name: "Robot",
      ...(third
        ? points(400)
        : alone
          ? { gives: "Now nothing:", more: "health too low", good: false }
          : good(`Robots ${robots} to ${robots + 1}`, "guards one bar")),
    },
    { kind: THING.health, name: "Health", ...(full ? points(200) : good(`Health ${health} to ${health + 1}`, "one bar")) },
    {
      kind: THING.panther,
      name: "Panther",
      ...(robots === 2 && !panther
        ? good("For 30 seconds", "then 2 robots")
        : { gives: panther ? POINTS : "Needs 2 robots,", more: panther ? "400 points" : "else 400 points", good: false }),
    },
    { kind: THING.full, name: "Full health", ...(full ? points(400) : good(`Health ${health} to ${max}`, "every bar")) },
    { kind: THING.hawk, name: "Hawk", ...good("Flies with you", "and 400 points") },
    { kind: THING.bar, name: "Longer bar", ...(max >= 5 ? points(200) : good(`Bars ${max} to ${max + 1}`, "5 at most")) },
    { kind: THING.safe, name: "Safe", ...good("No harm at all", "for 15 seconds") },
    { kind: THING.life, name: "Extra life", ...(g.lifeTaken ? points(400) : good(`Spare ${spare} to ${spare + 1}`, "one a stage")) },
    { kind: THING.points400, name: "Points", ...good("400 or 200", "as they come") },
  ];
}
export const thingName = (kind: number): string =>
  ({
    0: "Long sword",
    1: "Health",
    2: "Longer bar",
    3: "Full health",
    4: "Robot",
    5: "Extra life",
    6: "400 points",
    7: "200 points",
    8: "Safe",
    12: "Panther",
    13: "Hawk",
  })[kind] ?? "Points";

// ---- the game's own pictures of the pick-ups --------------------------------------------------

/** The pick-ups' frames ($A3666) and the list of them by number ($A3D26). */
const FRAMES = 0xa3666;
const FRAME_LIST = 0xa3d26;
const CLOSED = 0xec6;
export interface Picture {
  kind: number;
  width: number;
  height: number;
  /** Colours 0 (nothing) to 63. */
  dots: Uint8Array;
}
/** A pick-up as the game draws it once its capsule is open, from the tiles in video memory. */
export function picture(rom: Uint8Array, vram: Uint8Array, stage: number, kind: number): Picture | null {
  const first = FRAMES + u16(rom, FRAME_LIST + 2 * kind);
  let frame = 0;
  // Ten bytes a step, the frame last; the capsule comes first.
  for (let i = 0; i < 4 && !frame; i++) {
    const at = u16(rom, first + i * 10 + 8);
    if (at !== CLOSED && rom[FRAMES + at]! < 4) frame = FRAMES + at;
  }
  if (!frame) return null;
  const base = u16(rom, FRAMES + 2 + 4 * stage);
  const s8 = (n: number) => (n << 24) >> 24;
  const pieces = Array.from({ length: rom[frame]! + 1 }, (_, i) => {
    const at = frame + 2 + 5 * i;
    const size = rom[at + 1]!;
    return { y: s8(rom[at]!), x: s8(rom[at + 4]!), wide: ((size >> 2) & 3) + 1, high: (size & 3) + 1, tile: u16(rom, at + 2) + base };
  });
  const left = Math.min(...pieces.map((p) => p.x));
  const top = Math.min(...pieces.map((p) => p.y));
  const width = Math.max(...pieces.map((p) => p.x + p.wide * 8)) - left;
  const height = Math.max(...pieces.map((p) => p.y + p.high * 8)) - top;
  if (width > 64 || height > 64) return null;
  const dots = new Uint8Array(width * height);
  for (const p of pieces.reverse())
    for (let x = 0; x < p.wide * 8; x++)
      for (let y = 0; y < p.high * 8; y++) {
        const tile = (p.tile & 0x7ff) + (x >> 3) * p.high + (y >> 3);
        const two = vram[(tile * 32 + (y & 7) * 4 + ((x & 7) >> 1)) & 0xffff]!;
        const colour = x & 1 ? two & 15 : two >> 4;
        if (colour) dots[(p.y - top + y) * width + p.x - left + x] = ((p.tile >> 9) & 0x30) | colour;
      }
  return { kind, width, height, dots };
}
