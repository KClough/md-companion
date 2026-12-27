// Ecco: The Tides of Time's key and barrier glyphs, read so that the Map panel can remember the ones
// Ecco has met and show a barrier as opened when the game itself has opened it. Pure reads: nothing
// here writes the game's memory.
//
// Read from the game's routines and then watched in the running game (test/glyphs-route.test.ts):
//   The level's placed things. Each 128-pixel block has a list: the word table the long at $FFDCBC
//   points to holds, per block (blocks across at the word $FFAE52, count at the word $FFDCC4), an
//   offset into the data the long at $FFDCC0 points to, or a negative word for none. A list is a
//   count byte, then entries: a sort byte, a number byte (the thing's own bit in the made table), a
//   flags byte, a place byte (x and y inside the block in 8-pixel steps, a nibble each), and more
//   bytes by sort. The long at ROM $5CBA points to the table of sorts, $20 bytes each: +4 the
//   routine a record of that sort runs, +$C an entry's length, +$D its row in the made table.
//   Routine ROM $96380 walks the lists of blocks coming into range and ROM $95C64 makes a record.
//   Sort $13 is a key glyph and sort $14 a barrier glyph; they run the same routine (ROM $A6C4A)
//   and look alike on the picture. A record ($80 bytes, in the eight lists headed at $FFCFB4):
//   +$C its routine, +$12 its number, +$13 its sort, +$24 and +$28 its place, +$15 a countdown
//   while it rings from a song, +$7A not 0 once a barrier has been opened and sinks away.
//   The made table at $FFB014 ($20 bytes a row) has a bit per number: set while the thing is in
//   memory (ROM $92390), cleared when it is freed for being far away (ROM $923BC), and left set
//   when an opened barrier is freed (ROM $959C8 skips it), so the barrier is never made again. A
//   barrier whose bit is set and that has no record is therefore one the game has opened for good;
//   the table is cleared when the level starts again.
//   Ecco's record is at $FFA9D4. Bit 5 of its byte $41 ($FFAA15) is the key song: set when Ecco
//   touches a key glyph (ROM $9F19C), cleared when his song opens a barrier (ROM $8543A). A
//   barrier nearer than 70 pixels pushes Ecco back (ROM $A6DCC) through a short-lived record of
//   sort $FE running ROM $A6E24, which carries the barrier's number in +$12; the key's own
//   short-lived record (ROM $A6FDE or $A6F62) carries the key glyph's number the same way.
//   His air is the word at $FFAA18 (full $380) and his health the word at $FFAA16 (full $38).
//   When he dies the game fills both on one frame, where he is, and a little later begins the
//   level again (seen in the running game; the level byte stays as it is). Drowned, his health
//   goes from its last few points straight to full with no frame at 0; in other deaths it read 0
//   first, or passed below it (-3). So both words are read with their sign, and nothing is 0 or less.
//   Messages. One routine shows nearly every message (ROM $BBD6E). It takes the message's number from
//   the byte at $FFA9DF and the record that speaks from the long at $FFA9E0, does a few numbers'
//   own work with no text (0 to 3, $4A, $50), and from ROM $BBE2E on has a text to show: d3 its
//   number, a3 the speaker. The text is the long at ROM $6534 + 4 x number: plain letters ended
//   by 0, $0A a new line, $0D a new page, a mark at the start. Two messages have several parts,
//   one for each time they are heard, each ended by $0B: the routine searches the 16 pairs at
//   $FFD448 (a number, the times it was shown; ROM $BC070) and ROM $BB6D8 gives the part after
//   that many $0B, or the last. The "*" that opens a part is skipped (ROM $BB7AA); the font
//   (ROM $BACF2) draws letters and ! ' , - . : ? and leaves a blank for anything else, a "*"
//   further on included. A second routine (ROM $BC21A) shows two story messages, $25 and $4B, from
//   the same two addresses, table of hearings and part picker; from ROM $BC26C it has a text (d3).
//   Those two routines are the only callers of the one that draws a text (ROM $BB762).
//   A glyph speaks 40 frames after
//   Ecco's song reaches it (its ring, +$15), with the number its list entry gives (byte 4, record
//   +$71); key and barrier glyphs have number 0 and say nothing.
//   Where a game begins. The level byte at $FFA7D0 is 0 on the title and $08 in the bay where a
//   game is begun: the start-up code writes that $08 (ROM $86C62, the only place the cartridge
//   writes it as a constant), runs the bay, then tests for $FE, the password screen, and writes
//   $0E, the first level of a new game (ROM $86CD2). Seen in the running game: a new game goes
//   $08, $FF, $0E; a password goes $08, $FE, then the password's level; a death leaves the byte
//   as it is; the title left alone plays level $0A by itself without passing $08. So "the byte
//   was $08 and is now neither $08 nor 0" is taken for a game being begun.

