// Buck Rogers: Countdown to Doomsday: the companion's record of one player's games: every square
// walked, every way out used, and the journal's lines, in the order they happened. Pure.
//
// The record must follow the line of play. A stretch of play without a jump in time is a `Run`: it
// knows which run it carried on from and how much of that run had happened by then, so going back
// (a saved state, a rewind, the game's own Restore) starts a new run from that moment, and what
// came later stays with the run it belongs to:
// - the game's own save: the run and its length are kept with the save's slot and check sums
//   (watch.ts), and a restore of that save carries on from there. Where the same bytes were saved
//   twice in one slot, the later save counts, as in the save memory itself;
// - a saved state or a rewind: the state brings back the playthrough's tag and the frame number, and
//   the machine's memory says which moment it is (watch.ts `momentOf`). Each run knows its moments,
//   so the run is found by what the memory holds, on any screen of the game;
// - a rewind ends with one frame in which no button is held. Where the player held one, the game may roll
//   its dice in that frame, and the fight is one that no run ever had. A rewind only ever goes back over
//   the play just seen, so that is where it belongs if all but the fight is as it was (watch.ts `groundOf`);
// - a new game carries on from nothing.
// - a state made in the last moments before the app was closed is on no run to the letter. It gets
//   what was on file for the run that was cut off there, and what the state itself shows to have
//   happened since; unless that accounts for everything, the record says that something may be missing;
// - in a very long game the oldest moments are dropped. A state from then is known by its time alone.
// Nothing is guessed. Where several runs may be the right one, only what they have in common is taken;
// where none is, nothing; and `partial` says that something may be missing.
//
// Only events of real play reach it: what a panel shows or asks for never does.

import type { HookEvent } from "../../companion-kit/src/memory/source.ts";
import { MARKS, crossing } from "./story.ts";
import { EVENT } from "./watch.ts";

export type Item =
  /** A square walked: its floor plan, place and four sides ("owdo": open, wall, door). */
  | { t: "s"; f: number; k: string; x: number; y: number; w: string }
  /** The party went on from this square to another floor plan or area. */
  | { t: "x"; f: number; k: string; x: number; y: number; to: string }
  /** An area entered. */
  | { t: "a"; f: number; n: string }
  /** A map that is another place from now on (a boarded ship). */
  | { t: "c"; f: number; m: string }
  /** A journal line; for a fight won, `say` names the foes. */
  | { t: "j"; f: number; id: string; say: string };

interface Run {
  id: number;
  /** The playthrough's tag and the frames this run covers. */
  tag: string;
  from: number;
  to: number;
  /** The run it carries on from and how many of that run's items had happened. */
  after: [run: number, items: number] | null;
  items: Item[];
  /** Frame and state (place and progress) by turns, whenever the state changed; only for as long as the run knows no moments, which say more. */
  states: number[];
  /** The moments of play, nine letters for every change (see `WIDE`), counted from `gone` or, without it, from `from`. */
  moments?: string;
  /** The moments before this frame were dropped. */
  gone?: number;
  /** All that was so in the last frame the record heard of and that a panel tells of (watch.ts `shownIn`). */
  end?: string;
  /** Which save (its number) each slot of the cartridge held when the run began. */
  slots?: Record<string, number>;
  /** Begun from a save or a state that this record had not seen, or not for certain. */
  partial?: true;
  /** The app was closed on it: it may have gone on a little longer than was written down. */
  cut?: true;
}

export interface Kept {
  version: 1;
  runs: Run[];
  now: number;
  /** The game's own saves: slot and check sums, run, items, and the save's number and frame. Oldest first. */
  saves: Save[];
  /** Which save (its number) each slot of the cartridge holds now. */
  slots?: Record<string, number>;
}

/** What has come since the whole record was kept: small enough to be kept every second. */
export interface Latest {
  version: 1;
  /** The run that was under way in the whole record, how many of its items that holds, and the frame of its last moment. */
  had: [run: number, items: number, frame: number];
  /** That run from there on, and all that began after it. */
  runs: Run[];
  now: number;
  saves: Save[];
  slots: Record<string, number>;
}

type Save = [save: string, run: number, items: number, n?: number, frame?: number];

/** How many of its latest saves are remembered for each slot, besides those a slot still holds (an older one may come back with a copied save file). */
const SAVES = 40;
/** The latest runs kept though no save and no later run needs them, so that a saved state from them still finds its record: those whose whole past is known, and the others. */
const LOOSE_RUNS = 2000;
const LOOSE_PARTIAL = 100;
/** The most states kept for one run (two numbers each). */
const STATES = 6000;
/** The most letters of moments in all: over forty hours of play. A file may hold 8 MB on the PC, so there are fewer when the rest is large. */
const MOMENTS = 4_000_000;
const ALL = 7_000_000;
const OFTEN = 200_000;
/** The most grounds remembered for one run: hours of play, and a rewind goes back minutes. */
const GROUNDS = 40_000;
/** About the letters an item and a run take in a file. */
const ITEM = 80;
const RUN = 200;
/** A saved state may be a few frames older or newer than the run's own last and first event. */
const SLACK = 8;
/** How long a run may have gone on after it was last written down, though some of the writings (companion.ts) came to nothing. */
const LOST = 600;
/** For so long nothing can have come and gone unheard when all is as it was, and one thing at most when it is not: a step takes 80 frames. */
const SAME = 330;
const ONE = 150;

export interface JournalPart {
  title: string;
  lines: string[];
}

export interface PlanSquare {
  x: number;
  y: number;
  w: string;
  /** Where the party went on to from here. */
  to?: string;
}

