// Warriors of the Eternal Sun: the companion's record of one player's games. Pure.
//
// What happened is kept as a list of small entries, in the order it happened: squares walked, what
// the game marked as found, ways used, the journal's events and the player's own pins. The map, the
// journal and the goals are all worked out from that list and from nothing else.
//
// A game does not run in one line: the player loads an earlier save, a saved state or rewinds. So the
// list is kept in stretches. A stretch is play without a jump in time, and it knows which stretch
// it went on from and how many of that one's entries had happened by then. Going back begins
// a new stretch there; what came after stays with the stretch it belongs to.
// - A save of the game's own is remembered as its slot, a sum of its bytes and the place in the list.
//   Two parties with the same names on the same spot are told apart by the slot and by which of
//   the two was written there last, as in the save memory itself.
// - Every stretch is a run of play with a tag of its own (watch.ts), which every state saved on it carries.
//   So a state says for certain which stretch it is from, however alike two of them are. It gets what
//   happened on that stretch up to its own frame, then on the one before up to where that was left, and
//   so on. When the app was closed the last moments may not have been kept: the tag also counts squares
//   and lines, which says whether any are missing. A tag that no stretch has gets nothing.
// - A state from before such tags brings back its playthrough's tag and frame number;
//   those and the moment of play find the stretch. Where several stretches fit, only what they have in common is taken,
//   and where none does, nothing. A little too little is better than another party's map.
// - Every stretch is kept from its first frame, so a state on none of them is from the last moments of
//   one the app was closed on, or from another window or device. The first cannot be proved: such a
//   state gets what was sure when that stretch was last kept, if the party can have come from there
//   to where it stands, and the record says that it is not certain. The same moments may also have
//   been like those of a stretch that does fit: then only what both have in common is taken.
// - A new party goes on from nothing. So does a save or a state this record has never seen, and
//   then the record says that a part is missing.

import type { HookEvent } from "../../companion-kit/src/memory/source.ts";
import { partyNews } from "./panels.ts";
import type { Follow } from "./panels.ts";
import { EVENT, runOf } from "./watch.ts";
import type { Run } from "./watch.ts";

export type Entry =
  /** Walked onto a square; `size` the first time on a floor. */
  | { k: "walk"; f: number; place: string; cell: number; size?: string }
  /** Marked by the game as found: "cell:value", with walls in the value's low digit. */
  | { k: "found"; f: number; place: string; cells: string }
  /** Stairs: the square of a floor that leads off it, or the one above ground they are on. */
  | { k: "way"; f: number; place: string; cell: number }
  /** Walked through a wall: from a square, in a direction. */
  | { k: "hidden"; f: number; place: string; cell: number; d: number }
  /** The party as it stood when its gains were last told: each one's name, level, whether down, and experience. */
  | { k: "people"; f: number; place: string; who: string }
  /** For the journal. */
  | { k: "event"; f: number; id: string; what: string; place: string }
  /** The player's own mark on a square; empty takes it away. */
  | { k: "pin"; f: number; place: string; cell: number; text: string };

interface Stretch {
  id: number;
  tag: string;
  from: number;
  to: number;
  /** The stretch before it, and how many of its entries. */
  after: [id: number, entries: number] | null;
  entries: Entry[];
  /** Every change of the moment of play, eight letters each: the frames since the one before, and a word for the moment. Empty on a run of our own. */
  moments: string;
  /** On a run of our own: the place and square the party was last seen on, and the squares and lines there had been in it. */
  stood?: [square: string, squares: number, lines: number];
  /** Where the party was last: a place, a column, a row and the floors whose stairs come out there. Empty when nowhere, as on a stairway. */
  end?: string;
  /** Which save each of the game's slots held when the stretch began: slot to number. */
  slots: Record<string, number>;
  /** Went on from something this record had not seen, or not for certain. */
  unknown?: true;
  /** The app was closed on it: it may have gone on a little further than was kept. */
  cut?: true;
}

interface Save {
  n: number;
  f: number;
  slot: string;
  sum: string;
  id: number;
  entries: number;
}

export interface Kept {
  version: 3;
  stretches: Stretch[];
  now: number;
  saves: Save[];
  slots: Record<string, number>;
}

/** What has come to the stretch under way since the whole record was kept: small enough to be kept often. */
export interface Latest {
  version: 3;
  now: number;
  tag: string;
  from: number;
  to: number;
  end?: string;
  stood?: Stretch["stood"];
  /** Stands for all of the stretch that the whole record held, so that this is never put after another. */
  of: string;
  /** How much of the stretch was kept already, and what has come since. */
  entries: [had: number, more: Entry[]];
  moments: [had: number, more: string];
}

