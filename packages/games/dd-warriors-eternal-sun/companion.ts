// Warriors of the Eternal Sun: the companion's working part: the watcher's events and work-RAM
// snapshots in, what the Map panel shows out. Pure; it never writes the game's memory.
//
// Only events of play and the player's own pins change the record (record.ts). The full layout and
// the guide notes are worked out for the view and thrown away again.

import type { HookEvent } from "../../companion-kit/src/memory/source.ts";
import type { PanelLogic, PanelSetup } from "../../companion-kit/src/pagepanels.ts";
import { PAPER, choices, goalsOf, isChecked, journalOf, notesFor, paperOf, placeName } from "./guide.ts";
import type { Goal, JournalLine, Layer, NoteLevel, ShownNote } from "./guide.ts";
import { CASTLE, LAND_SIDE, beside, cellOf, groundOf, itemName, placeKey, waysOut, whereIs, wholeFloor } from "./places.ts";
import { encodeSeen, seenSquares } from "./landart.ts";
import type { Where } from "./places.ts";
import { PlayRecord, isLatest } from "./record.ts";
import type { Place } from "./record.ts";

export interface SheetSquare {
  x: number;
  y: number;
  /** Stood on; else only seen from another square, or shown by the full layout. */
  how: "walked" | "seen" | "layout";
  /** The four sides below ground ("owdh"), or the ground above it (36 marks). */
  sides?: string;
  ground?: string;
}

/** One sheet of graph paper. Squares count from the paper's own corner; `left` and `top` say where that is on the floor or the land. */
export interface SheetView {
  key: string;
  title: string;
  w: number;
  h: number;
  left: number;
  top: number;
  squares: SheetSquare[];
  ways: [x: number, y: number][];
  pins: { x: number; y: number; text: string }[];
  party: { x: number; y: number; facing: number } | null;
  walked: number;
  layer: Layer;
  /** The full layout of this place was checked in the running game. */
  checked: boolean;
  /** The full layout is on this sheet now. */
  full: boolean;
  /**
   * For the land above ground, beyond the window of squares: every square of the whole land the
   * party has seen (`encodeSeen`), and every pin and stairway on it by its square on the land, for
   * its picture.
   */
  land?: { seen: string; pins: { x: number; y: number; text: string }[]; ways: [x: number, y: number][] };
}

export interface Book {
  /** False until a game is under way, and while a loaded moment is being looked up. */
  on: boolean;
  sheet: SheetView | null;
  places: { key: string; title: string }[];
  here: string | null;
  notes: ShownNote[];
  hint: string;
  noteLevel: NoteLevel;
  journal: JournalLine[];
  goals: Goal[];
  partial: boolean;
  /** Something kept from before could not be read. It is left as it is, and a new record is kept beside it. */
  unread: boolean;
}

export const CLOSED: Book = {
  on: false,
  sheet: null,
  places: [],
  here: null,
  notes: [],
  hint: "",
  noteLevel: "off",
  journal: [],
  goals: [],
  partial: false,
  unread: false,
};

export const RECORD = "record.json";
/** The names of a record: the whole, and what has come since. The first is number 1; a later one begins beside one that cannot be read. */
const namesOf = (n: number): [whole: string, latest: string] =>
  n === 1 ? [RECORD, "latest.json"] : [`record-${n}.json`, `latest-${n}.json`];
const MOST = 99;
/** Frames between two keepings of the whole record while things happen; a save, a load, a rewind and a new game are kept at once. */
const KEEP_EVERY = 3600;
/** Frames between two keepings of what has come since: while things happen, and while nothing does. */
const LATEST_EVERY = 4;
const STILL_EVERY = 60;
/** The valley's sheet follows the party: this many squares each way. */
const WINDOW = 25;
export const PIN_LENGTH = 40;