export interface Plan {
  key: string;
  title: string;
  squares: PlanSquare[];
}

const names = new Map(MARKS.map((m) => [m.id, m.say]));

/** The journal a list of items makes: one part for each stay in an area, oldest first. */
function journalOf(items: readonly Item[]): JournalPart[] {
  const parts: JournalPart[] = [];
  let won = 0;
  let foes: string[] = [];
  const part = (title: string): JournalPart => {
    const p = { title, lines: [] };
    parts.push(p);
    return p;
  };
  const fights = (): void => {
    if (won) parts.at(-1)?.lines.push(`Won ${won === 1 ? "a fight" : `${won} fights`}${foes.length ? `: ${foes.join(", ")}` : ""}.`);
    won = 0;
    foes = [];
  };
  for (const item of items) {
    if (item.t === "a") {
      fights();
      part(item.n);
    } else if (item.t === "j") {
      const p = parts.at(-1) ?? part("On the way");
      if (item.id === "won") {
        won++;
        for (const foe of item.say.split(", ")) if (foe && !foes.includes(foe)) foes.push(foe);
        continue;
      }
      fights();
      p.lines.push(item.say || names.get(item.id) || "");
    }
  }
  fights();
  // Up and down a ladder with nothing to tell says nothing: such a stay is left out, but for the place's first and the one now.
  const told = new Set<string>();
  return parts.filter((p, i) => {
    const first = !told.has(p.title);
    told.add(p.title);
    return first || p.lines.length > 0 || i === parts.length - 1;
  });
}

/** The floor plans a list of items makes, in the order first entered. */
function plansOf(items: readonly Item[]): Plan[] {
  const out = new Map<string, { title: string; at: Map<number, PlanSquare> }>();
  let title = "";
  for (const item of items) {
    if (item.t === "a") title = item.n;
    else if (item.t === "c") {
      for (const key of [...out.keys()]) if (key.split(":")[0] === item.m) out.delete(key);
    } else if (item.t === "s") {
      let plan = out.get(item.k);
      if (!plan) out.set(item.k, (plan = { title, at: new Map() }));
      const at = item.y * 16 + item.x;
      plan.at.set(at, { ...plan.at.get(at), x: item.x, y: item.y, w: item.w });
    } else if (item.t === "x") {
      const square = out.get(item.k)?.at.get(item.y * 16 + item.x);
      if (square) square.to = item.to;
    }
  }
  return [...out].map(([key, p]) => ({
    key,
    title: p.title,
    squares: [...p.at.values()].sort((a, b) => a.y - b.y || a.x - b.x),
  }));
}

/** The journal's lines that no mark of the story names. */
const NEWS = new Set(["won", "away", "joined", "left", "died", "level", "crossing"]);

const isCount = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;
const isWord = (v: unknown): v is string => typeof v === "string";
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
/** Whether an object has these keys, maybe those, and no other: another may be a later version's. */
const hasKeys = (v: Record<string, unknown>, must: string[], may: string[] = []): boolean =>
  must.every((k) => k in v) && Object.keys(v).every((k) => must.includes(k) || may.includes(k));
const isSlots = (v: unknown): boolean => isObject(v) && Object.values(v).every(isCount);

/** Whether an item read back is one this version writes. */
function isItem(i: unknown): i is Item {
  if (!isObject(i) || !isCount(i.f)) return false;
  const square = isWord(i.k) && isCount(i.x) && i.x < 16 && isCount(i.y) && i.y < 16;
  switch (i.t) {
    case "s":
      return hasKeys(i, ["t", "f", "k", "x", "y", "w"]) && square && isWord(i.w) && /^[owd]{4}$/.test(i.w);
    case "x":
      return hasKeys(i, ["t", "f", "k", "x", "y", "to"]) && square && isWord(i.to);
    case "a":
      return hasKeys(i, ["t", "f", "n"]) && isWord(i.n);
    case "c":
      return hasKeys(i, ["t", "f", "m"]) && isWord(i.m);
    case "j":
      return (
        hasKeys(i, ["t", "f", "id", "say"]) &&
        isWord(i.id) &&
        isWord(i.say) &&
        (names.has(i.id) || (NEWS.has(i.id) && (i.say !== "" || i.id === "won")))
      );
    default:
      return false;
  }
}

const isMoments = (v: unknown): boolean => isWord(v) && v.length % WIDE === 0 && /^[\w-]*$/.test(v);

