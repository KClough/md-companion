// X-Men 2: Clone Wars: what lies in the part of the stage being played, for the map's marks, and the
// guardians on the screen with the strength they have left. Pure; reads work RAM and the cartridge.
//
// When a part is loaded the game lists everything placed in it in work RAM (g_SpawnRecs, 14 bytes
// each): the class it is (the address of the class's descriptor in the cartridge, which names it), a
// byte with bit 0 while it waits off the screen and bit 1 while it is about, its place, and the
// address of its 16 bytes in the cartridge, whose words from +6 are the class's own settings. A
// pick-up that has been taken has neither bit. Names from the public disassembly (xmen2disasm); each
// kind used here was tried on the running game or read in the routine named beside it.

import { s16, u16, u32 } from "../shared/bytes.ts";
import { RAM, xmenView } from "./status.ts";

const A5 = (off: number) => (0x200 - off) & 0xffff;
const AT = {
  things: A5(0x38dc),
  count: A5(0x38d8),
  /** Segments: 20 bytes each, bit 7 of the first in use, then the kind, the ends from +8. */
  segments: A5(0x33d2),
  lastSegment: A5(0x3474),
  /** Pointers to the live objects, and where the camera stands. */
  objects: A5(0x34a6),
  slots: A5(0x13f2),
  cameraX: A5(0x348e),
  cameraY: A5(0x3490),
  /** The factory: a word for each control panel's number, bit 0 once it is broken. */
  panels: A5(0x3bfa),
};
const THING = 14;
const SEGMENT = 20;
/** A segment that ends the part when it is touched. */
const WAY_OUT = 0x12;

export type MarkKind = "way" | "health" | "panel" | "door" | "switch" | "lift" | "gate" | "arrival";
export interface Mark {
  kind: MarkKind;
  /** What stands in the mark: a letter shared by things that belong together, or the health it gives. */
  sign: string;
  x: number;
  y: number;
}

/** Classes by their descriptor's address. */
const HEALTH: Record<number, string> = { 0x117ca2: "1", 0x117dae: "3", 0x117eb8: "9" };
const PANEL = 0x0de48e;
const DOOR = 0x0de9a0;
const SWITCH = 0x107a3e;
const LIFT = 0x1072e8;
const TELEPORTER = 0x085380;
const RECEIVER = 0x085300;
/** Where a part without a way-out segment ends: its guardian, or the door that must be broken. */
const ENDS = new Set([
  0x011938, // the big Acolyte, at the end of the inner shell
  0x037a18, // the far end of the throne room, where Magneto is caught
  0x05d03a, // Tusk, at the top of Bani Maza
  0x0ac3b2, // the perimeter's door
]);
const LETTERS = "ABCDEFGHIJKLMNOP";

/** Everything worth a mark in the part being played, each still there or still to be done. */
export function marks(ram: Uint8Array, rom: Uint8Array): Mark[] {
  if (!xmenView(ram).on) return [];
  const out: Mark[] = [];
  const list = u32(ram, AT.things);
  const count = u16(ram, AT.count);
  if (list >>> 16 !== 0xff || count > 400) return out;
  const flags = u32(ram, AT.panels);
  /** The letter of a number that several things share, in the order the part lists them. */
  const letters = new Map<number, string>();
  const letter = (n: number) => {
    if (!letters.has(n)) letters.set(n, LETTERS[letters.size % LETTERS.length]!);
    return letters.get(n)!;
  };
  const all = [];
  for (let i = 0; i < count; i++) {
    const at = (list & 0xffff) + i * THING;
    if (at + THING > ram.length) break;
    const from = u32(ram, at + 10);
    if (from + 16 > rom.length) continue;
    const word = (n: number) => u16(rom, from + n);
    all.push({ kind: u32(ram, at), there: (ram[at + 4]! & 3) !== 0, x: s16(ram, at + 6), y: s16(ram, at + 8), word });
  }
  // The places a switch or a teleporter works on are only told where there is one for them.
  const moved = new Set(all.filter((t) => t.kind === SWITCH).map((t) => t.word(8)));
  for (const t of all) {
    const { kind, x, y } = t;
    const give = HEALTH[kind];
    if (give) {
      if (t.there) out.push({ kind: "health", sign: give, x, y });
    } else if (kind === PANEL) {
      const n = t.word(6);
      const broken = flags >>> 16 === 0xff && u16(ram, (flags & 0xffff) + n * 2) & 1;
      const sign = letter(n);
      if (!broken) out.push({ kind: "panel", sign, x, y });
    } else if (kind === DOOR) out.push({ kind: "door", sign: letter(t.word(6)), x, y });
    else if (kind === SWITCH) out.push({ kind: "switch", sign: letter(t.word(8)), x, y });
    else if (kind === LIFT) {
      if (moved.has(t.word(6))) out.push({ kind: "lift", sign: letter(t.word(6)), x, y });
    } else if (kind === TELEPORTER) out.push({ kind: "gate", sign: letter(t.word(6)), x, y });
    // A receiver's own place is where the hero is put, so it is its mark's too.
    else if (kind === RECEIVER) out.push({ kind: "arrival", sign: letter(t.word(6)), x, y });
    else if (ENDS.has(kind) && t.there) out.push({ kind: "way", sign: ">", x, y });
  }
  for (let i = 0, last = u16(ram, AT.lastSegment); i <= last && i < 250; i++) {
    const at = AT.segments + i * SEGMENT;
    if (!(ram[at]! & 0x80) || ram[at + 1] !== WAY_OUT) continue;
    const mid = (a: number) => (s16(ram, at + a) + s16(ram, at + a + 4)) >> 1;
    out.push({ kind: "way", sign: ">", x: mid(8), y: mid(10) });
  }
  return out;
}