/** What is known of one place on the current line of play. */
export interface Place {
  key: string;
  w: number;
  h: number;
  walked: Set<number>;
  found: Map<number, number>;
  ways: Set<number>;
  /** "cell:direction", both ways round. */
  hidden: Set<string>;
  pins: Map<number, string>;
}

export interface Line {
  places: Map<string, Place>;
  events: { id: string; what: string; place: string }[];
  /** The party as last told, and the events since. */
  people: { who: string; events: number } | null;
}

/** How many of the latest stretches stay when no save and not the game being played lead back to them. */
const LOOSE = 2000;
/** How many of its latest saves are remembered for each slot, besides those a slot still holds. */
const SAVES = 40;
/** The most letters of moments in all: the app takes no file over 8 MB. Then the oldest go. */
const MOMENTS = 3_000_000;
/** The record hears of the last frames of a stretch a little late. */
const SLACK = 8;
/** How far a stretch may have gone on when the app was closed, though some of the last keepings (companion.ts) came to nothing. */
const LOST = 300;
/** The same when none did and the party moved: the time between two keepings while nothing happens, and a look at the game's fastest. */
const SOON = 100;
/** Frames from taking a stairway to the telling of it, and from the arrival. */
const STAIRS = 52;
const ARRIVED = 11;
/** And how many squares: a change is kept at the next look. */
const FAR = 2;
/** Events that can only be news once in a game, whatever the player walks past again. */
const ONCE = new Set(["heard", "land", "floor", "took", "level"]);
const LAND_SHEET = "128x128";

const EVENTS = new Set([...ONCE, "fell", "gained"]);

const isCount = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;
const isWord = (v: unknown): v is string => typeof v === "string";
const isPlace = (v: unknown): boolean => isWord(v) && /^(land|\d{1,5})$/.test(v);
const isStood = (v: unknown): boolean => v === undefined || (Array.isArray(v) && isWord(v[0]) && isCount(v[1]) && isCount(v[2]));
const isSlots = (v: unknown): boolean => !!v && typeof v === "object" && !Array.isArray(v) && Object.values(v).every(isCount);

/** Whether an entry read back is one this version writes. */
function isEntry(e: Entry | null | undefined): boolean {
  if (!e || !isCount(e.f) || !isPlace(e.place)) return false;
  if (e.k === "event") return EVENTS.has(e.id) && isWord(e.what);
  if (e.k === "people") return isWord(e.who) && partyOf(e.who).length > 0;
  if (e.k === "found") return isWord(e.cells) && /^\d+:\d+(,\d+:\d+)*$/.test(e.cells);
  if (!isCount(e.cell)) return false;
  if (e.k === "walk") return e.size === undefined || (isWord(e.size) && /^[1-9]\d{0,2}x[1-9]\d{0,2}$/.test(e.size));
  if (e.k === "hidden") return isCount(e.d) && e.d < 4;
  return e.k === "way" || (e.k === "pin" && isWord(e.text));
}

/** Whether a record read back is whole: every part known, every stretch after one that is there. */
function isWhole(k: Partial<Kept> | null | undefined): k is Kept {
  if (!k || k.version !== 3 || !Array.isArray(k.stretches) || !Array.isArray(k.saves) || !isSlots(k.slots)) return false;
  const lengths = new Map<number, number>();
  for (const s of k.stretches) {
    if (!s || !isCount(s.id) || lengths.has(s.id) || !isWord(s.tag) || !isCount(s.from) || !isCount(s.to)) return false;
    if (
      !isMoments(s.moments) ||
      !(s.end === undefined || isWord(s.end)) ||
      !isStood(s.stood) ||
      !isSlots(s.slots) ||
      !Array.isArray(s.entries) ||
      !s.entries.every(isEntry)
    )
      return false;
    // Stretches are kept in the order they began, so none can lead back to itself.
    if (s.after !== null && !(Array.isArray(s.after) && isCount(s.after[1]) && s.after[1] <= (lengths.get(s.after[0]) ?? -1))) return false;
    lengths.set(s.id, s.entries.length);
  }
  return (
    lengths.has(k.now as number) &&
    k.saves.every(
      (s) =>
        !!s &&
        isCount(s.n) &&
        isCount(s.f) &&
        isWord(s.slot) &&
        isWord(s.sum) &&
        isCount(s.entries) &&
        s.entries <= (lengths.get(s.id) ?? -1),
    )
  );
}

