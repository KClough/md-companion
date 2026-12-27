// The game list's own logic, with no page in it: the categories and their counts, the order, the
// jump from letter to letter, the search and its block of letters, what each press does, and the
// line at the foot that names the controls. listpage.ts draws it and hands it the presses.

import { LEVELS } from "../games/levels.ts";
import type { Level } from "../games/levels.ts";
import { titleKey } from "../player/chooser.ts";
import { button, says } from "./foot.ts";
import type { Control, Device } from "./foot.ts";
import type { PadPress } from "./nav.ts";

/** One game as the list shows it. */
export interface ListEntry {
  id: string;
  title: string;
  /** What the game adds ("Widescreen + Tweaks"); "" for none. */
  tag: string;
  /** A copy's short note; "" for a verified copy. */
  note: string;
  /** How ready its extras are; null for a game nobody has worked on, or a copy that gets none of them. */
  level: Level | null;
  /** Time played ("6:40"); "" for none. */
  time: string;
  /** With more than one copy: one line each, best first. */
  copies?: { label: string; href: string }[];
  /** Left out of the list by the player, and shown now because they asked. */
  hidden?: boolean;
}

export type Category = "All" | Level;
export type Sort = "title" | "recent";
/**
 * Where the presses go: the list; the block of letters of a search; the games it found, beside the
 * block; or those games while the name is typed on a keyboard, the PC's or the system's own.
 */
export type Mode = "list" | "letters" | "found" | "typing";

export const CATEGORY_KEY = "psc.list.category";
export const SORT_KEY = "psc.list.sort";
export const SORTS: Record<Sort, string> = { title: "A to Z", recent: "Recently played" };

/** What a press asks for. */
export type Action =
  | "up"
  | "down"
  | "left"
  | "right"
  | "pageUp"
  | "pageDown"
  | "prevTab"
  | "nextTab"
  | "prevLetter"
  | "nextLetter"
  | "choose"
  | "search"
  | "toFound"
  | "drop"
  | "back"
  | "menu";

/** What the page has to do after a press; anything else the list did by itself. */
export type Effect = { play: ListEntry } | { drop: ListEntry } | "menu" | null;

const ON_LIST: Partial<Record<PadPress, Action>> = {
  up: "up",
  down: "down",
  a: "choose",
  start: "choose",
  x: "drop",
  y: "search",
  l1: "prevTab",
  r1: "nextTab",
  l2: "prevLetter",
  r2: "nextLetter",
  select: "menu",
};
/** What each button does, by where the presses go. The foot names no button that is not here. */
export const PAD_ACTIONS: Record<Mode, Partial<Record<PadPress, Action>>> = {
  list: ON_LIST,
  letters: { up: "up", down: "down", left: "left", right: "right", a: "choose", start: "toFound", b: "back" },
  found: { up: "up", down: "down", a: "choose", start: "choose", x: "drop", b: "back" },
  typing: { up: "up", down: "down", a: "choose", start: "choose", x: "drop", y: "search", b: "back" },
};

/** What a key does, by KeyboardEvent.key; null for a key that is text for the search, or nothing here. */
export function keyAction(key: string, mode: Mode): Action | null {
  if (key === "ArrowUp") return "up";
  if (key === "ArrowDown") return "down";
  if (key === "Enter") return "choose";
  if (key === "Escape") return mode === "list" ? "menu" : "back";
  if (key === "ContextMenu") return mode === "letters" ? null : "drop";
  if (mode === "letters") return key === "ArrowLeft" ? "left" : key === "ArrowRight" ? "right" : null;
  if (key === "PageUp") return "pageUp";
  if (key === "PageDown") return "pageDown";
  if (mode !== "list") return null;
  if (key === "ArrowLeft") return "prevTab";
  if (key === "ArrowRight") return "nextTab";
  if (key === "Delete") return "drop";
  return key === " " ? "choose" : null;
}

/** The block of letters: ten to a line; the third line ends in two wide keys. */
export const LETTER_LINES = ["ABCDEFGHIJ", "KLMNOPQRST", "UVWXYZ", "1234567890"];
const WIDE_KEYS = [6, 8]; // where Space and Delete start on the third line
/** The key at a place of the block. */
export function letterKey(line: number, column: number): string {
  return LETTER_LINES[line][column] ?? (column < WIDE_KEYS[1] ? "Space" : "Delete");
}