const sidesOf = (p: Place, cell: number): string => {
  let out = "";
  for (let d = 0; d < 4; d++) {
    // North and west walls are kept with a square, south and east ones with the next square.
    const v = (p.found.get(d === 1 || d === 2 ? beside(p.w, p.h, cell, d) : cell) ?? 0) & 15;
    const wall = d === 0 || d === 2 ? v % 3 : Math.floor(v / 3);
    out += p.hidden.has(`${cell}:${d}`) ? "h" : "owd"[wall];
  }
  return out;
};

export class MapBook implements PanelLogic<Book> {
  readonly record = new PlayRecord();
  private readonly setup: PanelSetup;
  private here: Where | null = null;
  /** The land last stood on, to name it from below. */
  private land: number | null = null;
  /** A place the player turned to, until the party moves to another. */
  private looking: string | null = null;
  private keptAt = -Infinity;
  private latestAt = -Infinity;
  /** The frame of the last look. */
  private seen = 0;
  /** Something has come since the whole record was kept. */
  private grown = false;
  /** The files it is kept in, and whether the second is there. */
  private names = namesOf(1);
  private pair = false;
  /** False on the title, where the record still holds the last game played. */
  private begun = false;
  private unread = false;
  private readonly grounds = new Map<number, string>();

  constructor(setup: PanelSetup) {
    this.setup = setup;
    this.open(setup.kept);
  }

  /** Takes up the latest record there is. One that cannot be read whole is never written over: the next free number is used from then on. */
  private open(kept: PanelSetup["kept"]): void {
    let n = MOST;
    while (n > 1 && namesOf(n).every((name) => kept[name] === undefined)) n--;
    const [whole, latest] = namesOf(n).map((name) => kept[name]);
    const there = whole !== undefined || latest !== undefined;
    if (there) {
      const pair = (whole as { pair?: unknown } | null | undefined)?.pair === true;
      // A file the page itself could not read is missing here, though the other one tells of it.
      const read = this.record.load(whole, latest);
      this.unread = !read || (latest === undefined ? pair : !isLatest(latest));
    }
    // Of a number with nothing to be read in either file only this is known: the page will not write there.
    const beside = there ? n + 1 : n;
    let free = beside;
    while (free <= MOST && !namesOf(free).every((name) => this.isFree(name))) free++;
    // A page that keeps nothing at all has no free one.
    if (free > MOST) free = beside;
    this.unread ||= free > beside;
    this.pair = !this.unread && latest !== undefined;
    this.names = namesOf(there && !this.unread ? n : free);
  }

  /** Whether the page would write this name: it turns a value into text only then. Nothing is written. */
  private isFree(name: string): boolean {
    let asked = false;
    try {
      this.setup.keep(name, {
        toJSON() {
          asked = true;
          throw new Error("only asked");
        },
      });
    } catch {
      // Another keeper than the page's lets it through.
    }
    return asked;
  }

  event(ev: HookEvent): void {
    this.record.event(ev);
    if (ev.kind === "jump" || ["loaded", "new", "ended"].includes(ev.fields.did)) {
      this.here = this.looking = null;
      this.begun = false;
    }
    if (ev.fields.did === "here") this.begun = true;
    // The console may be switched off right after a save, and a new line of play must not be taken for the one before.
    if (ev.fields.did === "saved" || this.record.forked) this.keep(ev.frame);
    // All that a frame told is in: kept now, as the page may not look again for a second of play when it runs fast.
    else if (ev.fields.last && this.record.changed) this.keepNews(ev.frame);
  }

