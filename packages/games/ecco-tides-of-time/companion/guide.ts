// Ecco: The Tides of Time's map marks, the page's half: what the glyph watcher (glyphs.ts) sends,
// kept as what Ecco has met in each level, with the key song and air read from work RAM. Pure.
//
// What the watcher says of a barrier being opened is the game's own state at that frame and is
// never remembered here: after a loaded position the list comes again with it. What is remembered
// is only what the player has seen happen (a glyph came on the picture; a barrier pushed Ecco back
// or rang; a glyph gave its song; the game showed a message) and the player's own mark, per level,
// between sessions, in the playthrough's own record (kept.ts keeps it safe). A message's words are
// read from the player's cartridge each time, never kept.

import type { HookEvent } from "../../../companion-kit/src/memory/source.ts";
import type { PageObserver, PanelStore } from "../../../companion-kit/src/pagepanels.ts";
import type { EccoViews } from "../../shared/eccostatuspanel.ts";
import { ECCO_FLAGS, KEY_HELD, OWN_PLAY, messagePages } from "../glyphs.ts";
import { EARLIER, MAX_HEARD, Playthrough, emptyLevel, playName, playOf, quiet, readEarlier } from "./kept.ts";
import type { LevelKept } from "./kept.ts";
import { TIDES_MAP } from "../map.ts";

export interface GlyphMark {
  id: number;
  kind: "key" | "barrier";
  x: number;
  y: number;
  /** The game has opened this barrier. */
  open: boolean;
  /** It has been on the console's picture. */
  seen: boolean;
  /** The game has shown what it is: a barrier pushed Ecco back or rang, a key glyph gave its song. */
  met: boolean;
}

/** A message the game has shown Ecco in this level. */
export interface Clue {
  /** The message's number in the game. */
  n: number;
  /** Where the speaker was. */
  x: number;
  y: number;
  /** Its words, a page each. */
  pages: string[];
}

export interface GuideView {
  /** Names the level in memory and its glyphs; "" before the first list. */
  key: string;
  marks: GlyphMark[];
  keyHeld: boolean;
  /** Where Ecco last took air in this level, or null. */
  lastAir: { x: number; y: number } | null;
  /** The player's own mark in this level, or null. */
  pin: { x: number; y: number } | null;
  /** Ecco's place now (for "Mark here"), or null. */
  at: { x: number; y: number } | null;
  /** What Ecco has been told in this level, newest first. */
  clues: Clue[];
  /** True when a kept record could not be read and was left alone (a new one was begun beside it). */
  trouble?: boolean;
  /** What is kept of this level for this playthrough: glyphs seen or met, messages, the player's mark. */
  remembered?: { glyphs: number; clues: number; pin: boolean };
}

export type TidesViews = EccoViews & { guide: GuideView };

/** How much of the marks the Map panel shows. */
export type MarksMode = "off" | "met" | "all";

const slot = (kind: string, id: number) => (kind === "key" ? 0x100 : 0) | id;
/** Deliveries between two tries of a read that failed. */
const RETRY_EVERY = 30;

/** The marks the panel draws in this mode. */
export function shownMarks(view: GuideView, mode: MarksMode): GlyphMark[] {
  if (mode === "off") return [];
  return view.marks.filter((m) => mode === "all" || m.seen || m.met || m.open);
}

/** True when the panel may show what a mark is: the game showed it, or the player asked for everything. */
export function kindKnown(mark: GlyphMark, mode: MarksMode): boolean {
  return mode === "all" || mark.met || mark.open;
}

// The line under the map stands beside the Key button in a narrow column, so each is short enough
// for one line there (test/keysize.test.ts).
export const NOTE_PLAIN = "Arrow: Ecco. Box: screen.";
export const NOTE_AIR = "Air low. Ring: last breath.";
export const NOTE_KEY = "Key song: opens a barrier.";
export const NOTE_BARRIER = "Red: needs a key song.";
export const NOTE_MARKS = "Yellow: key. Green: open.";
export const NOTE_SEEN = "Diamond: a glyph seen.";
export const NOTE_CLUE = "Square: a clue. See Clues.";

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** One plain line that says what is remembered of this level, or "" when nothing is. */
export function rememberedLine(view: GuideView): string {
  const r = view.remembered;
  const parts = r
    ? [r.glyphs ? count(r.glyphs, "glyph") : "", r.clues ? count(r.clues, "clue") : "", r.pin ? "your mark" : ""].filter(Boolean)
    : [];
  if (!parts.length) return "";
  const list = parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts[0];
  return `Kept for this playthrough, in this level: ${list}. A new game starts with none.${view.trouble ? " An older record could not be read; it was left as it is." : ""}`;
}

