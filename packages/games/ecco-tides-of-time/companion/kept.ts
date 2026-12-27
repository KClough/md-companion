// Ecco: The Tides of Time: what the map remembers of one playthrough, kept in the game's own
// storage so that nothing the player has gathered is lost. Pure: the storage is handed in.
//
// One record a playthrough, under `marks/<playthrough tag>.json` (`marks/untagged.json` when the
// host gives no tag). The rules it keeps:
//   - A record that is there but cannot be read (cut short, not JSON, another shape, a newer
//     version) is never written. A new record begins beside it (`marks/<tag>.2.json`, then .3 and
//     so on) and the player is told, through the store's own notice.
//   - A read that fails is not "nothing kept": nothing is written until a read has succeeded, and
//     it is tried again.
//   - One bad entry in a readable record is left out; the rest is kept.
//   - Before every write the record is read again and joined with what this page holds, and after
//     it the record is read back and written once more if another page's write left something
//     out, so two pages on one record add their marks together. What was forgotten on purpose
//     stays forgotten (a level's `epoch`), and the player's own mark is the one set last
//     (`pinRev`).

import type { PanelStore } from "../../../companion-kit/src/pagepanels.ts";

export interface Point {
  x: number;
  y: number;
}

/** A message the game showed: its number, which of its parts, where the speaker was, and its turn in this level. */
export interface Heard extends Point {
  n: number;
  part: number;
  t: number;
}

/** What is remembered of one level in one playthrough. */
export interface LevelKept {
  /** Raised each time the player forgets the level: a record from before it never brings marks back. */
  epoch: number;
  /** Glyphs that have been on the picture, and glyphs the game has shown the kind of. */
  seen: number[];
  met: number[];
  heard: Heard[];
  /** The player's own mark, and how many times it was set or cleared. */
  pin: Point | null;
  pinRev: number;
}

export const VERSION = 2;
/** Messages remembered in one level at most (the oldest goes first), and records looked for beside one that cannot be read. */
export const MAX_HEARD = 12;
const MAX_BESIDE = 9;
/** Deliveries between two tries of a read or write that failed. */
const RETRY_EVERY = 30;

export const emptyLevel = (): LevelKept => ({ epoch: 0, seen: [], met: [], heard: [], pin: null, pinRev: 0 });

const whole = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n >= 0 && n < 0x10000;
const point = (p: unknown): Point | null => {
  const q = p as Point | null;
  return q && typeof q === "object" && Number.isFinite(q.x) && Number.isFinite(q.y) ? { x: q.x, y: q.y } : null;
};

/** One level's entry as read, with anything malformed in it left out; null when the entry itself is not one. */
function levelOf(raw: unknown): LevelKept | null {
  const r = raw as Partial<LevelKept> | null;
  if (!r || typeof r !== "object" || Array.isArray(r)) return null;
  const list = (v: unknown) => (Array.isArray(v) ? [...new Set(v.filter(whole))] : []);
  const heard: Heard[] = [];
  for (const h of Array.isArray(r.heard) ? r.heard : []) {
    const at = point(h);
    if (at && whole(h.n) && h.n < 0x100)
      heard.push({ n: h.n, part: whole(h.part) ? h.part : 0, x: at.x, y: at.y, t: whole(h.t) ? h.t : 0 });
  }
  return {
    epoch: whole(r.epoch) ? r.epoch : 0,
    seen: list(r.seen),
    met: list(r.met),
    heard,
    pin: point(r.pin),
    pinRev: whole(r.pinRev) ? r.pinRev : 0,
  };
}