/** Whether a second part read back is whole. */
export function isLatest(kept: unknown): kept is Latest {
  const l = kept as Partial<Latest> | null | undefined;
  if (!l || l.version !== 3 || !isCount(l.now) || !isWord(l.tag) || !isCount(l.from) || !isCount(l.to)) return false;
  if (
    !isWord(l.of) ||
    !(l.end === undefined || isWord(l.end)) ||
    !isStood(l.stood) ||
    !Array.isArray(l.entries) ||
    !Array.isArray(l.moments)
  )
    return false;
  const [had, more] = l.entries;
  const [told, words] = l.moments;
  return isCount(had) && Array.isArray(more) && more.every(isEntry) && isCount(told) && told % WIDE === 0 && isMoments(words);
}

/** Stands for the first part of a stretch: how it began, and all that it held. */
const markOf = (s: Stretch, entries: number, moments: number): string =>
  short(JSON.stringify([s.after, s.entries.slice(0, entries)]) + s.moments.slice(0, moments));

/** Whether it is what came to this very stretch: what both hold must be the same. */
function isMore(l: Latest, s: Stretch): boolean {
  const [had, more] = l.entries;
  const [told, words] = l.moments;
  const own = s.moments.slice(told);
  return (
    l.now === s.id &&
    l.tag === s.tag &&
    l.from === s.from &&
    had <= s.entries.length &&
    told <= s.moments.length &&
    l.of === markOf(s, had, told) &&
    s.entries.slice(had).every((e, i) => i >= more.length || alike(e, more[i])) &&
    (words.startsWith(own) || own.startsWith(words))
  );
}

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const VALUES = new Uint8Array(128);
for (let i = 0; i < 64; i++) VALUES[LETTERS.charCodeAt(i)] = i;
/** Eight letters for a change of moment: three for the frames gone by, five for the word. */
const WIDE = 8;
const isMoments = (v: unknown): v is string => isWord(v) && v.length % WIDE === 0 && /^[\w-]*$/.test(v);
const isRun = (tag: string): boolean => runOf(`${tag}-0-0-0-`) !== null;
function letters(n: number, count: number): string {
  let out = "";
  for (let i = 0; i < count; i++) out = LETTERS[Math.floor(n / 64 ** i) & 63] + out;
  return out;
}
/** Five letters that stand for a moment's word. */
function short(moment: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < moment.length; i++) h = Math.imul(h ^ moment.charCodeAt(i), 0x01000193);
  return letters((h ^ (h >>> 17)) & 0x3fffffff, 5);
}

/** The moment of play a stretch was at in a frame, and since when. */
function momentIn(s: Stretch, frame: number): { word: string; at: number } {
  const m = s.moments;
  const value = (i: number) => VALUES[m.charCodeAt(i)];
  let at = s.from;
  let i = 0;
  for (; i < m.length; i += WIDE) {
    const next = at + value(i) * 4096 + value(i + 1) * 64 + value(i + 2);
    if (next > frame) break;
    at = next;
  }
  return { word: i ? m.slice(i - WIDE + 3, i) : "", at };
}

/**
 * Whether what came after the last that was kept of a run is no more than the square the party stands on now,
 * which is told again.
 */
function lostNothing(s: Stretch, from: Run, f: Record<string, string>): boolean {
  const [square, squares, lines] = s.stood ?? ["", 0, 0];
  const [place, x, y] = square.split(" ");
  const steps = from.squares - squares;
  if (from.lines > lines || steps > 1) return false;
  if (steps < 1) return true;
  return place === f.place && Math.abs(Number(x) - Number(f.x)) + Math.abs(Number(y) - Number(f.y)) === 1;
}

/** Drops the first letters of a stretch's moments. What is left keeps its frames; what is gone fits no state any more. */
function dropMoments(s: Stretch, count: number): void {
  let gone = 0;
  for (let i = 0; i < count; i += WIDE) for (let k = 0; k < 3; k++) gone += VALUES[s.moments.charCodeAt(i + k)] * 64 ** (2 - k);
  let instead = "";
  for (; gone > 0; gone -= 0x3ffff) instead += `${letters(Math.min(gone, 0x3ffff), 3)}AAAAA`;
  s.moments = instead + s.moments.slice(count);
}

/** A square in one text; empty for nowhere, and undefined where nothing was said of it. */
const squareIn = (f: Record<string, string>): string | undefined =>
  f.x ? `${f.place} ${f.x} ${f.y} ${f.stairs ?? ""}` : f.moment && f.did !== "here" && !f.place ? "" : undefined;