  act(action: unknown): void {
    const a = action as { look?: unknown; pin?: { place?: unknown; x?: unknown; y?: unknown; text?: unknown } } | null;
    if (!a || typeof a !== "object") return;
    if (a.look === null) this.looking = null;
    else if (typeof a.look === "string" && this.record.line.places.has(a.look)) this.looking = a.look;
    const pin = a.pin;
    if (pin && typeof pin.place === "string" && typeof pin.text === "string" && Number.isInteger(pin.x) && Number.isInteger(pin.y)) {
      const place = this.record.line.places.get(pin.place);
      const x = pin.x as number;
      const y = pin.y as number;
      if (!place || x < 0 || y < 0 || x >= place.w || y >= place.h) return;
      this.record.pin(pin.place, y * place.w + x, pin.text.trim().slice(0, PIN_LENGTH));
      // Kept at once: nothing else tells of it.
      if (this.record.changed) this.keepNews(this.seen);
    }
  }

  observe(ram: Uint8Array, frame = 0): Book {
    this.record.seen(frame);
    this.seen = frame;
    const since = Math.abs(frame - this.latestAt);
    if (this.record.changed ? since >= LATEST_EVERY : this.begun && since >= STILL_EVERY) {
      this.keepNews(frame);
    }
    const line = this.record.line;
    if (!this.begun || this.record.finding || !line.places.size) return CLOSED;
    const now = whereIs(ram);
    // Only a square the record holds: while a stairway or a load is under way the numbers are half changed.
    if (now && line.places.get(placeKey(now))?.walked.has(cellOf(now))) {
      if (this.here && placeKey(this.here) !== placeKey(now)) this.looking = null;
      this.here = now;
      if (now.kind === "land") this.land = now.land;
    }
    if (this.looking && !line.places.has(this.looking)) this.looking = null;
    const here = this.here && placeKey(this.here);
    const key = this.looking ?? here ?? [...line.places.keys()].at(-1)!;
    const place = line.places.get(key)!;
    const sheet = place.w ? (key === "land" ? this.landSheet(place) : this.floorSheet(place, ram)) : null;
    return {
      on: true,
      sheet,
      places: [...line.places.keys()].map((k) => ({ key: k, title: k === "land" ? "Above ground" : placeName(k) })),
      here,
      ...notesFor(key, place.w, place.walked, choices.notes),
      noteLevel: choices.notes,
      journal: journalOf(line, (type) => itemName(this.setup.rom, type)),
      goals: goalsOf(line),
      partial: this.record.partial,
      unread: this.unread,
    };
  }

  private keepNews(frame: number): void {
    this.grown ||= this.record.changed;
    if (this.grown && Math.abs(frame - this.keptAt) >= KEEP_EVERY) this.keep(frame);
    else this.keepLatest(frame);
  }

  private keep(frame: number): void {
    // Each tells that the other should be there.
    if (!this.pair) this.keepLatest(frame);
    this.setup.keep(this.names[0], { ...this.record.save(), pair: true });
    this.record.saved();
    this.record.forked = this.grown = false;
    this.keptAt = this.latestAt = frame;
  }

  private keepLatest(frame: number): void {
    this.setup.keep(this.names[1], this.record.latest());
    this.record.changed = false;
    this.pair = true;
    this.latestAt = frame;
  }

  private floorSheet(p: Place, ram: Uint8Array): SheetView {
    const at = this.here?.kind === "floor" && placeKey(this.here) === p.key ? this.here : null;
    const checked = isChecked(p.key);
    const layout = choices.map === "full" && checked && at ? wholeFloor(ram, at) : null;
    const squares: SheetSquare[] = [];
    const paper = paperOf(p.key);
    const [left, top] = paper ?? [0, 0];
    const add = (cell: number, how: SheetSquare["how"], sides: string) =>
      squares.push({ x: (cell % p.w) - left, y: Math.floor(cell / p.w) - top, how, sides });
    if (layout) for (const [cell, sides] of layout) if (!p.walked.has(cell)) add(cell, "layout", sides);
    for (const [cell, v] of p.found) if (v & 16 && !p.walked.has(cell) && !layout?.has(cell)) add(cell, "seen", sidesOf(p, cell));
    for (const cell of p.walked) {
      add(cell, "walked", layout?.get(cell) ?? sidesOf(p, cell));
    }
    const ways = new Set(p.ways);
    if (layout && at)
      for (const cell of waysOut(ram, at.w)) if ([0, 1, 2, 3].some((d) => layout.has(beside(p.w, p.h, cell, d)))) ways.add(cell);
    return {
      ...this.common(p, squares, left, top, paper ? PAPER : p.w, paper ? PAPER : p.h, ways),
      title: placeName(p.key),
      party: at ? { x: at.x - left, y: at.y - top, facing: at.facing } : null,
      layer: choices.map,
      checked,
      full: layout !== null,
    };
  }