/** The one line under the map: the most pressing thing first, or `plain` when the marks have nothing to say. */
export function noteFor(view: GuideView, air: number, mode: MarksMode, plain: string): string {
  if (mode === "off") return plain;
  if (air < 0.25 && view.lastAir) return NOTE_AIR;
  if (view.keyHeld) return NOTE_KEY;
  const shown = shownMarks(view, mode);
  if (shown.some((m) => m.kind === "barrier" && !m.open && kindKnown(m, mode))) return NOTE_BARRIER;
  if (shown.some((m) => kindKnown(m, mode))) return NOTE_MARKS;
  if (shown.length) return NOTE_SEEN;
  return view.clues.length ? NOTE_CLUE : plain;
}

/** One entry of the map's key: a kind of mark that is on the map now, and its words. */
export interface LegendEntry {
  kind: "seen" | "barrier" | "key" | "opened" | "clue" | "breath" | "pin" | "ecco";
  label: string;
}

/** Each kind's words, and the word of the line under the map that already says it. */
const LEGEND: [LegendEntry["kind"], string, string][] = [
  ["seen", "Glyph seen", "Diamond:"],
  ["barrier", "Barrier glyph", "Red:"],
  ["key", "Key glyph", "Yellow:"],
  ["opened", "Opened barrier", "Green:"],
  ["clue", "Clue heard", "Square:"],
  ["breath", "Last breath", "Ring:"],
  ["pin", "Your mark", "Cross:"],
];

/**
 * The key: words for every kind of mark that is on the map now and that the line under the map
 * (`note`; "" for a key that names them all) does not already name; last, when that line speaks of something else, what the arrow
 * and the white box are (`plain`). Nothing with marks Off.
 */
export function legendFor(view: GuideView, air: number, mode: MarksMode, note: string, plain: string): LegendEntry[] {
  if (mode === "off") return [];
  const shown = shownMarks(view, mode);
  const on: Record<string, boolean> = {
    seen: shown.some((m) => !kindKnown(m, mode)),
    barrier: shown.some((m) => m.kind === "barrier" && !m.open && kindKnown(m, mode)),
    key: shown.some((m) => m.kind === "key" && kindKnown(m, mode)),
    opened: shown.some((m) => m.kind === "barrier" && m.open),
    clue: view.clues.length > 0,
    breath: view.lastAir !== null && air < 0.5,
    pin: view.pin !== null,
  };
  const out: LegendEntry[] = LEGEND.filter(([kind, , said]) => on[kind] && !note.includes(said)).map(([kind, label]) => ({ kind, label }));
  if (note !== plain) out.push({ kind: "ecco", label: plain });
  return out;
}

/** Wraps the Ecco panels' observer: the same views, with `guide` added. */
export class GuideObserver implements PageObserver<TidesViews> {
  private key = "";
  /** The playthrough in force (its name in the records). */
  private play = playName("");
  private glyphs: { id: number; kind: "key" | "barrier"; x: number; y: number; open: boolean }[] = [];
  private lastAir: { x: number; y: number } | null = null;
  private ram: Uint8Array | null = null;
  private readonly plays = new Map<string, Playthrough>();
  private stamp = 0;
  private told = false;
  /** What an earlier version kept for the whole device: null until it has been read (or found absent or unreadable). */
  private earlier: Map<string, LevelKept> | null = null;
  private earlierTrouble = false;
  private reading: Promise<void> | null = null;
  private idle = 0;
  private readonly base: PageObserver<EccoViews>;
  private readonly store: PanelStore | null;
  private readonly rom: Uint8Array;
  private readonly words = new Map<number, string[] | null>();

  constructor(base: PageObserver<EccoViews>, store: PanelStore | null, rom: Uint8Array) {
    this.base = base;
    this.store = store;
    this.rom = rom;
  }

  /** Told once, by the store's own notice, as for every other kept record. */
  private tell(): void {
    if (!this.told) this.store?.unreadable?.();
    this.told = true;
  }