/** Whether a party can have come from one square to another in the moments a stretch may have lost. */
function mayReach(end: string, at: string): boolean {
  // On a stairway: it may lead anywhere.
  if (!end || !at) return true;
  const [place, x, y, stairs] = end.split(" ");
  const [other, ox, oy, others] = at.split(" ");
  if (place === other) return Math.abs(Number(x) - Number(ox)) + Math.abs(Number(y) - Number(oy)) <= FAR;
  if (place === "land") return stairs.split(",").includes(other);
  return other !== "land" || others.split(",").includes(place);
}

/** The party told in one text. A name may hold any letter. */
const partyOf = (who: string): (Follow & { experience: number })[] =>
  [...who.matchAll(/((?:.|\s)*?):(\d+):(true|false):(\d+)(?:,|$)/g)].map((m) => ({
    name: m[1],
    level: Number(m[2]),
    down: m[3] === "true",
    experience: Number(m[4]),
  }));
const experienceOf = (who: string) => partyOf(who).reduce((n, m) => n + m.experience, 0);

const alike = (a: Entry, b: Entry): boolean => a === b || JSON.stringify({ ...a, f: 0 }) === JSON.stringify({ ...b, f: 0 });

const newLine = (): Line => ({ places: new Map(), events: [], people: null });

function apply(line: Line, e: Entry): void {
  if (e.k === "event") {
    line.events.push({ id: e.id, what: e.what, place: e.place });
    return;
  }
  if (e.k === "people") {
    line.people = { who: e.who, events: line.events.length };
    return;
  }
  let place = line.places.get(e.place);
  if (!place) {
    place = { key: e.place, w: 0, h: 0, walked: new Set(), found: new Map(), ways: new Set(), hidden: new Set(), pins: new Map() };
    line.places.set(e.place, place);
  }
  if (e.k === "walk") {
    place.walked.add(e.cell);
    if (e.size) [place.w, place.h] = e.size.split("x").map(Number);
  } else if (e.k === "way") place.ways.add(e.cell);
  else if (e.k === "hidden") place.hidden.add(`${e.cell}:${e.d}`);
  else if (e.k === "pin") {
    if (e.text) place.pins.set(e.cell, e.text);
    else place.pins.delete(e.cell);
  } else
    for (const c of e.cells.split(",")) {
      const [cell, value] = c.split(":").map(Number);
      place.found.set(cell, value);
    }
}

/** All that a list of entries amounts to, in one text. */
function outline(entries: Entry[]): string {
  const line = newLine();
  for (const e of entries) apply(line, e);
  const places = [...line.places.values()].map((p) =>
    [p.key, p.w, p.h, ...[p.walked, p.found, p.ways, p.hidden, p.pins].map((s) => JSON.stringify([...s].map(String).sort()))].join(),
  );
  return JSON.stringify([places.sort(), line.events]);
}

export class PlayRecord {
  private stretches = new Map<number, Stretch>();
  private now!: Stretch;
  private saves: Save[] = [];
  /** What the cartridge's slots hold now. */
  private slots: Record<string, number> = {};
  private nextId = 1;
  /** The playthrough's tag; on a run of our own only its name, and what its tag says besides. */
  private tag = "";
  private run: Run | null = null;
  private jumped: number | null = null;
  /** The frame of the last moment in the stretch under way, and how much of that stretch the whole record as last kept holds. */
  private told = 0;
  private had = [0, 0];
  private mark = "";
  private built: Line = newLine();
  /** Set by anything worth keeping. */
  changed = false;
  /** Set when a stretch begins: kept at once, so that what is kept always knows the line that is played. */
  forked = false;
  /** Rises with everything a panel would show. */
  version = 0;

  constructor() {
    this.begin(null, 0, false);
    this.forked = false;
  }

  /** The current line of play. */
  get line(): Line {
    return this.built;
  }
  /** Between a jump in time and the first news from there. */
  get finding(): boolean {
    return this.jumped !== null;
  }
  /** True when a part of this game is not on record. */
  get partial(): boolean {
    for (let s: Stretch | undefined = this.now; s; s = s.after ? this.stretches.get(s.after[0]) : undefined) if (s.unknown) return true;
    return false;
  }

  private entriesTo(after: Stretch["after"]): Entry[] {
    const parts: Entry[][] = [];
    while (after) {
      const s: Stretch | undefined = this.stretches.get(after[0]);
      if (!s) break;
      parts.push(s.entries.slice(0, after[1]));
      after = s.after;
    }
    return parts.reverse().flat();
  }