  private common(p: Place, squares: SheetSquare[], left: number, top: number, w: number, h: number, ways: Iterable<number>) {
    const inside = (cell: number) => {
      const x = (cell % p.w) - left;
      const y = Math.floor(cell / p.w) - top;
      return x >= 0 && y >= 0 && x < w && y < h ? ([x, y] as [number, number]) : null;
    };
    return {
      key: p.key,
      w,
      h,
      left,
      top,
      squares,
      walked: p.walked.size,
      ways: [...ways].map(inside).filter((c) => c !== null),
      pins: [...p.pins].flatMap(([cell, text]) => {
        const at = inside(cell);
        return at ? [{ x: at[0], y: at[1], text }] : [];
      }),
    };
  }

  private ground(cell: number): string | undefined {
    const rom = this.setup.rom;
    if (!rom) return undefined;
    let g = this.grounds.get(cell);
    if (!g) this.grounds.set(cell, (g = groundOf(rom, cell % LAND_SIDE, Math.floor(cell / LAND_SIDE))));
    return g;
  }

  /** The seen squares of the land as text, worked out again only when another square was walked. */
  private seenOf(p: Place): string {
    const had = this.seenText;
    if (had && had.place === p && had.walked === p.walked.size) return had.text;
    const text = encodeSeen(seenSquares(p.walked));
    this.seenText = { place: p, walked: p.walked.size, text };
    return text;
  }
  private seenText: { place: Place; walked: number; text: string } | null = null;

  private landSheet(p: Place): SheetView {
    const at = this.here?.kind === "land" ? this.here : null;
    const last = [...p.walked].at(-1) ?? 0;
    const cx = at ? at.x : last % LAND_SIDE;
    const cy = at ? at.y : Math.floor(last / LAND_SIDE);
    const inCastle = cx >= CASTLE.x && cy >= CASTLE.y && cx < CASTLE.x + CASTLE.w && cy < CASTLE.y + CASTLE.h;
    const clamp = (v: number) => Math.max(0, Math.min(LAND_SIDE - WINDOW, v - (WINDOW >> 1)));
    const [left, top, w, h] = inCastle ? [CASTLE.x, CASTLE.y, CASTLE.w, CASTLE.h] : [clamp(cx), clamp(cy), WINDOW, WINDOW];
    const full = choices.map === "full" && inCastle && this.setup.rom !== null;
    const squares: SheetSquare[] = [];
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const cell = (top + y) * LAND_SIDE + left + x;
        const walked = p.walked.has(cell);
        if (walked || full) squares.push({ x, y, how: walked ? "walked" : "layout", ground: this.ground(cell) });
      }
    return {
      ...this.common(p, squares, left, top, w, h, p.ways),
      title: inCastle ? placeName("land", 0) : placeName("land", at ? at.land : this.land === 0 ? 1 : this.land),
      party: at ? { x: at.x - left, y: at.y - top, facing: -1 } : null,
      layer: choices.map,
      checked: inCastle,
      full,
      land: {
        seen: this.seenOf(p),
        pins: [...p.pins].map(([cell, text]) => ({ x: cell % LAND_SIDE, y: Math.floor(cell / LAND_SIDE), text })),
        ways: [...p.ways].map((cell) => [cell % LAND_SIDE, Math.floor(cell / LAND_SIDE)]),
      },
    };
  }
}