/** Whether a record read back is whole: every part known, and every run after one that is there. */
function isWhole(k: unknown): k is Kept {
  if (!isObject(k) || k.version !== 1 || !hasKeys(k, ["version", "runs", "now", "saves"], ["slots"])) return false;
  if (!Array.isArray(k.runs) || !Array.isArray(k.saves) || !(k.slots === undefined || isSlots(k.slots))) return false;
  const lengths = new Map<unknown, number>();
  for (const r of k.runs as unknown[]) {
    if (
      !isObject(r) ||
      !hasKeys(r, ["id", "tag", "from", "to", "after", "items", "states"], ["partial", "moments", "gone", "end", "slots", "cut"])
    )
      return false;
    if (!isCount(r.id) || lengths.has(r.id) || !isWord(r.tag) || !isCount(r.from) || !isCount(r.to)) return false;
    if (!Array.isArray(r.items) || !r.items.every(isItem)) return false;
    if (!Array.isArray(r.states) || r.states.length % 2 || !r.states.every((n) => Number.isSafeInteger(n))) return false;
    if (!(r.moments === undefined || isMoments(r.moments)) || !(r.gone === undefined || isCount(r.gone))) return false;
    if (!(r.end === undefined || isWord(r.end))) return false;
    if (
      !(r.slots === undefined || isSlots(r.slots)) ||
      ![undefined, true].includes(r.partial as true) ||
      ![undefined, true].includes(r.cut as true)
    )
      return false;
    // Runs are kept in the order they began, so none can lead back to itself.
    const a = r.after;
    if (a !== null && !(Array.isArray(a) && a.length === 2 && isCount(a[1]) && a[1] <= (lengths.get(a[0]) ?? -1))) return false;
    lengths.set(r.id, r.items.length);
  }
  return (
    lengths.has(k.now) &&
    (k.saves as unknown[]).every(
      (s) =>
        Array.isArray(s) &&
        (s.length === 3 || s.length === 5) &&
        isWord(s[0]) &&
        s.slice(2).every(isCount) &&
        s[2] <= (lengths.get(s[1]) ?? -1),
    )
  );
}

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const VALUES = new Uint8Array(128);
for (let i = 0; i < 64; i++) VALUES[LETTERS.charCodeAt(i)] = i;
/** Letters for one change of moment: two for the frames since the one before, four for what happened, three for how the team came there. */
const WIDE = 9;
const FAR = 4095;
function letters(n: number, count: number): string {
  let out = "";
  for (let i = 0; i < count; i++) out = LETTERS[(n >>> (6 * i)) & 63] + out;
  return out;
}
function short(text: string, count: number): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return letters(h ^ (h >>> 15), count);
}
/** Seven letters that stand for a moment. */
function wordOf(moment: string): string {
  const [what, how] = moment.split(".");
  const last = how === undefined ? "AAA" : short(how, 3);
  return short(what, 4) + (how !== undefined && last === "AAA" ? "AAB" : last);
}
/** The frames gone by, as an entry tells them. */
const gap = (moments: string, i: number): number => VALUES[moments.charCodeAt(i)] * 64 + VALUES[moments.charCodeAt(i + 1)];
/** An entry, and before it as many more as it takes to tell of a long time. */
function entry(frames: number, word: string, old: string): string {
  let out = "";
  for (; frames > FAR; frames -= FAR) out += letters(FAR, 2) + (old || word);
  return out + letters(Math.max(0, frames), 2) + word;
}
/** The frame of the last moment a run knows. */
function lastTold(run: Run): number {
  let at = run.gone ?? run.from;
  for (let i = 0; i < (run.moments?.length ?? 0); i += WIDE) at += gap(run.moments!, i);
  return at;
}

/** The moment a run was at in a frame, the one before that frame, and the first change after it; null for what it does not know. */
function momentsAt(run: Run, frame: number): { now: string | null; before: string | null; next: { frame: number; word: string } | null } {
  const m = run.moments ?? "";
  let at = run.gone ?? run.from;
  let now: string | null = null;
  let before: string | null = null;
  for (let i = 0; i < m.length; i += WIDE) {
    at += gap(m, i);
    const word = m.slice(i + 2, i + WIDE);
    if (at > frame) return { now, before, next: { frame: at, word } };
    now = word;
    if (at < frame) before = word;
  }
  return { now, before, next: null };
}

/** The moments a run knows after a frame, counted from that frame. */
function momentsAfter(run: Run, frame: number): string {
  const m = run.moments ?? "";
  let at = run.gone ?? run.from;
  for (let i = 0; i < m.length; i += WIDE) {
    at += gap(m, i);
    if (at > frame) return entry(at - frame, m.slice(i + 2, i + WIDE), i ? m.slice(i - WIDE + 2, i) : "") + m.slice(i + WIDE);
  }
  return "";
}

/** What is so in a frame (watch.ts `shownIn`), in its parts; null for a record that was not told. */
function partsOf(
  shown: string,
): { area: string; next?: string; place: string; x: number; y: number; people: string; doing: string } | null {
  const p = shown.split("|");
  if (p.length !== 6) return null;
  const [x, y] = p[2].split(",").map(Number);
  const [area, next] = p[0].split(">");
  return { area, next, place: p[1], x, y, people: p[4], doing: p[5] };
}

/** A moment's word without its last part, which says how the team came to stand where it stands (watch.ts). */
const roughly = (word: string): string => word.slice(0, 4);

/** What a loaded state or a rewind says of itself. */
interface Loaded {
  frame: number;
  moment: string;
  state: number;
  /** True when the game waits for a step: only then does `state` count against a run that knows no moments. */
  still: boolean;
  /** All but the fight (watch.ts `groundOf`). */
  ground?: string;
}

/** How well a run fits: exactly in that frame, exactly in the one before, the same but for how the team came there, by place and progress alone, only by the time, by the time though the last place noted was another, or by the time alone because its moments were dropped. */
const FITS = { exact: 9, before: 8, early: 7, rough: 6, roughBefore: 5, place: 4, time: 3, elsewhere: 2, faded: 1, no: 0 } as const;

const alike = (a: Item, b: Item): boolean => a === b || JSON.stringify({ ...a, f: 0 }) === JSON.stringify({ ...b, f: 0 });
/** All that a list of items shows, in one text. */
const outline = (items: Item[]): string => JSON.stringify([plansOf(items), journalOf(items)]);

interface Base {
  had: Latest["had"];
  /** Letters of moments its last run had; -1 when some have been dropped since. */
  letters: number;
  /** The number of its last save. */
  save: number;
}
const NOTHING: Base = { had: [0, 0, 0], letters: 0, save: 0 };
/** Once so many letters have come, `latest` begins from the newer whole record at once. */
const MUCH = 60_000;