  /**
   * True for a playthrough that began before marks were kept a playthrough each (its name is not
   * one this game gives, or the host gives none): what the earlier version kept is its start.
   */
  private began(name: string): boolean {
    return !name.startsWith(OWN_PLAY);
  }

  /** A playthrough's marks, its record read behind when it is first asked for. */
  playthrough(name: string): Playthrough {
    let p = this.plays.get(name);
    if (!p) {
      p = new Playthrough(
        this.store,
        name,
        () => void this.stamp++,
        () => this.tell(),
      );
      this.plays.set(name, p);
      if (this.earlier && this.began(name)) p.take(this.earlier);
    }
    return p;
  }

  /**
   * Reads the earlier version's record, once it can be read: a read that fails is tried again
   * (from `take`), and is never taken for "nothing kept". The record is never written.
   */
  readEarlier(): Promise<void> {
    if (!this.store || this.earlier || this.reading) return this.reading ?? Promise.resolve();
    this.idle = 0;
    const store = this.store;
    this.reading = (async () => {
      let bytes: Uint8Array | null;
      try {
        bytes = await store.get(EARLIER);
      } catch {
        return;
      }
      const levels = bytes ? readEarlier(bytes) : new Map<string, LevelKept>();
      if (!levels) {
        this.earlierTrouble = true;
        this.tell();
        this.stamp++;
      }
      this.earlier = levels ?? new Map();
      for (const [name, p] of this.plays) if (this.began(name)) p.take(this.earlier);
    })().finally(() => {
      this.reading = null;
    });
    return this.reading;
  }

  /** Resolves when nothing of this page is being read or written. */
  async settled(): Promise<void> {
    while (this.reading) await this.reading;
    for (const p of this.plays.values()) await p.settled();
  }

  take(frame: number, ram: Uint8Array | null, events: HookEvent[]): void {
    this.base.take(frame, ram, events);
    if (ram) this.ram = ram;
    for (const e of events) {
      if (e.kind === "ecco2_glyphs") {
        this.key = e.fields.key ?? "";
        this.play = playName(e.fields.tag ?? "");
        // Its record is read now if it was not at the start, and what an earlier version kept joins it.
        this.playthrough(this.play);
        this.glyphs = [];
        this.lastAir = null;
        for (let i = 0; i + 7 <= e.data.length; i += 7) {
          this.glyphs.push({
            id: e.data[i],
            kind: e.data[i + 1] === 1 ? "key" : "barrier",
            x: (e.data[i + 2] << 8) | e.data[i + 3],
            y: (e.data[i + 4] << 8) | e.data[i + 5],
            open: e.data[i + 6] === 1,
          });
        }
        this.stamp++;
      } else if (e.kind === "ecco2_glyph" && e.fields.key === this.key) {
        const id = Number(e.fields.id);
        const g = this.glyphs.find((x) => x.id === id && x.kind === e.fields.kind);
        if (!g) continue;
        if (e.fields.open) g.open = e.fields.open === "1";
        const s = slot(g.kind, g.id);
        const play = this.playthrough(this.play);
        const level = play.level(this.key);
        let changed = false;
        if (e.fields.seen === "1" && !level.seen.includes(s)) {
          level.seen.push(s);
          changed = true;
        }
        if (e.fields.met === "1" && !level.met.includes(s)) {
          level.met.push(s);
          changed = true;
        }
        if (changed) play.touch();
        this.stamp++;
      } else if (e.kind === "ecco2_heard" && e.fields.key === this.key) {
        const n = Number(e.fields.n);
        const part = Number(e.fields.part ?? 0);
        const [x, y] = (e.fields.at ?? "").split(",").map(Number);
        if (!Number.isInteger(n) || !Number.isInteger(part) || !Number.isFinite(x) || !Number.isFinite(y) || !this.pagesOf(n, part))
          continue;
        // Heard again: once, as the newest.
        const play = this.playthrough(this.play);
        const level = play.level(this.key);
        const t = level.heard.reduce((most, h) => Math.max(most, h.t), 0) + 1;
        level.heard = [...level.heard.filter((h) => h.n !== n || h.part !== part), { n, part, x, y, t }].slice(-MAX_HEARD);
        play.touch();
        this.stamp++;
      } else if (e.kind === "ecco2_air" && e.fields.key === this.key) {
        const [x, y] = (e.fields.at ?? "").split(",").map(Number);
        this.lastAir = e.fields.at && Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
        this.stamp++;
      }
    }
    // A read or a write that failed is tried again a little later.
    for (const p of this.plays.values()) p.tick();
    if (!this.earlier && !this.reading && ++this.idle >= RETRY_EVERY) void this.readEarlier();
  }