export interface Guardian {
  name: string;
  /** Strength left and at the start, in the same points as a blow's harm. */
  left: number;
  all: number;
}
/** The guardians: the word at +$68 is their strength (each class's Init sets it and its TakeDamage lowers it). */
const GUARDIANS: Record<number, [name: string, all: number, beaten?: number]> = {
  0x02deb4: ["Exodus", 30],
  // Held at ten until he is caught (MagnetoBoss_TakeDamage).
  0x035b5c: ["Magneto", 50, 10],
  0x05d03a: ["Tusk", 30],
  0x04cda4: ["Apocalypse", 60],
  0x011938: ["Big Acolyte", 24],
  0x111162: ["Deathbird", 12],
  0x088d6e: ["Brood boss", 24],
  0x123684: ["Phalanx giant", 50],
  0x0b7c3a: ["Flying guardian", 8],
  0x099d1e: ["Clone of Beast", 32],
  0x099dd2: ["Clone of Cyclops", 32],
  0x099e64: ["Clone of Gambit", 32],
  0x099ef6: ["Clone of Magneto", 32],
  0x099f88: ["Clone of Nightcrawler", 32],
  0x09a020: ["Clone of Psylocke", 32],
  0x09a0b4: ["Clone of Wolverine", 32],
};
const CORE = 0x0ebe7e;
const OBJECTS = 100;

/** Those on the console's screen or just beside it, with strength left. */
export function guardians(ram: Uint8Array): Guardian[] {
  const out: Guardian[] = [];
  const table = u32(ram, AT.objects);
  if (!xmenView(ram).on || table >>> 16 !== 0xff) return out;
  const count = Math.min(OBJECTS, u16(ram, AT.slots));
  const [left, top] = [s16(ram, AT.cameraX), s16(ram, AT.cameraY)];
  for (let i = 1; i < count; i++) {
    const to = u32(ram, (table & 0xffff) + i * 4);
    const at = to & 0xffff;
    if (to >>> 16 !== 0xff || at + 0xa0 > ram.length || at === RAM.player1) continue;
    const kind = u32(ram, at);
    const known = GUARDIANS[kind];
    if ((!known && kind !== CORE) || !(ram[at + 4]! & 0x80)) continue;
    const [x, y] = [s16(ram, at + 9), s16(ram, at + 13)];
    if (x < left - 64 || x > left + 384 || y < top - 64 || y > top + 320) continue;
    if (kind === CORE) {
      // Eight shields round the core, one byte each, set once it is broken.
      const whole = ram.subarray(at + 0x92, at + 0x9a).filter((b) => !b).length;
      if (whole) out.push({ name: "Core shields", left: whole, all: 8 });
    } else if (known) {
      const [name, all, beaten = 0] = known;
      const now = s16(ram, at + 0x68) - beaten;
      if (now > 0 && now <= all) out.push({ name, left: now, all: all - beaten });
    }
  }
  return out;
}

/** What has to be done to get on, a sentence or two for each part. */
export const GOALS: Record<string, string> = {
  Siberia: "Go right to the end and break the block in front of the way out.",
  "Sentinel factory, outside 1": "Three blows break a panel. Its sparks run to its door and open it for a moment: keep out of their way.",
  "Sentinel factory, outside 2": "Three blows break a panel. Its sparks run to its door and open it for a moment: keep out of their way.",
  "Sentinel factory, coolant core": "Break all eight shields of the core.",
  "Sentinel factory, escape": "Reach the way out before the count under your hero runs out.",
  "Avalon, inner shell": "The big Acolyte waits at the end.",
  "Avalon, falling room": "The way is down.",
  "Avalon, Exodus": "Beat Exodus.",
  "Avalon, throne room": "Wear Magneto down. He is caught at the far end, to the right.",
  "Bani Maza, outside": "Climb to Tusk and beat him.",
  "Bani Maza, moving blocks": "Doors in the way give in to blows.",
  "Bani Maza, Apocalypse": "Beat Apocalypse.",
  "Savage Land, perimeter 1": "Blows break the door at the end, piece by piece.",
  "Savage Land, perimeter 2": "Blows break the door at the end, piece by piece.",
  "Savage Land, chamber": "Beat what waits here.",
  "Space, maintenance shaft": "Hit a switch and the lifts of its letter move.",
  "Space, elevator": "Beat Deathbird.",
  "Clone factory, corridor": "A teleporter takes you to the place of its letter.",
  "Clone factory, Brood boss": "Seven clones and the Brood boss are in this part.",
};