  private begin(after: Stretch["after"], frame: number, unknown: boolean): void {
    const old = this.now;
    // A stretch that was left at once leaves nothing to come back to.
    if (
      old &&
      !isRun(old.tag) &&
      !old.entries.length &&
      old.to - old.from < 4 &&
      !this.saves.some((s) => s.id === old.id) &&
      after?.[0] !== old.id
    )
      this.stretches.delete(old.id);
    this.now = {
      id: this.nextId++,
      tag: this.tag,
      from: frame,
      to: frame,
      after,
      entries: [],
      moments: "",
      slots: { ...this.slots },
      ...(unknown ? { unknown: true as const } : {}),
    };
    this.stretches.set(this.now.id, this.now);
    this.told = frame;
    this.rebuild();
    this.changed = this.forked = true;
    this.version++;
    this.letGo();
  }

  private rebuild(): void {
    this.built = newLine();
    for (const e of this.entriesTo([this.now.id, this.now.entries.length])) apply(this.built, e);
  }

  private add(e: Entry): void {
    this.now.entries.push(e);
    apply(this.built, e);
    this.changed = true;
    this.version++;
  }

  private place(key: string): Place | undefined {
    return this.built.places.get(key);
  }

  /** Adds a stretch and all before it. */
  private leadTo(id: number, all: Set<number>): void {
    for (let at: number | undefined = id; at !== undefined && !all.has(at); at = this.stretches.get(at)?.after?.[0]) all.add(at);
  }

  /** The beginning of a stretch is a place in the one before it. */
  private where(place: [number, number]): [number, number] {
    let [id, n] = place;
    for (let s = this.stretches.get(id)!; !n && s.after && !s.unknown; s = this.stretches.get(id)!) [id, n] = s.after;
    return [id, n];
  }

  /**
   * What several places in the list that may each be the right one have in common; `sure` when that
   * is all there is to any of them.
   */
  private common(places: [number, number][]): { after: Stretch["after"]; sure: boolean } {
    const all = [...new Map(places.map((p) => this.where(p)).map((p) => [p.join(), p])).values()];
    let after: Stretch["after"] = all.at(-1) ?? null;
    if (!after) return { after, sure: false };
    const last = this.entriesTo(after);
    // The same squares, marks and lines, noted in a step more or less.
    if (new Set(all.map((p) => outline(this.entriesTo(p)))).size === 1) return { after, sure: true };
    let same = last.length;
    let sure = true;
    for (const other of all.slice(0, -1)) {
      const entries = this.entriesTo(other);
      let n = 0;
      while (n < same && n < entries.length && alike(entries[n], last[n])) n++;
      if (n < entries.length || n < last.length) sure = false;
      same = n;
    }
    for (let over = last.length - same; after && over > 0; ) {
      const [id, n]: [number, number] = after;
      after = n >= over ? [id, n - over] : this.stretches.get(id)!.after;
      over -= Math.min(n, over);
    }
    return { after, sure };
  }

  /**
   * The same for a state with a tag of our own: its run and its frame say it all. One an older
   * version of the app has played on is `elsewhere`: it gets what was so when it left the run, and is not
   * sure. `owed` is a stairway that was taken but not told yet.
   */
  private runAt(from: Run, frame: number, f: Record<string, string>) {
    const s = [...this.stretches.values()].findLast((q) => q.tag === from.run);
    if (!s) return { after: null, on: undefined, sure: false };
    const at = f.elsewhere ? from.frame : frame;
    const n = s.entries.findIndex((e) => e.f > at);
    const entries = n < 0 ? s.entries.length : n;
    const owed = f.elsewhere ? undefined : s.entries.slice(entries).find((e) => e.k === "way" && e.f <= at + (f.x ? ARRIVED : STAIRS));
    const sure = !f.elsewhere && lostNothing(s, from, f);
    return { after: [s.id, entries] as [number, number], on: s, sure, owed };
  }