export class PlayRecord {
  private runs = new Map<number, Run>();
  private run!: Run;
  private saves: Save[] = [];
  /** What the cartridge's slots hold now: the number of each save. */
  private slots: Record<string, number> = {};
  private nextId = 1;
  private tag = "";
  /** A jump in time whose run is not yet found: the frame it went to. */
  private jump: number | null = null;
  /** Set by anything worth keeping; the companion clears it when it has kept the record. */
  changed = false;
  /** Rises with every change a panel would show. */
  version = 0;
  private lineAt = -1;
  private line: Item[] = [];
  private plansAt = -1;
  private planList: Plan[] = [];
  private partsAt = -1;
  private parts: JournalPart[] = [];
  /** The last moment told in the run under way: its frame and its word. */
  private told = 0;
  private word = "";
  /** Letters of moments in all runs, about, and at how many it is time to count them and drop some. */
  private letters = 0;
  private count = OFTEN;
  /** About how many letters have come since the whole record was kept. */
  grown = 0;
  /** What the whole record last kept holds, and the one before it; `latest` tells what came after the older of the two, so that it goes with either. */
  private base: Base = NOTHING;
  private older: Base = NOTHING;
  /** Only for as long as the page is open, as a rewind goes back no further: what each run stood on and from which frame, and the run that was played before it. */
  private grounds = new Map<number, { f: number; ground: string }[]>();
  private played = new Map<number, number>();
  /** The last square, for the way out of it. */
  private last: { k: string; x: number; y: number } | null = null;

  constructor() {
    this.begin(null, 0, false);
    this.changed = false;
  }

  private begin(after: Run["after"], frame: number, partial: boolean): void {
    // A run in which nothing happened, and that no loaded moment could be found in, is let go; a run
    // that would carry on from it carries on from where it began itself.
    const old = this.run;
    let before: number | undefined = old?.id;
    if (old && old.items.length === 0 && (old.to - old.from < 4 || !old.moments) && !this.saves.some(([, r]) => r === old.id)) {
      this.runs.delete(old.id);
      before = this.played.get(old.id);
      this.played.delete(old.id);
      this.grounds.delete(old.id);
      if (after?.[0] === old.id) {
        after = old.after;
        partial ||= old.partial === true;
      }
    }
    this.run = {
      id: this.nextId++,
      tag: this.tag,
      from: frame,
      to: frame,
      after,
      items: [],
      states: [],
      slots: { ...this.slots },
      ...(partial ? { partial: true as const } : {}),
    };
    this.runs.set(this.run.id, this.run);
    if (before !== undefined) this.played.set(this.run.id, before);
    this.told = frame;
    this.word = "";
    this.grown += RUN;
    this.last = null;
    this.version++;
    this.changed = true;
    this.prune();
  }

  /** Everything that happened on the line of play a run ends. */
  private follow(run: Run): Item[] {
    const parts: Item[][] = [run.items];
    let after = run.after;
    for (let guard = 0; after && guard < 10_000; guard++) {
      const before = this.runs.get(after[0]);
      if (!before) break;
      parts.push(before.items.slice(0, after[1]));
      after = before.after;
    }
    return parts.reverse().flat();
  }

  /** The current line of play. */
  items(): Item[] {
    if (this.lineAt !== this.version) {
      this.line = this.follow(this.run);
      this.lineAt = this.version;
    }
    return this.line;
  }

  /** True between a jump in time and the first news from the moment it went to: what is on record may still lie ahead of it. */
  get finding(): boolean {
    return this.jump !== null;
  }

  /** True when the line began from a save or state the record had not seen. */
  get partial(): boolean {
    let run: Run | undefined = this.run;
    for (let guard = 0; run && guard < 10_000; guard++) {
      if (run.partial) return true;
      run = run.after ? this.runs.get(run.after[0]) : undefined;
    }
    return false;
  }

  private add(item: Item): void {
    this.run.items.push(item);
    this.grown += ITEM;
    this.version++;
    this.changed = true;
  }

  /** How well a run fits a loaded moment, and the frame of the run it fits. */
  private fit(run: Run, at: Loaded): { fits: number; frame: number } {
    const { frame, moment } = at;
    const no = { fits: FITS.no, frame };
    if (run.tag !== this.tag || frame < run.from - SLACK) return no;
    // Past the end of what is written down; only a run the app was closed on can have gone on.
    const after = frame > run.to + (run.cut ? 0 : SLACK);
    if (after && !run.cut) return no;
    const word = moment && wordOf(moment);
    const known = momentsAt(run, frame);
    const now = moment ? known.now : null;
    if (now !== null) {
      // A rewind ends with one frame in which no button is held; where the player held one, the frame before still fits.
      const before = known.before ?? now;
      if (now === word) return { fits: FITS.exact, frame };
      if (before === word) return { fits: FITS.before, frame: frame - 1 };
      // Or the button let go for that frame brought on early what comes next.
      if (known.next?.word === word) return { fits: FITS.early, frame: known.next.frame };
      if (roughly(now) === roughly(word)) return { fits: FITS.rough, frame };
      if (roughly(before) === roughly(word)) return { fits: FITS.roughBefore, frame: frame - 1 };
      return after && frame <= run.to + LOST ? { fits: FITS.time, frame } : no;
    }
    // Its moments from then were dropped.
    if (run.gone !== undefined) return after ? no : { fits: FITS.faded, frame };
    // It never knew any.
    let then: number | null = null;
    for (let i = 0; i < run.states.length && run.states[i] <= frame; i += 2) then = run.states[i + 1];
    if (then !== null && then === at.state) return { fits: FITS.place, frame };
    if (then !== null && at.still) return no;
    if (after && frame > run.to + LOST) return no;
    return { fits: then === null || after ? FITS.time : FITS.elsewhere, frame };
  }