import type { Genesis } from "../../machine/src/genesis.ts";
import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import { s16 as signedWord, u16 as word, u32 as long } from "../shared/bytes.ts";
import { TIDES_MAP } from "./map.ts";

export const KEY = 0x13;
export const BARRIER = 0x14;
/** The routine both glyph sorts run. */
const GLYPH_ROUTINE = 0xa6c4a;
/** The short-lived records that name a glyph: a barrier pushing Ecco back, a key just taken. */
const PUSH_ROUTINE = 0xa6e24;
const KEY_ROUTINES = [0xa6fde, 0xa6f62];
const EFFECT = 0xfe;

const SORTS = 0x5cba;
const SORT_BYTES = 0x20;
const BLOCK_TABLE = 0xdcbc;
const BLOCK_DATA = 0xdcc0;
const BLOCK_COUNT = 0xdcc4;
const BLOCKS_WIDE = 0xae52;
const MADE = 0xb014;
const LISTS = 0xcfb4;
const FIRST_RECORD = 0xb134;
const RECORD_BYTES = 0x80;
const RECORDS = 0x3c;
/** Ecco's flags byte, and its bits. */
export const ECCO_FLAGS = 0xaa15;
export const KEY_HELD = 0x20;
/** Ecco's air (a word; full is $380). */
const AIR = 0xaa18;
const HEALTH = 0xaa16;
/** The level byte, and its values on the title and in the bay where a game is begun. */
const LEVEL = 0xa7d0;
const TITLE = 0;
const START_BAY = 8;
/** Every playthrough name this game gives starts with this; the app's own names never do. */
export const OWN_PLAY = "tides-";
const newPlay = () =>
  OWN_PLAY +
  [0, 1]
    .map(() =>
      Math.floor(Math.random() * 36 ** 6)
        .toString(36)
        .padStart(6, "0"),
    )
    .join("");
const CAMERA_X = 0xad9c;
const CAMERA_Y = 0xad9e;

/** Words of the routines this reading leans on: another cartridge gets no marks at all. */
const EXPECT: [number, number][] = [
  [0x9f19c, 0x08ea],
  [0x9f19e, 0x0005],
  [0x8543a, 0x08aa],
  [0x8543c, 0x0005],
  [0x9ea56, 0x1568],
  [0x9eab6, 0x116a],
  [0x96380, 0x48e7],
  [0x923f2, 0x7201],
];

/** Where the talk routine has a text to show (d3 its number, a3 the record that speaks), and its table of texts. */
export const TALK = 0xbbe2e;
const MESSAGES = 0x6534;
/** The byte that ends a part of a message. */
const PART_END = 0x0b;
const TALK_WORDS: [number, number][] = [
  [0xbbe16, 0x41f9],
  [0xbbe18, 0x0000],
  [0xbbe1a, MESSAGES],
  [TALK, 0x0038],
  [TALK + 2, 0x0070],
];

/** Where the second talk routine has a text to show (d3 its number), and the words that say it is there. */
export const TALK_2 = 0xbc26c;
const TALK_2_WORDS: [number, number][] = [
  [0xbc21a, 0x48e7],
  [0xbc222, 0x1638],
  [0xbc224, 0xa9df],
  [TALK_2, 0x0038],
  [TALK_2 + 2, 0x0070],
];
/** The record that speaks, as both routines are given it. */
const SPEAKER = 0xa9e0;

/** The routine that picks a message's part, the test for the mark that opens it, and the search of the table of hearings. */
const PART_WORDS: [number, number][] = [
  [0xbb6d8, 0x48e7],
  [0xbb6da, 0x1c30],
  [0xbb70c, 0x0c12],
  [0xbb70e, 0x000b],
  [0xbb7aa, 0x0c10],
  [0xbb7ac, 0x002a],
  [0xbc070, 0x45f8],
  [0xbc072, 0xd448],
];
/** The game's table of messages heard: 16 pairs, a message's number and how many times it was shown. */
const HEARD = 0xd448;