/** A record's levels; null when the bytes are not a record of this version (it is then left alone). */
export function readRecord(bytes: Uint8Array): Map<string, LevelKept> | null {
  let data: unknown;
  try {
    data = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
  const d = data as { ecco2marks?: unknown; levels?: unknown } | null;
  if (!d || typeof d !== "object" || d.ecco2marks !== VERSION || !d.levels || typeof d.levels !== "object" || Array.isArray(d.levels))
    return null;
  const out = new Map<string, LevelKept>();
  for (const [key, raw] of Object.entries(d.levels as Record<string, unknown>)) {
    const level = levelOf(raw);
    if (level) out.set(key, level);
  }
  return out;
}

/** The one record an earlier version kept for the whole device. It is read, and never written. */
export const EARLIER = "map-marks.json";

/** That record's levels, with anything malformed left out; null when the bytes are not such a record. */
export function readEarlier(bytes: Uint8Array): Map<string, LevelKept> | null {
  let data: unknown;
  try {
    data = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
  const levels = (data as { levels?: unknown } | null)?.levels;
  if (!Array.isArray(levels)) return null;
  const out = new Map<string, LevelKept>();
  for (const entry of levels) {
    if (!Array.isArray(entry) || typeof entry[0] !== "string") continue;
    const level = levelOf(entry[1]);
    if (!level) continue;
    // It kept what was heard oldest first, with no turn and no part: the first hearing is the one sure of.
    level.heard = level.heard.map((h, i) => ({ ...h, part: 0, t: i + 1 }));
    level.epoch = 0;
    level.pinRev = 0;
    out.set(entry[0], level);
  }
  return out;
}

export function writeRecord(levels: Map<string, LevelKept>): Uint8Array {
  return new TextEncoder().encode(JSON.stringify({ ecco2marks: VERSION, levels: Object.fromEntries(levels) }));
}

/** Two accounts of one level joined: the later forgetting wins whole; otherwise everything either holds. */
export function joinLevel(a: LevelKept, b: LevelKept): LevelKept {
  if (a.epoch !== b.epoch) return a.epoch > b.epoch ? a : b;
  const heard = new Map<string, Heard>();
  for (const h of [...a.heard, ...b.heard]) {
    const id = `${h.n}.${h.part}`;
    const had = heard.get(id);
    if (!had || h.t > had.t) heard.set(id, h);
  }
  const newer = b.pinRev > a.pinRev ? b : a;
  return {
    epoch: a.epoch,
    seen: [...new Set([...a.seen, ...b.seen])],
    met: [...new Set([...a.met, ...b.met])],
    heard: [...heard.values()].sort((x, y) => x.t - y.t).slice(-MAX_HEARD),
    pin: newer.pin,
    pinRev: newer.pinRev,
  };
}

const same = (a: LevelKept, b: LevelKept) => JSON.stringify(a) === JSON.stringify(b);
const holds = (l: LevelKept) =>
  l.epoch > 0 || l.seen.length > 0 || l.met.length > 0 || l.heard.length > 0 || l.pin !== null || l.pinRev > 0;

/** Reads and writes in flight on a store, so a page opened on it in the same place waits for them. */
const busy = new WeakMap<object, Set<Promise<void>>>();

/** Resolves when no record of this store is being read or written by a page in this place. */
export async function quiet(store: PanelStore): Promise<void> {
  for (let set = busy.get(store); set && set.size > 0; set = busy.get(store)) await Promise.all([...set]);
}

/** A playthrough's name in the records: its tag, or "untagged" when the host gives none. */
export const playName = (tag: string): string => (/^[A-Za-z0-9_-]{1,64}$/.test(tag) ? tag : "untagged");

/** The playthrough a record's name belongs to, or null when the name is not a record's. */
export function playOf(name: string): string | null {
  const m = /^marks\/([A-Za-z0-9_-]{1,64})(?:\.[2-9])?\.json$/.exec(name);
  return m ? m[1] : null;
}

/** The names a playthrough's record may have, the first and those beside it. */
export function recordNames(tag: string): string[] {
  const base = `marks/${playName(tag)}`;
  return [`${base}.json`, ...Array.from({ length: MAX_BESIDE - 1 }, (_, i) => `${base}.${i + 2}.json`)];
}

/** One playthrough's marks in memory, with its record read and written behind. */
export class Playthrough {
  readonly levels = new Map<string, LevelKept>();
  /** True once a record could not be read and was left alone (the player has been told). */
  trouble = false;
  private readonly store: PanelStore | null;
  private readonly names: string[];
  /** The record written to: an index into `names`, or -1 while none is known (not read yet, or none left). */
  private working = -1;
  /** Names found unreadable: never written. */
  private readonly left = new Set<string>();
  private dirty = false;
  private idle = 0;
  private running: Promise<void> | null = null;
  private readonly onChange: () => void;
  private readonly onTrouble: () => void;

  constructor(store: PanelStore | null, tag: string, onChange: () => void, onTrouble: () => void) {
    this.store = store;
    this.names = recordNames(tag);
    this.onChange = onChange;
    this.onTrouble = onTrouble;
    this.sync();
  }

  level(key: string): LevelKept {
    let level = this.levels.get(key);
    if (!level) {
      level = emptyLevel();
      this.levels.set(key, level);
    }
    return level;
  }

  /** Something here changed: it is written soon. */
  touch(): void {
    this.dirty = true;
    this.sync();
  }

  /** Once a delivery: tries again what failed, a little later. */
  tick(): void {
    if ((this.dirty || this.working < 0) && !this.running && ++this.idle >= RETRY_EVERY) this.sync();
  }

  /** Resolves when nothing is being read or written (for a page that is closing, and for tests). */
  async settled(): Promise<void> {
    while (this.running) await this.running;
  }

  private sync(): void {
    if (!this.store || this.running) return;
    this.idle = 0;
    const store = this.store;
    const running = this.pass().finally(() => {
      this.running = null;
      busy.get(store)?.delete(running);
    });
    this.running = running;
    if (!busy.has(store)) busy.set(store, new Set());
    busy.get(store)!.add(running);
  }

  /** Joins what a record holds into memory. */
  take(levels: Map<string, LevelKept>): void {
    let changed = false;
    for (const [key, theirs] of levels) {
      const mine = this.levels.get(key);
      const joined = mine ? joinLevel(mine, theirs) : theirs;
      if (!mine || !same(mine, joined)) {
        this.levels.set(key, joined);
        changed = true;
      }
    }
    if (changed) this.onChange();
  }

  /**
   * Reads the record (the first name that is absent or readable), joins it, and writes back if
   * this page holds something the record does not; then reads it back and does so again if another
   * page's write came between. A failed read or write ends it with nothing written; `tick` starts
   * another.
   */
  private async pass(): Promise<void> {
    const store = this.store!;
    for (let round = 0; round < 3; round++) {
      let at = -1;
      let stored: Map<string, LevelKept> | null = null;
      for (let i = 0; i < this.names.length; i++) {
        const name = this.names[i];
        if (this.left.has(name)) continue;
        let bytes: Uint8Array | null;
        try {
          bytes = await store.get(name);
        } catch {
          return;
        }
        if (bytes === null) {
          at = i;
          break;
        }
        stored = readRecord(bytes);
        if (stored) {
          at = i;
          break;
        }
        this.left.add(name);
        if (!this.trouble) {
          this.trouble = true;
          this.onTrouble();
          this.onChange();
        }
      }
      this.working = at;
      if (at < 0) return;
      if (stored) this.take(stored);
      const out = new Map([...this.levels].filter(([, level]) => holds(level)));
      const behind = [...out].some(([key, mine]) => {
        const theirs = stored?.get(key);
        return !theirs || !same(joinLevel(theirs, mine), theirs);
      });
      if (!behind) {
        this.dirty = false;
        return;
      }
      this.dirty = false;
      try {
        await store.set(this.names[at], writeRecord(out));
      } catch {
        this.dirty = true;
        return;
      }
    }
    // Still behind after three rounds (another page writes as fast): tried again from \`tick\`.
    this.dirty = true;
  }
}