  /**
   * The place in the list a saved state came from, and the stretch it was made on, if one is found;
   * `sure` when nothing of it can be missing or another's. `square` is where the party stands in it.
   */
  private momentAt(
    tag: string,
    frame: number,
    moment: string,
    square: string | undefined,
  ): { after: Stretch["after"]; on: Stretch | undefined; sure: boolean } {
    const word = short(moment);
    const same = (s: Stretch) => momentIn(s, frame).word === word;
    const mine = [...this.stretches.values()].filter((s) => s.tag === tag && frame >= s.from);
    let fit = mine.filter((s) => frame <= s.to && same(s));
    // The app may have been closed on a stretch before its last moments were kept: beside one that fits, it may be the right one too.
    const none = !fit.length;
    const tails = mine.filter((s) => {
      if (!s.cut || frame <= s.to || frame > s.to + LOST) return false;
      if (same(s)) return true;
      if (s.end === undefined || square === undefined) return none;
      return (none || frame <= s.to + SOON) && mayReach(s.end, square);
    });
    const lost = none && !tails.every(same);
    fit = [...tails, ...fit];
    const { after, sure } = this.common(
      fit.map((s) => {
        const n = s.entries.findIndex((e) => e.f > frame);
        return [s.id, n < 0 ? s.entries.length : n];
      }),
    );
    return { after, on: sure ? fit.at(-1) : undefined, sure: sure && !lost };
  }

  /** The save a slot holds: what was last written there, or, with a save memory this record did not see written, one with those bytes. */
  private saveOf(slot: string, sum: string): { after: Stretch["after"]; sure: boolean } {
    const same = this.saves.filter((s) => s.slot === slot && s.sum === sum);
    const last = same.find((s) => s.n === this.slots[slot]);
    return this.common((last ? [last] : same).map((s) => [s.id, s.entries]));
  }

  /** A saved state brings the save memory of its own moment back with it. */
  private slotsAt(s: Stretch | undefined, frame: number): void {
    this.slots = { ...s?.slots };
    if (!s) return;
    for (const save of this.saves) if (save.id === s.id && save.f <= frame) this.slots[save.slot] = save.n;
  }

  event(ev: HookEvent): void {
    if (ev.kind === "jump") {
      this.jumped = ev.frame;
      this.version++;
      return;
    }
    if (ev.kind === "campaign") {
      if (!ev.fields.id) return;
      this.run = runOf(ev.fields.id);
      this.tag = this.run?.run ?? ev.fields.id;
      return;
    }
    if (ev.kind !== EVENT || ev.fields.did === "ended") return;
    const f = ev.fields;
    if (f.did === "back") {
      // How far the line just left had come; then which line this is.
      if (Number(f.until) > this.now.to && Number(f.until) < this.now.to + 3600) this.now.to = Number(f.until);
      this.jumped = Number(f.at);
    } else this.seen(ev.frame);
    if (f.did === "new") {
      this.jumped = null;
      this.begin(null, ev.frame, false);
    } else if (f.did === "loaded") {
      this.jumped = null;
      const { after, sure } = this.saveOf(f.slot, f.sum);
      this.begin(after, ev.frame, !sure && !f.start);
    } else if (this.jumped !== null) {
      // The first news that names its moment says where this is.
      if (!f.moment) return;
      const own = runOf(f.tag);
      const { after, on, sure, owed } = own
        ? this.runAt(own, this.jumped, f)
        : { ...this.momentAt(f.tag ?? this.tag, this.jumped, f.moment, squareIn(f)), owed: undefined };
      this.slotsAt(on, this.jumped);
      const from = this.jumped;
      this.jumped = null;
      this.begin(after, from, !sure);
      if (owed?.k === "way" && this.place(owed.place) && !this.place(owed.place)!.ways.has(owed.cell)) this.add({ ...owed, f: from });
      this.moment(from, f.moment);
    } else if (this.now.tag !== this.tag || ev.frame < this.now.to - SLACK) this.begin(null, ev.frame, true);
    this.now.to = Math.max(this.now.to, ev.frame);
    if (f.moment && f.did !== "back") this.moment(Number(f.at ?? ev.frame), f.moment);
    this.now.end = squareIn(f) ?? this.now.end;
    if (this.run) {
      const { stood } = this.now;
      this.now.stood = [f.x ? `${f.place} ${f.x} ${f.y}` : (stood?.[0] ?? ""), this.run.squares, this.run.lines];
      if (this.now.stood.join() !== stood?.join()) this.changed = true;
    }
    this.happened(ev.frame, f);
  }