/**
 * Which part of message `n` the game is about to show: as many parts on as it was heard before,
 * the last part at most. Null when the message has parts and the cartridge does not pick them
 * where that was read: nothing is said of it then.
 */
export function partShown(rom: Uint8Array, ram: Uint8Array, n: number): number | null {
  const parts = messageParts(rom, n);
  if (parts <= 1) return 0;
  if (!PART_WORDS.every(([at, value]) => word(rom, at) === value)) return null;
  let times = 0;
  for (let i = 0; i < 16; i++) {
    if (ram[HEARD + i * 2] !== n) continue;
    times = ram[HEARD + i * 2 + 1];
    break;
  }
  return Math.min(times, parts - 1);
}

/** True when the cartridge has the talk routine where it was read, as well as the rest. */
export function talks(rom: Uint8Array): boolean {
  return known(rom) && TALK_WORDS.every(([at, value]) => word(rom, at) === value);
}

/** True when the cartridge has the second talk routine too. */
export function talksTwice(rom: Uint8Array): boolean {
  return talks(rom) && TALK_2_WORDS.every(([at, value]) => word(rom, at) === value);
}

/** Where message `n`'s text starts in the cartridge, or -1 when it has none. */
function messageStart(rom: Uint8Array, n: number): number {
  if (!Number.isInteger(n) || n < 0 || n > 0xff || MESSAGES + n * 4 + 4 > rom.length) return -1;
  const at = long(rom, MESSAGES + n * 4);
  return at > 0 && at < rom.length && rom[at] !== 0 ? at : -1;
}

/** How many parts message `n` has, one for each time it is heard (byte $0B ends a part); 0 when it has no text. */
export function messageParts(rom: Uint8Array, n: number): number {
  const at = messageStart(rom, n);
  if (at < 0) return 0;
  let parts = 1;
  for (let i = 0; i < 2000 && rom[at + i]; i++) if (rom[at + i] === PART_END) parts++;
  return parts;
}