/** The letter a title stands under: its first, past a leading "The" and without an accent; "#" for a digit or a sign. */
export function letterOf(title: string): string {
  const first = titleKey(title).normalize("NFD").charAt(0).toUpperCase();
  return first >= "A" && first <= "Z" ? first : "#";
}

/** A title or a search as letters and digits alone, and where each word starts in that. */
function plain(text: string): { text: string; starts: number[] } {
  const words = text
    .normalize("NFD")
    .replace(/[\u0300-\u036f'’]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
  let at = 0;
  const starts = words.map((w) => ((at += w.length), at - w.length));
  return { text: words.join(""), starts };
}

/** What the list starts from. `entries` are in title order (chooser.ts, byTitle). */
export interface ListStart {
  entries: ListEntry[];
  /** The game played last. */
  last: string | null;
  category?: string | null;
  sort?: string | null;
  /** When each game was last started from here, in milliseconds. */
  playedAt?: Record<string, number>;
  /** Remembers a choice. */
  keep?: (key: string, value: string) => void;
  /** The word for taking a game out of the list ("Remove"). */
  dropWord?: (entry: ListEntry) => string;
}

export class GameList {
  entries: ListEntry[] = [];
  /** The games on show, in their order. */
  rows: ListEntry[] = [];
  /** The row with the mark. */
  at = 0;
  category: Category = "All";
  sort: Sort = "title";
  mode: Mode = "list";
  query = "";
  /** The marked key of the block of letters. */
  key = { line: 0, column: 0 };
  /** Rows a page holds (the page says). */
  page = 10;
  private names = new Map<ListEntry, { text: string; starts: number[] }>();
  /** The letters of the rows last asked about: every move asks for them again. */
  private lettersOf: ListEntry[] | null = null;
  private lettersKept: string[] = [];
  private o: ListStart;
  /** The game that had the mark when the search began. */
  private before: string | null = null;

  constructor(o: ListStart) {
    this.o = o;
    this.sort = o.sort === "recent" ? "recent" : "title";
    this.category = (["All", ...LEVELS] as const).find((c) => c === o.category) ?? "All";
    this.setEntries(o.entries);
    // It opens where the player left it, on the game played last; where that game is not in the category, on All.
    if (o.last !== null && !this.mark(o.last) && this.entries.some((e) => e.id === o.last)) {
      this.category = "All";
      this.fill();
      this.mark(o.last);
    }
  }

  /** The list again after a game was taken out: the same category while it has games, the mark in its place. */
  setEntries(entries: ListEntry[]): void {
    const { at } = this;
    const game = this.marked()?.id;
    this.entries = entries;
    this.names.clear();
    if (!this.categories().some((c) => c.name === this.category)) this.category = "All";
    this.fill();
    if (!game || !this.mark(game)) this.at = Math.max(0, Math.min(at, this.rows.length - 1));
  }

  /** The categories with a game in them, and how many. All is always there. */
  categories(): { name: Category; count: number }[] {
    const count = (level: Level) => this.entries.filter((e) => e.level === level).length;
    return [
      { name: "All" as Category, count: this.entries.length },
      ...LEVELS.map((name) => ({ name, count: count(name) })).filter((c) => c.count > 0),
    ];
  }

  setCategory(name: Category): void {
    const game = this.mode === "list" ? this.marked()?.id : this.before;
    this.leaveSearch();
    this.category = name;
    this.o.keep?.(CATEGORY_KEY, name);
    this.fill();
    if (!game || !this.mark(game)) this.at = 0;
  }

  /** Recently played starts at its top; back in A to Z the mark stays on its game. */
  setSort(sort: Sort): void {
    const game = this.marked()?.id;
    this.sort = sort;
    this.o.keep?.(SORT_KEY, sort);
    this.fill();
    if (sort === "recent" || !game || !this.mark(game)) this.at = 0;
  }

  marked(): ListEntry | null {
    return this.rows[this.at] ?? null;
  }

  /** The search box holds this now. `typing`: from a keyboard, not from the block of letters. */
  find(query: string, typing = true): void {
    if (this.mode === "list") this.before = this.marked()?.id ?? null;
    if (typing) this.mode = "typing";
    this.query = query.slice(0, 40);
    this.fill();
    this.at = 0;
  }

  /** Leaves the search: the category as it was, the mark where it was. */
  close(): void {
    this.leaveSearch();
    this.fill();
    if (!this.before || !this.mark(this.before)) this.at = 0;
  }

  /** Moves to the first game under a letter. */
  toLetter(letter: string): void {
    const at = this.rows.findIndex((e) => letterOf(e.title) === letter);
    if (at >= 0) this.at = at;
  }

  /** The letters that have a game on show, in the list's order. */
  letters(): string[] {
    if (this.lettersOf !== this.rows) {
      this.lettersOf = this.rows;
      this.lettersKept = [...new Set(this.rows.map((e) => letterOf(e.title)))];
    }
    return this.lettersKept;
  }

  /** One press; `again` when it repeats because it is held. */
  press(action: Action, again = false): Effect {
    const game = this.marked();
    if (this.mode === "letters" && ["up", "down", "left", "right", "choose"].includes(action)) {
      this.onBlock(action);
      return null;
    }
    switch (action) {
      case "up":
        this.step(-1, again);
        break;
      case "down":
        this.step(1, again);
        break;
      case "pageUp":
        this.jump(-this.page);
        break;
      case "pageDown":
        this.jump(this.page);
        break;
      case "prevTab":
      case "nextTab":
        if (!again) this.stepCategory(action === "nextTab" ? 1 : -1);
        break;
      case "prevLetter":
      case "nextLetter":
        this.stepLetter(action === "nextLetter" ? 1 : -1);
        break;
      case "search":
        if (this.mode === "list") {
          this.before = this.marked()?.id ?? null;
          this.mode = "letters"; // first: the rows of a search are found among all the games
          this.fill();
          this.at = 0;
        }
        this.mode = "letters";
        this.key = { line: 0, column: 0 };
        break;
      case "toFound":
        if (this.rows.length) this.mode = "found";
        break;
      case "back":
        if (this.mode === "found") this.mode = "letters";
        else if (this.mode !== "list") this.close();
        break;
      case "choose":
        return game ? { play: game } : null;
      case "drop":
        return game ? { drop: game } : null;
      case "menu":
        return "menu";
    }
    return null;
  }

  /** A key of the block pressed, by finger or by the mark on it. */
  typeKey(key: string): void {
    const query =
      key === "Delete"
        ? this.query.slice(0, -1)
        : key === "Space"
          ? this.query && !this.query.endsWith(" ")
            ? `${this.query} `
            : this.query
          : this.query + key;
    this.find(query, false);
  }

  /**
   * The line at the foot: each control of the device in hand that does something here and now. For a
   * controller as [its buttons, a word]; for keys, a mouse or a finger as a few words.
   */
  foot(device: Device): Control[] {
    const word = this.rows.length && this.o.dropWord ? this.o.dropWord(this.marked()!) : "Remove";
    const some = this.rows.length > 0;
    if (device === "touch") return some ? says("Tap a game to play", `Hold a game to ${word.toLowerCase()} it`) : [];
    if (device === "keys") {
      if (this.mode === "letters") return says("Arrows move", "Enter types the letter", "Esc closes the search");
      const plays = some ? ["Enter plays"] : [];
      if (this.mode === "found") return says(...plays, "Esc goes back to the letters");
      if (this.mode === "typing") return says(...plays, ...(some ? [`Right-click ${word.toLowerCase()}s`] : []), "Esc closes the search");
      return says(
        ...(this.entries.length ? ["Type to search"] : []),
        ...plays,
        ...(some ? [`Delete or right-click ${word.toLowerCase()}s`] : []),
        "Esc opens the menu",
        ...(this.categories().length > 1 ? ["Left and Right change category"] : []),
        ...(this.rows.length > this.page ? ["Page Up and Page Down jump a page"] : []),
      );
    }
    const play = some ? [button("Play", "a")] : [];
    const drop = some ? [button(word, "x")] : [];
    if (this.mode === "letters")
      return [
        [["D-pad"], "Move"],
        button(letterKey(this.key.line, this.key.column) === "Delete" ? "Delete" : "Type", "a"),
        ...(some ? [button("To the games", "start")] : []),
        button("Close", "b"),
      ];
    if (this.mode === "found") return [...play, ...drop, button("Letters", "b")];
    if (this.mode === "typing") return [...play, button("Letters", "y"), ...drop, button("Close", "b")];
    const jump = this.sort === "recent" ? (this.rows.length > 1 ? "Page" : "") : this.letters().length > 1 ? "Letter" : "";
    return [
      ...play,
      ...(this.entries.length ? [button("Search", "y")] : []),
      ...(jump ? [button(jump, "l2", "r2")] : []),
      ...drop,
      button("Menu", "select"),
    ];
  }

  private leaveSearch(): void {
    this.mode = "list";
    this.query = "";
  }

  private mark(id: string): boolean {
    const at = this.rows.findIndex((e) => e.id === id);
    if (at >= 0) this.at = at;
    return at >= 0;
  }

  /** The rows for the category and order, or for the search, which looks through every game. */
  private fill(): void {
    if (this.mode !== "list") {
      this.rows = this.found();
      return;
    }
    const rows = this.category === "All" ? [...this.entries] : this.entries.filter((e) => e.level === this.category);
    if (this.sort === "recent") {
      const when = (e: ListEntry) => this.o.playedAt?.[e.id] ?? (e.id === this.o.last ? 1 : 0);
      rows.sort((a, b) => when(b) - when(a)); // stable: the games never played stay A to Z
    }
    this.rows = rows;
  }

  /** The games whose name starts with the text, then those with a word that does, then those that hold it anywhere. */
  private found(): ListEntry[] {
    const want = plain(this.query).text;
    if (!want) return [...this.entries];
    const ranks: ListEntry[][] = [[], [], []];
    for (const e of this.entries) {
      let name = this.names.get(e);
      if (!name) this.names.set(e, (name = plain(e.title)));
      const own = plain(titleKey(e.title)).text.length;
      const text = name.text;
      const rank = text.startsWith(want, text.length - own)
        ? 0
        : name.starts.some((at) => text.startsWith(want, at))
          ? 1
          : text.includes(want)
            ? 2
            : -1;
      if (rank >= 0) ranks[rank].push(e);
    }
    return ranks.flat();
  }

  /** One row, round the ends; a direction that is held stops at them. */
  private step(d: number, again: boolean): void {
    const n = this.rows.length;
    if (n) this.at = again ? Math.max(0, Math.min(n - 1, this.at + d)) : (this.at + d + n) % n;
  }

  private jump(d: number): void {
    this.at = Math.max(0, Math.min(this.rows.length - 1, this.at + d));
  }

  private stepCategory(d: number): void {
    const all = this.categories();
    if (all.length < 2) return;
    const at = all.findIndex((c) => c.name === this.category);
    this.setCategory(all[(at + d + all.length) % all.length].name);
  }

  /** The first game of the letter after this one, or of the letter before it. In the order of play, a page. */
  private stepLetter(d: number): void {
    if (this.sort === "recent") {
      this.jump(d * this.page);
      return;
    }
    const letter = (i: number) => letterOf(this.rows[i].title);
    let to = this.at;
    while (this.rows[to] && letter(to) === letter(this.at)) to += d;
    if (to >= this.rows.length) return;
    if (to < 0) to = 0;
    while (d < 0 && to > 0 && letter(to - 1) === letter(to)) to--;
    this.at = to;
  }

  private onBlock(action: Action): void {
    const { line, column } = this.key;
    if (action === "choose") {
      this.typeKey(letterKey(line, column));
      return;
    }
    const lines = LETTER_LINES.length;
    if (action === "up" || action === "down") {
      this.key = { line: (line + (action === "up" ? -1 : 1) + lines) % lines, column };
      return;
    }
    // Left and right pass over the second half of a wide key.
    const here = letterKey(line, column);
    let to = column;
    do to = (to + (action === "left" ? -1 : 1) + 10) % 10;
    while (letterKey(line, to) === here);
    this.key = { line, column: line === 2 && to >= WIDE_KEYS[0] ? WIDE_KEYS[to < WIDE_KEYS[1] ? 0 : 1] : to };
  }
}