  private happened(at: number, f: Record<string, string>): void {
    switch (f.did) {
      case "saved":
        this.slots[f.slot] = (this.saves.at(-1)?.n ?? 0) + 1;
        this.saves.push({ n: this.slots[f.slot], f: at, slot: f.slot, sum: f.sum, id: this.now.id, entries: this.now.entries.length });
        this.letGo();
        this.changed = true;
        break;
      case "step": {
        const cell = Number(f.cell);
        if (f.size) this.once(at, "floor", f.place, f.place);
        if (!this.place(f.place)?.walked.has(cell)) {
          const first = !this.place(f.place)?.w;
          this.add({ k: "walk", f: at, place: f.place, cell, ...(first ? { size: f.size ?? LAND_SHEET } : {}) });
        }
        if (f.left) {
          const [from, way] = f.left.split(":");
          if (this.place(from) && !this.place(from)!.ways.has(Number(way))) this.add({ k: "way", f: at, place: from, cell: Number(way) });
        }
        if (f.way && !this.place(f.place)?.ways.has(Number(f.way))) this.add({ k: "way", f: at, place: f.place, cell: Number(f.way) });
        if (f.hidden) {
          const [from, d] = f.hidden.split(":").map(Number);
          if (!this.place(f.place)?.hidden.has(f.hidden)) {
            this.add({ k: "hidden", f: at, place: f.place, cell: from, d });
            this.add({ k: "hidden", f: at, place: f.place, cell, d: (d + 2) & 3 });
          }
        }
        break;
      }
      case "found": {
        // The game starts a floor's marks afresh on every visit: only what is new here is kept.
        const have = this.place(f.place)?.found;
        const news = f.cells.split(",").flatMap((c) => {
          const [cell, value] = c.split(":").map(Number);
          const old = have?.get(cell) ?? 0;
          const sum = ((old | value) & 16) | (Math.max(Math.floor((old & 15) / 3), Math.floor((value & 15) / 3)) * 3) | 0;
          const both = sum + Math.max((old & 15) % 3, (value & 15) % 3);
          return both === old ? [] : [`${cell}:${both}`];
        });
        if (news.length) this.add({ k: "found", f: at, place: f.place, cells: news.join(",") });
        break;
      }
      case "land":
      case "heard":
        this.once(at, f.did, f.land ?? f.who, "land");
        break;
      case "took":
        this.once(at, "took", `${f.type}:${f.place}:${f.cell}`, f.place || "land");
        break;
      case "level":
        this.level(at, f.who, f.level, f.place || "land");
        break;
      case "fell":
        this.add({ k: "event", f: at, id: "fell", what: f.who, place: f.place || "land" });
        break;
      case "gained":
        this.add({ k: "event", f: at, id: "gained", what: f.experience, place: f.place || "land" });
        break;
      case "people":
        this.people(at, f.people, f.place || "land");
        break;
    }
  }

  /** Notes the party as it is, and what of it was never told: a state may be from between a gain and its telling. */
  private people(f: number, who: string, place: string): void {
    const before = this.built.people;
    if (before?.who === who) return;
    if (before) {
      const since = this.built.events.slice(before.events);
      const told = since.reduce((n, e) => n + (e.id === "gained" ? Number(e.what) : 0), 0);
      const owed = experienceOf(who) - experienceOf(before.who) - told;
      if (owed > 0) this.add({ k: "event", f, id: "gained", what: String(owed), place });
      const { level, fell } = partyNews(partyOf(before.who), partyOf(who));
      const owing = (id: string, all: string[]) => {
        for (const e of since) if (e.id === id && all.includes(e.what)) all.splice(all.indexOf(e.what), 1);
        return all;
      };
      for (const what of owing(
        "level",
        level.map(([name, to]) => `${name}:${to}`),
      )) {
        const colon = what.lastIndexOf(":");
        this.level(f, what.slice(0, colon), what.slice(colon + 1), place);
      }
      for (const name of owing("fell", fell)) this.add({ k: "event", f, id: "fell", what: name, place });
    }
    this.add({ k: "people", f, place, who });
  }

  /** A level is told once for everyone of that name: the game lets several members share one. */
  private level(f: number, who: string, level: string, place: string): void {
    const what = `${who}:${level}`;
    const called = partyOf(this.built.people?.who ?? "").filter((m) => m.name === who).length;
    if (this.built.events.filter((e) => e.id === "level" && e.what === what).length < Math.max(1, called))
      this.add({ k: "event", f, id: "level", what, place });
  }

  private once(f: number, id: string, what: string, place: string): void {
    if (ONCE.has(id) && this.built.events.some((e) => e.id === id && e.what === what)) return;
    this.add({ k: "event", f, id, what, place });
  }

  /** The player's own mark; it belongs to the line of play it was made on, as the squares do. */
  pin(place: string, cell: number, text: string): void {
    const known = this.place(place);
    if (this.jumped !== null || !known || (known.pins.get(cell) ?? "") === text) return;
    this.add({ k: "pin", f: this.now.to, place, cell, text });
  }