  /** The place in the record a loaded moment came from; the run when that is certain; and the run the app was closed on when only the time after its end speaks for it. */
  private momentAt(at: Loaded): { after: Run["after"]; on: Run | null; cut: Run | null } {
    const all = [...this.runs.values()].map((run) => ({ run, ...this.fit(run, at) })).filter((r) => r.fits !== FITS.no);
    if (all.every((r) => r.fits < FITS.roughBefore)) {
      const after = this.rewound(at);
      if (after) return { after, on: this.runs.get(after[0])!, cut: null };
    }
    const faded = all.filter((r) => r.fits === FITS.faded);
    const best = Math.max(...all.map((r) => r.fits));
    let found = all.filter((r) => r.fits === best);
    if (best < FITS.before) {
      // Not to the letter: a run that only the time speaks for may be the right one too, but for those the found ones carry on from.
      const before = new Set<number>();
      for (const { run } of found) for (let r = run.after; r; r = this.runs.get(r[0])?.after ?? null) before.add(r[0]);
      found = [...all.filter((r) => r.fits === FITS.time && best > FITS.time && !before.has(r.run.id)), ...found];
    }
    // A shorter go at a longer one's own walk is no other walk.
    if (best > FITS.place)
      found = found.filter(
        (one) => one.frame <= one.run.to || !found.some((o) => o.run !== one.run && o.frame <= o.run.to && this.goesOn(o.run, one.run)),
      );
    // One whose moments then are not known any more may be the right one too, however well another fits.
    if (best > FITS.faded) found = [...faded, ...found];
    const { after, sure } = this.common(
      found.map(({ run, frame }) => {
        const n = run.items.findIndex((i) => i.f > frame);
        return [run.id, n < 0 ? run.items.length : n];
      }),
    );
    const last = found.at(-1)?.run ?? null;
    return { after, on: sure && best > FITS.faded ? last : null, cut: best === FITS.time && at.frame > last!.to ? last : null };
  }

  /** The place in the play just seen that a moment no run knows was rewound to; null when it is not of that play. */
  private rewound({ frame, ground }: Loaded): Run["after"] {
    let run: Run | undefined = this.run;
    while (run && frame < run.from) run = this.runs.get(this.played.get(run.id) ?? -1);
    if (!run || !ground || run.tag !== this.tag || frame > run.to + SLACK) return null;
    const known = this.grounds.get(run.id) ?? [];
    for (const f of [frame, frame - 1]) {
      if (known.findLast((g) => g.f <= f)?.ground !== ground) continue;
      const n = run.items.findIndex((i) => i.f > f);
      return [run.id, n < 0 ? run.items.length : n];
    }
    return null;
  }

  /**
   * What is so in a loaded state against the end of the run the app was closed on: true when that
   * accounts for all that can have happened between, which is then noted.
   */
  private wentOn(run: Run, at: Loaded, f: Record<string, string>): boolean {
    const step = (): void => {
      if (f.here) this.square(at.frame, JSON.parse(f.here));
    };
    const gone = at.frame - run.to;
    const end = run.end;
    const now = f.shown ?? `state ${f.state}`;
    if (end === undefined || gone > SAME) return false;
    // On the screen after a fight that was not won, that it was got away from is told a little later.
    if (end.endsWith("|over") || now.endsWith("|over")) return false;
    if (end === now) return true;
    const was = partsOf(end);
    const is = partsOf(now);
    if (!was || !is || gone > ONE) return false;
    // In the opening of a game nothing has been told yet: all there is to tell can be seen.
    if (was.area === "0") {
      step();
      return is.area === "0" || f.here !== undefined;
    }
    if (was.people !== is.people) return false;
    // Between two areas nothing is told, and at the end only that the next one was entered.
    if (was.next) {
      if (was.area === is.area && was.next === is.next) return true;
      if (is.next || is.area !== was.next || !f.place) return false;
      const say = crossing(Number.parseInt(was.area, 16), Number.parseInt(is.area, 16));
      this.area(at.frame, { ...JSON.parse(f.place), ...(say ? { say } : {}) });
      step();
      return true;
    }
    if (was.area !== is.area || was.place !== is.place) return false;
    const steps = Math.abs(was.x - is.x) + Math.abs(was.y - is.y);
    if (steps > 1 || (steps && f.here === undefined)) return false;
    // A fight that was not begun has not been won either: the same screen hands out what a search finds.
    const [before] = was.doing.split(":");
    const [after, names] = is.doing.split(":");
    if (before === "fight" && after !== "fight") {
      if (after !== "won") return false;
      this.say(at.frame, "won", names);
    }
    if (steps) step();
    return true;
  }

  /** True when a run had, by the end of a shorter one, the very same behind it. */
  private goesOn(run: Run, shorter: Run): boolean {
    const n = run.items.filter((i) => i.f <= shorter.to).length;
    return outline(this.itemsTo([run.id, n])) === outline(this.follow(shorter));
  }

  /** The beginning of a run is a place in the one before it. */
  private where([id, n]: [number, number]): [number, number] {
    for (let run = this.runs.get(id); run?.after && n === 0 && !run.partial; run = this.runs.get(id)) [id, n] = run.after;
    return [id, n];
  }

  private itemsTo(after: Run["after"]): Item[] {
    const run = after && this.runs.get(after[0]);
    return run ? this.follow({ ...run, items: run.items.slice(0, after[1]) }) : [];
  }