  /** The words of one part of a message from the cartridge, read once. */
  private pagesOf(n: number, part: number): string[] | null {
    const id = n * 0x100 + part;
    if (!this.words.has(id)) this.words.set(id, messagePages(this.rom, n, part));
    return this.words.get(id) ?? null;
  }

  version(): string {
    const ram = this.ram;
    const at = ram ? TIDES_MAP.ecco(ram) : null;
    return `${this.base.version?.() ?? ""}|${this.stamp}|${ram ? ram[ECCO_FLAGS] & KEY_HELD : 0}|${at ? `${at.x >> 4},${at.y >> 4}` : ""}`;
  }

  /** "Mark here" and "Clear mark" from the Map panel, "Forget this level" from the Clues panel. */
  act(action: unknown): void {
    this.base.act?.(action);
    const a = action as { type?: string } | null;
    if (!a || !this.key) return;
    const play = this.playthrough(this.play);
    const level = play.level(this.key);
    if (a.type === "ecco2-pin") {
      const at = this.ram ? TIDES_MAP.ecco(this.ram) : null;
      if (!at) return;
      level.pin = { x: at.x, y: at.y };
    } else if (a.type === "ecco2-unpin") level.pin = null;
    else if (a.type === "ecco2-forget") {
      // Everything kept of this level in this playthrough goes; a record from before never brings it back.
      play.levels.set(this.key, { ...emptyLevel(), epoch: level.epoch + 1 });
      play.touch();
      this.stamp++;
      return;
    } else return;
    level.pinRev++;
    play.touch();
    this.stamp++;
  }

  close(): void {
    this.base.close?.();
  }

  views(): TidesViews {
    const base = this.base.views();
    const play = this.plays.get(this.play);
    const kept = play?.levels.get(this.key);
    const ram = this.ram;
    const at = ram ? TIDES_MAP.ecco(ram) : null;
    return {
      ...base,
      guide: {
        key: this.key,
        marks: this.glyphs.map((g) => {
          const s = slot(g.kind, g.id);
          return { ...g, seen: kept?.seen.includes(s) ?? false, met: kept?.met.includes(s) ?? false };
        }),
        keyHeld: ram ? (ram[ECCO_FLAGS] & KEY_HELD) !== 0 : false,
        lastAir: this.lastAir,
        pin: kept?.pin ?? null,
        at: at ? { x: at.x, y: at.y } : null,
        clues: [...(kept?.heard ?? [])]
          .sort((a, b) => b.t - a.t)
          .map((h) => ({ n: h.n, x: h.x, y: h.y, pages: this.pagesOf(h.n, h.part) ?? [] }))
          .filter((c) => c.pages.length > 0),
        remembered: {
          glyphs: new Set([...(kept?.seen ?? []), ...(kept?.met ?? [])]).size,
          clues: kept?.heard.length ?? 0,
          pin: !!kept?.pin,
        },
        ...(this.earlierTrouble || [...this.plays.values()].some((p) => p.trouble) ? { trouble: true } : {}),
      },
    };
  }
}

/**
 * Opens the observer with every playthrough's record read, so that a level's marks are there from
 * its first frame. A record that cannot be listed or read now is read later (kept.ts).
 */
export async function openGuide(base: PageObserver<EccoViews>, store: PanelStore | null, rom: Uint8Array): Promise<GuideObserver> {
  const observer = new GuideObserver(base, store, rom);
  if (!store) return observer;
  await quiet(store);
  await observer.readEarlier();
  let names: string[] = [];
  try {
    names = await store.keys("marks/");
  } catch {
    names = [];
  }
  // All asked for at once: one after another, a few hundred playthroughs would hold the panels back for seconds.
  const plays = new Set([playName(""), ...names.map(playOf).filter((n): n is string => n !== null)]);
  await Promise.all([...plays].map((name) => observer.playthrough(name).settled()));
  return observer;
}