  /** Play has reached this frame, so that a state saved here is found again. */
  seen(frame: number): void {
    if (this.jumped === null && this.now.tag === this.tag && frame > this.now.to && frame < this.now.to + 3600) this.now.to = frame;
  }

  private moment(frame: number, moment: string): void {
    const s = this.now;
    if (isRun(s.tag)) return;
    const word = short(moment);
    const old = s.moments.slice(-5);
    if (old === word) return;
    let gone = Math.max(0, frame - this.told);
    // Longer than three letters can say: the old moment is told again on the way.
    for (; gone > 0x3ffff; gone -= 0x3ffff) s.moments += letters(0x3ffff, 3) + (old || word);
    s.moments += letters(gone, 3) + word;
    this.told = Math.max(this.told, frame);
    this.changed = true;
  }

  /** Lets go of saves no slot holds, now or in a saved state, and of stretches that no save, not the current line and none of the latest lead back to. */
  private letGo(): void {
    const held = new Set(Object.values(this.slots));
    for (const s of this.stretches.values()) for (const n of Object.values(s.slots)) held.add(n);
    const later: Record<string, number> = {};
    for (const s of [...this.saves].reverse()) if ((later[s.slot] = (later[s.slot] ?? 0) + 1) <= SAVES) held.add(s.n);
    this.saves = this.saves.filter((s) => held.has(s.n));
    const need = new Set<number>();
    this.leadTo(this.now.id, need);
    for (const s of this.saves) this.leadTo(s.id, need);
    for (const id of [...this.stretches.keys()].sort((a, b) => b - a).slice(0, LOOSE)) this.leadTo(id, need);
    for (const id of [...this.stretches.keys()]) if (!need.has(id)) this.stretches.delete(id);
    let over = -MOMENTS;
    for (const s of this.stretches.values()) over += s.moments.length;
    // A tenth more than need be, so that it is not to be done again at once.
    if (over > 0) over += MOMENTS / 10;
    for (const s of this.stretches.values()) {
      if (over <= 0) break;
      const count = Math.min(s.moments.length, Math.ceil(over / WIDE) * WIDE);
      dropMoments(s, count);
      over -= count;
    }
  }

  save(): Kept {
    return { version: 3, stretches: [...this.stretches.values()], now: this.now.id, saves: this.saves, slots: this.slots };
  }
  /** The whole record was kept: `latest` begins again from here. */
  saved(): void {
    this.had = [this.now.entries.length, this.now.moments.length];
    this.mark = markOf(this.now, this.had[0], this.had[1]);
    this.changed = this.forked = false;
  }
  /** What has come since: all that changes between two keepings of the whole. */
  latest(): Latest {
    const { id, tag, from, to, end, stood, entries, moments } = this.now;
    const [e, m] = this.had;
    return {
      version: 3,
      now: id,
      tag,
      from,
      to,
      end,
      stood,
      of: this.mark,
      entries: [e, entries.slice(e)],
      moments: [m, moments.slice(m)],
    };
  }

  /**
   * Takes back what `save` gave, and what `latest` did after it. Anything else, or a part of it, is refused
   * whole: the record starts empty and what was kept is not this one's to write over.
   */
  load(kept: unknown, latest?: unknown): boolean {
    const k = kept as Partial<Kept> | null | undefined;
    if (!isWhole(k)) return false;
    // A copy: what the page keeps must not change under it.
    const own = JSON.parse(JSON.stringify(k)) as Kept;
    this.stretches = new Map(own.stretches.map((s) => [s.id, s]));
    this.saves = own.saves;
    this.slots = own.slots;
    this.nextId = Math.max(...this.stretches.keys()) + 1;
    this.now = this.stretches.get(own.now)!;
    this.saved();
    if (isLatest(latest) && isMore(latest, this.now)) {
      const l = JSON.parse(JSON.stringify(latest)) as Latest;
      this.now.entries.push(...l.entries[1].slice(this.now.entries.length - l.entries[0]));
      this.now.moments += l.moments[1].slice(this.now.moments.length - l.moments[0]);
      if (l.to >= this.now.to) [this.now.to, this.now.end, this.now.stood] = [l.to, l.end, l.stood];
    }
    this.told = momentIn(this.now, Infinity).at;
    this.now.cut = true;
    this.tag = this.now.tag;
    this.rebuild();
    this.version++;
    return true;
  }
}