  /** What several places in the record that may each be the right one have in common; `sure` when that is all there is to each. */
  private common(places: [number, number][]): { after: Run["after"]; sure: boolean } {
    const all = [...new Map(places.map((p) => this.where(p)).map((p) => [p.join(), p])).values()];
    let after: Run["after"] = all.at(-1) ?? null;
    if (!after) return { after, sure: false };
    if (all.length === 1) return { after, sure: true };
    const lists = all.map((p) => this.itemsTo(p));
    // The same squares and lines, noted in a frame more or less.
    if (new Set(lists.map(outline)).size === 1) return { after, sure: true };
    const last = lists.at(-1)!;
    let same = last.length;
    for (const items of lists) {
      let n = 0;
      while (n < same && n < items.length && alike(items[n], last[n])) n++;
      same = n;
    }
    for (let over = last.length - same; after && over > 0; ) {
      const [id, n]: [number, number] = after;
      after = n >= over ? [id, n - over] : (this.runs.get(id)?.after ?? null);
      over -= Math.min(n, over);
    }
    return { after, sure: false };
  }

  /** The save a slot holds: what was last written there, or, with a save memory this record did not see written, one with those bytes. */
  private saveOf(save: string): { after: Run["after"]; sure: boolean } {
    const same = this.saves.filter(([s, run]) => s === save && this.runs.has(run));
    const last = same.find((s) => s[3] !== undefined && s[3] === this.slots[save.split(":")[0]]);
    return this.common((last ? [last] : same).map(([, run, items]) => [run, items]));
  }

  /** A saved state brings the save memory of its own moment back with it. */
  private slotsAt(run: Run | null, frame: number): void {
    this.slots = { ...run?.slots };
    if (run)
      for (const [save, id, , n, f] of this.saves) if (id === run.id && n !== undefined && f! <= frame) this.slots[save.split(":")[0]] = n;
  }

  event(ev: HookEvent): void {
    if (ev.kind === "jump") {
      this.jump = ev.frame;
      return;
    }
    if (ev.kind === "campaign") {
      if (ev.fields.id) this.tag = ev.fields.id;
      return;
    }
    if (ev.kind !== EVENT) return;
    const f = ev.fields;
    if (f.did === "new") {
      this.jump = null;
      this.begin(null, ev.frame, false);
    } else if (f.did === "restored") {
      this.jump = null;
      const { after, sure } = this.saveOf(f.save);
      this.begin(after, ev.frame, !sure);
    } else if (this.jump !== null) {
      // The first news that says which moment it is.
      if (f.state === undefined) return;
      const frame = f.at === undefined ? this.jump : Number(f.at);
      // How far the run just left had come; of one from before the app was closed only what is written down is known.
      const until = Number(f.until ?? 0);
      if (!this.run.cut && until > this.run.to && until < this.run.to + 3600) this.run.to = until;
      const at = { frame, moment: f.moment ?? "", state: Number(f.state), still: f.still === "1", ground: f.ground };
      const { after, on, cut } = this.momentAt(at);
      this.slotsAt(on, frame);
      this.jump = null;
      // Before the first place of a new game nothing has happened that could be missing.
      const fresh = f.fresh === "1";
      this.begin(fresh && !on ? null : after, frame, on === null && !fresh);
      if (cut && on && !fresh) {
        if (!this.wentOn(cut, at, f)) this.run.partial = true;
      }
    } else if (this.run.tag !== this.tag || ev.frame < this.run.to - SLACK) {
      // The console was switched on again, and neither a new game nor a restore has said which game this is.
      this.begin(null, ev.frame, true);
    }
    this.run.to = ev.frame;
    if (f.state !== undefined) this.state(ev.frame, Number(f.state));
    if (f.ground !== undefined) this.stand(f.at === undefined ? ev.frame : Number(f.at), f.ground);
    if (f.moment !== undefined) this.moment(f.at === undefined ? ev.frame : Number(f.at), f.moment);
    this.run.end = f.shown ?? (f.state === undefined ? this.run.end : `state ${f.state}`);
    switch (f.did) {
      case "back":
      case "marks":
        // Scenes the game has marked in the very frame a rewind ended in, or before the one under way then was over.
        if (!this.partial || this.run.after) for (const id of f.marks?.split(",") ?? []) this.mark(ev.frame, id);
        break;
      case "saved": {
        const n = this.lastSave() + 1;
        this.slots[f.save.split(":")[0]] = n;
        this.saves.push([f.save, this.run.id, this.run.items.length, n, ev.frame]);
        this.prune();
        this.version++;
        this.changed = true;
        break;
      }
      case "square":
        this.square(ev.frame, f);
        break;
      case "area":
        this.area(ev.frame, f);
        break;
      case "mark":
        this.mark(ev.frame, f.id);
        break;
      case "won":
        this.say(ev.frame, "won", f.foes);
        break;
      case "away":
        this.say(ev.frame, "away", f.foes ? `Got away from a fight: ${f.foes}.` : "Got away from a fight.");
        break;
      case "joined":
        this.say(ev.frame, "joined", `${f.who} joined the team.`);
        break;
      case "left":
        this.say(ev.frame, "left", `${f.who} left the team.`);
        break;
      case "died":
        this.say(ev.frame, "died", `${f.who} died.`);
        break;
      case "level":
        this.say(ev.frame, "level", `${f.who} reached level ${f.level}.`);
        break;
    }
  }

  /** Play has reached this frame: the run covers it, so a state saved here is found again. */
  seen(frame: number): void {
    if (this.jump === null && !this.run.cut && this.run.tag === this.tag && frame > this.run.to && frame < this.run.to + 3600)
      this.run.to = frame;
  }

  private state(frame: number, state: number): void {
    const s = this.run.states;
    if (this.run.moments || s.at(-1) === state) return;
    s.push(frame, state);
    if (s.length > STATES * 2) s.splice(0, STATES);
    this.changed = true;
  }