/** The letters and signs the game's message font draws (ROM $BACF2); for anything else it leaves a blank. */
const DRAWN = /[A-Za-z!',.:?-]/;

/**
 * One part of a message of the game's as pages of plain capitals (the game's font has no small
 * letters), read from the cartridge as the game shows it: `part` 0 at the first hearing, 1 at the
 * second and so on, the last part again when there are no more (ROM $BB6D8); the mark that opens
 * a part dropped, a blank for any other mark, lines joined. Null when the number has no text or
 * what is there is not text.
 */
export function messagePages(rom: Uint8Array, n: number, part = 0): string[] | null {
  let at = messageStart(rom, n);
  if (at < 0 || !Number.isInteger(part) || part < 0) return null;
  for (let i = at, found = 0; found < part && rom[i] && i < at + 2000; i++) {
    if (rom[i] !== PART_END) continue;
    found++;
    at = i + 1;
  }
  if (rom[at] === 0x2a) at++;
  const pages: string[] = [];
  let page = "";
  const end = () => {
    const words = page.replace(/\s+/g, " ").trim().toUpperCase();
    if (words) pages.push(words);
    page = "";
  };
  for (let i = 0; i < 800; i++) {
    const c = rom[at + i];
    if (c === undefined) return null;
    if (c === 0 || c === PART_END) {
      end();
      return pages.length ? pages : null;
    }
    if (c === 0x0d) end();
    else if (c === 0x0a || c === 0x09) page += " ";
    else if (c >= 0x20 && c < 0x7f) page += DRAWN.test(String.fromCharCode(c)) ? String.fromCharCode(c) : " ";
    else return null;
  }
  return null;
}

/** True when the cartridge has the routines read above, where they were read. */
export function known(rom: Uint8Array): boolean {
  if (rom.length < 0x100000) return false;
  for (const [at, value] of EXPECT) if (word(rom, at) !== value) return false;
  const sorts = long(rom, SORTS);
  if (sorts + 0x100 * SORT_BYTES > rom.length) return false;
  for (const sort of [KEY, BARRIER]) {
    const t = sorts + sort * SORT_BYTES;
    if (long(rom, t + 4) !== GLYPH_ROUTINE || rom[t + 0xc] !== 5) return false;
  }
  return true;
}

export interface Glyph {
  /** Its number in the level's lists (its bit in the made table). */
  id: number;
  kind: "key" | "barrier";
  /** Its place in the level, in pixels. */
  x: number;
  y: number;
}

/** Every key and barrier glyph the level in memory places, in the order of its lists. */
export function placedGlyphs(rom: Uint8Array, ram: Uint8Array): Glyph[] {
  const table = long(ram, BLOCK_TABLE);
  const data = long(ram, BLOCK_DATA);
  const count = word(ram, BLOCK_COUNT);
  const wide = word(ram, BLOCKS_WIDE);
  if (!table || !data || count === 0 || count > 0x4000 || wide === 0 || wide > 256) return [];
  const sorts = long(rom, SORTS);
  const byte = (at: number): number => (at >>> 24 === 0xff ? ram[at & 0xffff] : (rom[at & 0xffffff] ?? 0));
  const out: Glyph[] = [];
  for (let block = 0; block < count; block++) {
    const offset = (byte(table + block * 2) << 8) | byte(table + block * 2 + 1);
    if (offset & 0x8000) continue;
    let at = data + offset;
    const entries = byte(at++);
    if (entries > 64) return [];
    for (let k = 0; k < entries; k++) {
      const sort = byte(at);
      const length = rom[sorts + sort * SORT_BYTES + 0xc];
      if (!length) return [];
      if (sort === KEY || sort === BARRIER) {
        const place = byte(at + 3);
        out.push({
          id: byte(at + 1),
          kind: sort === KEY ? "key" : "barrier",
          x: (block % wide) * 128 + (place >> 4) * 8,
          y: Math.floor(block / wide) * 128 + (place & 15) * 8,
        });
      }
      at += length;
    }
  }
  return out;
}

interface Live {
  /** Glyph records in memory, by sort and number: the record's address. */
  glyphs: Map<number, number>;
  /** Numbers of the barriers pushing Ecco back, and of the key glyph just taken. */
  pushing: Set<number>;
  taken: Set<number>;
}

const slot = (kind: Glyph["kind"], id: number) => (kind === "key" ? 0x100 : 0) | id;

/** The glyph records and the short-lived records naming a glyph, from the eight lists. */
function live(ram: Uint8Array): Live {
  const out: Live = { glyphs: new Map(), pushing: new Set(), taken: new Set() };
  for (let list = 0; list < 8; list++) {
    let at = long(ram, LISTS + list * 4) & 0xffff;
    for (let n = 0; at && n < RECORDS; n++) {
      if (at < FIRST_RECORD || at >= FIRST_RECORD + RECORDS * RECORD_BYTES) break;
      const routine = long(ram, at + 0xc);
      const sort = ram[at + 0x13];
      const id = ram[at + 0x12];
      if (routine === GLYPH_ROUTINE && (sort === KEY || sort === BARRIER)) out.glyphs.set(slot(sort === KEY ? "key" : "barrier", id), at);
      else if (sort === EFFECT && routine === PUSH_ROUTINE) out.pushing.add(id);
      else if (sort === EFFECT && KEY_ROUTINES.includes(routine)) out.taken.add(id);
      at = long(ram, at) & 0xffff;
    }
  }
  return out;
}

/** The glyphs' row in the made table (the sorts' own byte in the ROM). */
function madeBit(rom: Uint8Array, ram: Uint8Array, id: number): boolean {
  const row = rom[long(rom, SORTS) + BARRIER * SORT_BYTES + 0xd];
  return ((ram[MADE + row * 0x20 + (id >> 3)] >> (id & 7)) & 1) === 1;
}

/** True when the game has opened this barrier: its record is sinking away, or it is gone with its made bit left set. */
export function opened(rom: Uint8Array, ram: Uint8Array, glyph: Glyph): boolean {
  if (glyph.kind !== "barrier") return false;
  const at = live(ram).glyphs.get(slot(glyph.kind, glyph.id));
  return at !== undefined ? ram[at + 0x7a] !== 0 : madeBit(rom, ram, glyph.id);
}

/** True while Ecco holds a key song. */
export function keyHeld(ram: Uint8Array): boolean {
  return (ram[ECCO_FLAGS] & KEY_HELD) !== 0;
}

const hexWord = (n: number) => (n & 0xffff).toString(16).padStart(4, "0");

/** One line per glyph for the event's data: number, kind (1 key, 2 barrier), x, y, opened. */
function pack(glyphs: Glyph[], open: (g: Glyph) => boolean): Uint8Array {
  const out = new Uint8Array(glyphs.length * 7);
  glyphs.forEach((g, i) => {
    out.set([g.id, g.kind === "key" ? 1 : 2, g.x >> 8, g.x & 255, g.y >> 8, g.y & 255, open(g) ? 1 : 0], i * 7);
  });
  return out;
}

/**
 * The machine-side half: runs after every frame, so nothing that lasts a few frames is missed at any
 * speed. It sends the level's glyphs once ("ecco2_glyphs", with which are opened already, from the
 * game's own state), then one "ecco2_glyph" whenever a glyph comes onto the console's picture, is
 * met (a barrier pushes Ecco back or rings to his song; a key glyph gives its song) or a barrier is
 * opened or shut again, "ecco2_air" with the place where Ecco last took air, and "ecco2_heard"
 * when the game is about to show a message (its number and where the speaker is). After a loaded
 * position or a rewind it forgets and sends the list again from what the game holds then.
 */
export function glyphWatch(machine: Genesis, feed: WatchFeed, newName: () => string = newPlay): GameWatch {
  const ok = known(machine.rom);
  let frame = 0;
  let key = "";
  /** The playthrough the list was last sent for, and the level byte on the frame before (-1: not known). */
  let tag = "";
  let before = -1;
  let level = "";
  let glyphs: Glyph[] = [];
  const open = new Map<number, boolean>();
  const seen = new Set<number>();
  const met = new Set<number>();
  /** Ecco's air and health on the frame before (null: not known). */
  let air: number | null = null;
  let health: number | null = null;
  /** Ecco's health has just read nothing or less: the air the game gives him back is not a breath. */
  let dying = false;
  let breath: [number, number] | null = null;
  let forgot = true;
  // The game is about to show a message: said at once, with the speaker's place (Ecco's when the
  // speaker is not one of the records). The callback only looks.
  const talk = (speakerOf: (m: Genesis) => number) => (m: Genesis) => {
    if (!key) return;
    // On the first frame after a loaded position the level has not been looked at yet: it is
    // now, so the message is filed under the level in memory and not under the one before.
    look(m.ram, false);
    const n = m.cpu.r[3] & 0xff;
    const speaker = speakerOf(m) >>> 0;
    const at = speaker & 0xffff;
    const size = TIDES_MAP.levelSize(m.ram);
    const record =
      speaker >>> 16 === 0xffff &&
      at >= FIRST_RECORD &&
      at < FIRST_RECORD + RECORDS * RECORD_BYTES &&
      (at - FIRST_RECORD) % RECORD_BYTES === 0;
    const ecco = TIDES_MAP.ecco(m.ram);
    let x = ecco?.x ?? 0;
    let y = ecco?.y ?? 0;
    if (record && size) {
      x = ((signedWord(m.ram, at + 0x24) % size[0]) + size[0]) % size[0];
      y = ((signedWord(m.ram, at + 0x28) % size[1]) + size[1]) % size[1];
    }
    const part = partShown(m.rom, m.ram, n);
    if (part === null) return;
    feed.push("ecco2_heard", { key, n: String(n), part: String(part), at: `${x},${y}` });
  };
  if (talks(machine.rom))
    machine.onExec(
      TALK,
      talk((m) => m.cpu.r[11]),
    );
  if (talksTwice(machine.rom))
    machine.onExec(
      TALK_2,
      talk((m) => long(m.ram, SPEAKER)),
    );
  const levelKey = (ram: Uint8Array): string => {
    const list = placedGlyphs(machine.rom, ram);
    return `${TIDES_MAP.levelKey(ram)}:${list.map((g) => `${g.kind[0]}${g.id.toString(16)}${hexWord(g.x)}${hexWord(g.y)}`).join("")}`;
  };
  /**
   * Looks at the level in memory and says its glyphs again when the level, the playthrough or
   * (after a loaded position) anything at all may have changed. The level in memory is compared
   * each time, so a new level's first frame is never read with the lists of the one before; the
   * lists themselves are read again when `lists` says so.
   */
  const look = (ram: Uint8Array, lists: boolean): void => {
    const { rom } = machine;
    const tagNow = feed.tag ?? "";
    const levelNow = TIDES_MAP.levelKey(ram);
    if (!lists && !forgot && levelNow === level && tagNow === tag) return;
    level = levelNow;
    const now = levelKey(ram);
    if (now === key && !forgot && tagNow === tag) return;
    key = now;
    tag = tagNow;
    glyphs = placedGlyphs(rom, ram);
    open.clear();
    seen.clear();
    met.clear();
    const records = live(ram);
    for (const g of glyphs) {
      const at = records.glyphs.get(slot(g.kind, g.id));
      open.set(slot(g.kind, g.id), g.kind === "barrier" && (at !== undefined ? ram[at + 0x7a] !== 0 : madeBit(rom, ram, g.id)));
    }
    feed.push(
      "ecco2_glyphs",
      { key, count: String(glyphs.length), tag },
      pack(glyphs, (g) => open.get(slot(g.kind, g.id)) === true),
    );
    if (forgot) feed.push("ecco2_air", { key, at: "" });
    air = signedWord(ram, AIR);
    breath = null;
    forgot = false;
  };
  return {
    afterFrame() {
      if (!ok) return;
      const { ram, rom } = machine;
      // The level in memory is compared on every frame, so a new level's first frame is never read
      // with the lists of the one before; the lists themselves are read again every eighth frame.
      // A game begun from the bay is a playthrough of its own, named on the frame the bay is left,
      // so every position saved from then on carries the name. On the title and in the bay a name
      // that is not this game's (the app's own, or an earlier version's) is replaced once. Never
      // after a loaded position: it brings its own name, and `before` is not known then.
      const levelByte = ram[LEVEL];
      if (feed.adopt) {
        if (levelByte === TITLE || levelByte === START_BAY) {
          if (!(feed.tag ?? "").startsWith(OWN_PLAY)) feed.adopt(newName());
        } else if (before === START_BAY) feed.adopt(newName());
      }
      before = levelByte;
      look(ram, frame++ % 8 === 0);
      if (glyphs.length) {
        const records = live(ram);
        const cameraX = signedWord(ram, CAMERA_X);
        const cameraY = signedWord(ram, CAMERA_Y);
        for (const g of glyphs) {
          const s = slot(g.kind, g.id);
          const at = records.glyphs.get(s);
          const isOpen = g.kind === "barrier" && (at !== undefined ? ram[at + 0x7a] !== 0 : madeBit(rom, ram, g.id));
          const fields: Record<string, string> = {};
          if (isOpen !== open.get(s)) {
            open.set(s, isOpen);
            fields.open = isOpen ? "1" : "0";
          }
          // Said once each time it comes onto the picture, and once each time the game shows what
          // it is: the page keeps it, and a level the player had forgotten fills again.
          const x = at === undefined ? -1 : signedWord(ram, at + 0x24) - cameraX;
          const y = at === undefined ? -1 : signedWord(ram, at + 0x28) - cameraY;
          if (x >= 0 && x < 320 && y >= 0 && y < 224) {
            if (!seen.has(s)) fields.seen = "1";
            seen.add(s);
          } else seen.delete(s);
          if (g.kind === "barrier" ? records.pushing.has(g.id) || (at !== undefined && ram[at + 0x15] !== 0) : records.taken.has(g.id)) {
            if (!met.has(s)) fields.met = "1";
            met.add(s);
          } else met.delete(s);
          if (Object.keys(fields).length) feed.push("ecco2_glyph", { key, id: String(g.id), kind: g.kind, ...fields });
        }
      }
      // Air: while it rises Ecco is breathing; the place is sent once the breath ends. The game also
      // fills his air where he dies, together with his health: that is no breath, and in the next
      // life the place would send him into deep water with no air. So air that rises on a frame
      // his health rises too, or just after his health was nothing or less, is not a breath.
      const now = signedWord(ram, AIR);
      const healthNow = signedWord(ram, HEALTH);
      const rose = air !== null && now > air;
      const healed = health !== null && healthNow > health;
      const had = health !== null && health > 0;
      if (healthNow < 0 || (healthNow === 0 && had)) dying = true;
      else if (had && !rose) dying = false;
      health = healthNow;
      if (rose && !dying && !healed) {
        const place = TIDES_MAP.ecco(ram);
        if (place) breath = [place.x, place.y];
      } else if (breath) {
        feed.push("ecco2_air", { key, at: `${breath[0]},${breath[1]}` });
        breath = null;
      }
      air = now;
    },
    reset() {
      forgot = true;
      before = -1;
      health = null;
      dying = false;
      breath = null;
      air = null;
    },
  };
}