  private stand(frame: number, ground: string): void {
    const known = this.grounds.get(this.run.id) ?? [];
    this.grounds.set(this.run.id, known);
    if (known.at(-1)?.ground === ground) return;
    known.push({ f: frame, ground });
    if (known.length > GROUNDS) known.splice(0, GROUNDS / 2);
  }

  private moment(frame: number, moment: string): void {
    const word = wordOf(moment);
    if (this.word === word) return;
    const more = entry(frame - this.told, word, this.word);
    this.word = word;
    this.run.moments = (this.run.moments ?? "") + more;
    this.told = Math.max(this.told, frame);
    this.letters += more.length;
    this.grown += more.length;
    if (this.letters > this.count) this.fade();
    this.changed = true;
  }

  private lastSave(): number {
    return Math.max(0, ...this.saves.map((s) => s[3] ?? 0));
  }

  /** Drops the oldest moments when there are too many: first of runs that neither the game now nor a save comes from. */
  private fade(): void {
    let rest = 0;
    this.letters = 0;
    for (const run of this.runs.values()) {
      rest += RUN + run.items.length * ITEM + (run.end?.length ?? 0);
      this.letters += run.moments?.length ?? 0;
    }
    const most = Math.max(MOMENTS / 4, Math.min(MOMENTS, ALL - rest));
    this.count = Math.min(most, this.letters + OFTEN);
    if (this.letters <= most) return;
    this.older = { ...this.older, letters: -1 };
    this.base = { ...this.base, letters: -1 };
    // A tenth more than need be, so that it is not to be done again at once.
    let over = this.letters - most * 0.9;
    const lines = new Set<number>();
    for (const id of [this.run.id, ...this.saves.map((s) => s[1])])
      for (let run = this.runs.get(id); run && !lines.has(run.id); run = this.runs.get(run.after?.[0] ?? -1)) lines.add(run.id);
    const runs = [...this.runs.values()].filter((r) => r.moments);
    for (const run of [...runs.filter((r) => !lines.has(r.id)), ...runs.filter((r) => lines.has(r.id))]) {
      if (over <= 0) break;
      const m = run.moments!;
      const count = Math.min(m.length, Math.ceil(over / WIDE) * WIDE);
      let at = run.gone ?? run.from;
      for (let i = 0; i < count; i += WIDE) at += gap(m, i);
      run.gone = at;
      // The moment that lasted until the first one left is known still.
      run.moments = count === m.length && run !== this.run ? "" : letters(0, 2) + m.slice(count - WIDE + 2);
      over -= count;
      this.letters += run.moments.length - m.length;
    }
    this.count = Math.min(most, this.letters + OFTEN);
  }

  private mark(f: number, id: string): void {
    if (names.has(id) && !this.items().some((i) => i.t === "j" && i.id === id)) this.say(f, id, "");
  }

  private square(f: number, e: Record<string, string>): void {
    const x = Number(e.x);
    const y = Number(e.y);
    if (this.last && this.last.k !== e.key) this.wayOut(f, e.title);
    this.last = { k: e.key, x, y };
    // A deck or a cave of its own is a part of its own in the journal.
    this.enter(f, e.title);
    const known = this.plans()
      .find((p) => p.key === e.key)
      ?.squares.find((s) => s.x === x && s.y === y);
    if (known?.w !== e.sides) this.add({ t: "s", f, k: e.key, x, y, w: e.sides });
  }

  private wayOut(f: number, to: string): void {
    const { k, x, y } = this.last!;
    const known = this.plans()
      .find((p) => p.key === k)
      ?.squares.find((s) => s.x === x && s.y === y);
    if (known && known.to !== to) this.add({ t: "x", f, k, x, y, to });
  }

  private area(f: number, e: Record<string, string>): void {
    if (e.say) this.say(f, "crossing", e.say);
    if (e.fresh) {
      this.add({ t: "c", f, m: e.fresh });
      this.last = null;
    }
    // The way out of the last walked square, for a place that has none of its own.
    if (e.open) {
      if (this.last) this.wayOut(f, e.title);
      this.last = null;
    }
    this.enter(f, e.title);
  }

  private enter(f: number, title: string): void {
    const line = this.items();
    for (let i = line.length - 1; i >= 0; i--) {
      const item = line[i];
      if (item.t !== "a") continue;
      if (item.n === title) return;
      break;
    }
    this.add({ t: "a", f, n: title });
  }

  private say(f: number, id: string, say: string): void {
    this.add({ t: "j", f, id, say });
  }

  /** The journal: one part for each stay in an area, oldest first. */
  journal(): JournalPart[] {
    if (this.partsAt !== this.version) this.parts = journalOf(this.items());
    this.partsAt = this.version;
    return this.parts;
  }

  /** The floor plans walked on, in the order first entered. */
  plans(): Plan[] {
    if (this.plansAt !== this.version) this.planList = plansOf(this.items());
    this.plansAt = this.version;
    return this.planList;
  }

  /** The floor plan of the place last entered, or null. */
  lastFloor(): string | null {
    const title = this.items().findLast((i) => i.t === "a")?.n;
    return this.plans().findLast((p) => p.title === title)?.key ?? null;
  }

  /** Lets go of saves that no slot holds, now or in a saved state, and of runs nothing leads to: no save, not the current line, not one of the latest. */
  private prune(): void {
    const held = new Set<number | undefined>(Object.values(this.slots));
    for (const run of this.runs.values()) for (const n of Object.values(run.slots ?? {})) held.add(n);
    const later: Record<string, number> = {};
    this.saves = this.saves
      .reverse()
      .filter(([save, , , n]) => {
        const slot = save.split(":")[0];
        later[slot] = (later[slot] ?? 0) + 1;
        return later[slot] <= SAVES || held.has(n);
      })
      .reverse();
    const need = new Set<number>();
    const keep = (id: number | undefined): void => {
      for (; id !== undefined && !need.has(id); id = this.runs.get(id)?.after?.[0]) need.add(id);
    };
    keep(this.run.id);
    for (const [, run] of this.saves) keep(run);
    let whole = 0;
    let partial = 0;
    for (const run of [...this.runs.values()].reverse()) if (run.partial ? ++partial <= LOOSE_PARTIAL : ++whole <= LOOSE_RUNS) keep(run.id);
    for (const id of [...this.runs.keys()]) {
      if (need.has(id)) continue;
      this.runs.delete(id);
      this.grounds.delete(id);
      this.played.delete(id);
    }
  }

  save(): Kept {
    return { version: 1, runs: [...this.runs.values()], now: this.run.id, saves: this.saves, slots: this.slots };
  }

  private baseNow(): Base {
    return { had: [this.run.id, this.run.items.length, this.told], letters: this.run.moments?.length ?? 0, save: this.lastSave() };
  }

  /** The whole record was kept: before long, `latest` begins from here. */
  kept(): void {
    this.older = this.grown > MUCH ? this.baseNow() : this.base;
    this.base = this.baseNow();
    this.grown = 0;
  }

  latest(): Latest {
    const [id, items, frame] = this.older.had;
    const { letters } = this.older;
    const runs = [...this.runs.values()].filter((r) => r.id >= id);
    const [r] = runs;
    if (r?.id === id)
      runs[0] = { ...r, items: r.items.slice(items), moments: letters < 0 ? momentsAfter(r, frame) : (r.moments?.slice(letters) ?? "") };
    const saves = this.saves.filter((s) => (s[3] ?? 0) > this.older.save);
    return { version: 1, had: this.older.had, runs, now: this.run.id, saves, slots: this.slots };
  }

  /**
   * Takes back what `save` gave, and what `latest` did after it. Anything else, or a part of it, is refused:
   * false is given, what cannot be read is left out, and what was kept is not this version's to write over.
   */
  load(kept: unknown, latest?: unknown): boolean {
    // Copies: what the page holds must not change under them.
    const own = isWhole(kept) ? (JSON.parse(JSON.stringify(kept)) as Kept) : null;
    if (!own && kept !== undefined) return false;
    if (own) {
      this.take(own);
      this.base = this.older = this.baseNow();
      this.grown = 0;
    }
    if (latest === undefined) return own !== null;
    const both = together(own, latest);
    if (both) this.take(both);
    return both !== null;
  }

  private take(k: Kept): void {
    this.runs = new Map(k.runs.map((r) => [r.id, r]));
    this.grounds.clear();
    this.played.clear();
    this.saves = k.saves;
    this.slots = k.slots ?? {};
    this.nextId = Math.max(...this.runs.keys()) + 1;
    this.run = this.runs.get(k.now)!;
    this.run.cut = true;
    this.told = lastTold(this.run);
    this.word = this.run.moments?.slice(2 - WIDE) ?? "";
    this.letters = k.runs.reduce((n, r) => n + (r.moments?.length ?? 0), 0);
    this.count = this.letters + OFTEN;
    this.tag = this.run.tag;
    this.last = null;
    this.version++;
    this.changed = false;
  }
}

/** The whole record and what came after it, in one; null when the two do not go together. */
function together(whole: Kept | null, latest: unknown): Kept | null {
  if (!isObject(latest) || latest.version !== 1 || !hasKeys(latest, ["version", "had", "runs", "now", "saves", "slots"])) return null;
  const { had, runs, now, saves, slots } = JSON.parse(JSON.stringify(latest)) as Latest;
  if (!Array.isArray(had) || had.length !== 3 || !had.every(isCount) || !Array.isArray(runs) || !Array.isArray(saves)) return null;
  const all = new Map((whole?.runs ?? []).map((r) => [r.id, r]));
  // Kept before the whole record was, and so all in it.
  if (whole && isCount(now) && whole.now > now) return whole;
  for (const r of runs) {
    if (!isObject(r) || !isCount(r.id) || !Array.isArray(r.items) || !(r.moments === undefined || isMoments(r.moments))) return null;
    const w = all.get(r.id);
    if (r.id !== had[0]) {
      if (!w || w.items.length <= r.items.length) all.set(r.id, r);
      continue;
    }
    // The run that was under way: what both hold must be the same.
    if (!w || w.tag !== r.tag || w.from !== r.from || w.items.length < had[1]) return null;
    if (w.items.slice(had[1]).some((item, i) => i < r.items.length && !alike(item, r.items[i]))) return null;
    if (w.to > r.to) continue;
    w.items.push(...r.items.slice(w.items.length - had[1]));
    const more = momentsAfter({ ...r, gone: had[2] }, lastTold(w));
    if (more) w.moments = (w.moments ?? "") + more;
    all.set(w.id, { ...r, items: w.items, moments: w.moments, ...(w.gone === undefined ? {} : { gone: w.gone }) });
  }
  if (!whole && had[0] !== 0) return null;
  const last = Math.max(0, ...(whole?.saves ?? []).map((s) => s[3] ?? 0));
  const both = {
    version: 1,
    runs: [...all.values()].sort((a, b) => a.id - b.id),
    now,
    saves: [...(whole?.saves ?? []), ...saves.filter((s) => Array.isArray(s) && (s[3] ?? 0) > last)],
    slots,
  };
  return isWhole(both) ? both : null;
}
