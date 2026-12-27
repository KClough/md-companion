// After an update of the app the games in the list are looked at again by today's rules: the
// version, the note, the extras and the rank of each copy. A game that was nobody's and is known now
// becomes that game, saves and all (library.ts, becomeKnown). The list is open meanwhile. What was
// kept of a ROM (packages/games/facts.ts) answers for most games at once; the other files are read
// one at a time, by the page itself, and worked on in short parts while the player presses nothing.
// Each record says which version looked at it, so a check that is cut short goes on where it was.
//
// No thread of its own does this. With one the Android app closed seconds after a start: a thread
// asks for its scripts itself, about a thousand here, through the app's own loader, and can stop
// while they are on their way. The page is not left either before a file that is being read is here.
//
// A record is written only if it is still, to the letter, the one that was looked at: a game taken
// out of the list or changed meanwhile is left alone. The order of copies and the ROMs are never touched.

import { aboutInfo } from "../player/menu.ts";
import { becomeKnown, lookAgain, recognise, storagePrefix } from "./library.ts";
import type { Said, StoredGame } from "./library.ts";
import { sinceInput } from "./nav.ts";
import type { KeyStore } from "./routes.ts";
import { mergePlayed, parsePlayed, PLAYED_AT_KEY, PLAYED_KEY } from "./timeplayed.ts";

export interface CheckOptions {
  version?: string;
  /** Every file is read again, whatever is known: for trying the check itself. */
  all?: boolean;
  /** The records the list has just read. Those this version has already checked are not read a second time. */
  read?: StoredGame[];
  /** Waited for between the parts of the work. */
  pause?: () => Promise<void>;
  /** What the page remembers of a game goes to the game it has become. */
  choices?: (from: string, to: string) => void;
  /** Told after each game: its record as it is now, the id it had, and how many of the files to open are done. */
  told: (game: StoredGame, was: string, done: number, total: number) => void;
}

export interface GameCheck {
  /** Nothing is written from the moment this resolves until resume(). */
  pause(): Promise<void>;
  resume(): void;
  /** For good: the page is being left. Resolves when no file is being read and nothing is being written. */
  stop(): Promise<void>;
  /** Resolves when every game has been looked at. */
  finished: Promise<void>;
}

const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

export function checkGames(store: KeyStore, o: CheckOptions): GameCheck {
  const version = o.version ?? aboutInfo().version;
  const rest = o.pause ?? (async () => {});
  let stopped = false;
  let halted = false;
  let open: () => void = () => {};
  let gate: Promise<void> = Promise.resolve();
  let writing: Promise<void> = Promise.resolve();
  let reading: Promise<unknown> = Promise.resolve();

  /** Writes what was found, once nothing holds it up. The record as it is now; null when it was not written. */
  const keep = async (key: string, was: string, game: StoredGame, says: (Said | null)[]): Promise<StoredGame | null> => {
    let kept: StoredGame | null = null;
    for (let tried = false; !tried; ) {
      await gate;
      if (stopped) return null;
      writing = writing.then(async () => {
        if (halted || stopped) return;
        tried = true;
        try {
          const now = await store.get(key);
          if (!now || text(now.bytes) !== was) return;
          const is = game.plain && game.copies?.length === 1 ? says[0]?.is : undefined;
          if (is) {
            const { plain: _, ...known } = refreshed(game, says, version);
            const [copy] = known.copies!;
            const next = { ...known, ...is, copies: [{ ...copy, sum: copy.facts?.sha1 ?? copy.sum }] };
            if (await becomeKnown(store, game, next, () => o.choices?.(game.id, is.id))) {
              kept = next;
              return;
            }
          }
          // Still nobody's: what is said of the game it could not become is not said of it.
          const next = is ? { ...game, copies: [{ ...game.copies![0], by: version }] } : refreshed(game, says, version);
          await store.set(key, new TextEncoder().encode(JSON.stringify(next)));
          kept = next;
        } catch {
          // not written: looked at again the next time the list opens
        }
      });
      await writing;
    }
    return kept;
  };

  const run = async () => {
    const files: { key: string; was: string; game: StoredGame; says: (Said | null)[] }[] = [];
    let since = performance.now();
    const done = new Set(o.all ? [] : o.read?.filter((g) => g.copies?.every((c) => c.by === version)).map((g) => `game/${g.id}`));
    for (const key of await store.keys("game/")) {
      if (stopped) return;
      if (done.has(key)) continue;
      const was = text((await store.get(key).catch(() => null))?.bytes ?? new Uint8Array());
      let game: StoredGame;
      try {
        game = JSON.parse(was) as StoredGame;
      } catch {
        continue;
      }
      if (!game.copies?.length || (!o.all && game.copies.every((c) => c.by === version))) continue;
      const says = game.copies.map((c) => (o.all ? null : c.by === version ? c : c.facts ? lookAgain(c.facts) : null));
      if (says.every(Boolean)) {
        const now = await keep(key, was, game, says);
        if (now) o.told(now, game.id, 0, files.length);
      } else if (!store.has || (await store.has(game.copies[0].rom))) files.push({ key, was, game, says });
      // The list moves meanwhile: never more than a part of a picture's time in one go.
      if (performance.now() - since > 6) {
        await new Promise((go) => setTimeout(go, 0));
        since = performance.now();
      }
    }
    for (const [done, { key, was, game, says }] of files.entries()) {
      for (const [i, c] of game.copies!.entries()) {
        if (says[i]) continue;
        await rest();
        await gate;
        if (stopped) return;
        const read = store.raw ? store.raw(c.rom) : store.get(c.rom).then((e) => e && { name: "", bytes: e.bytes });
        reading = read.catch(() => null);
        const raw = await read.catch(() => null);
        if (stopped) return;
        // A copy whose file cannot be read keeps what its record says, and is tried again when the list next opens.
        says[i] = raw && (await recognise(raw, version, rest).catch(() => null));
      }
      const now = await keep(key, was, game, says);
      if (!stopped) o.told(now ?? game, game.id, done + 1, files.length);
    }
  };
  return {
    pause() {
      if (!halted) {
        halted = true;
        gate = new Promise((go) => {
          open = go;
        });
      }
      return writing;
    },
    resume() {
      halted = false;
      open();
    },
    async stop() {
      stopped = true;
      open();
      await reading;
      await writing;
    },
    finished: run().catch(() => console.warn("the games could not be checked; the list tries again when it opens")),
  };
}

/** The record with what was found of each copy, and nothing else changed. */
function refreshed(game: StoredGame, says: (Said | null)[], by: string): StoredGame {
  const copies = game.copies!.map((c, i) => {
    if (!says[i]) return c;
    const { is: _, ...said } = says[i];
    return { ...c, ...said, by };
  });
  return { ...game, note: copies[0].note, copies };
}

/** How long the player must have pressed nothing before the work goes on, in milliseconds. */
const QUIET = 600;
/** How long the work may keep the page before it lets go. */
const PART = 8;

/** The rest between the parts of the work on a page: longer while the player is busy, or the app is not in front. */
export function pagePause(): () => Promise<void> {
  let since = performance.now();
  const wait = (ms: number) => new Promise((go) => setTimeout(go, ms));
  return async () => {
    if (performance.now() - since > PART) await wait(0);
    while (sinceInput() < QUIET || document.hidden) await wait(150);
    since = performance.now();
  };
}

/**
 * What the page remembers under a game's id goes to the id it has now: its settings, its place in
 * the panels, the time played and when. What is remembered there already stays; nothing is taken away.
 */
export function moveChoices(from: string, to: string, page: Pick<Storage, "length" | "key" | "getItem" | "setItem">): void {
  const settings = `sfp.${from}.`;
  for (const key of Array.from({ length: page.length }, (_, i) => page.key(i) ?? "")) {
    let next = "";
    if (key.startsWith(settings)) next = `sfp.${storagePrefix(to)}${key.slice(settings.length)}`;
    else if (key.startsWith("psc.") && key.endsWith(`.${from}`)) next = key.slice(0, -from.length) + to;
    if (next && page.getItem(next) === null) page.setItem(next, page.getItem(key) ?? "");
  }
  for (const key of [PLAYED_KEY, PLAYED_AT_KEY]) {
    const kept = page.getItem(key);
    const mine = parsePlayed(kept)[from];
    if (mine) page.setItem(key, mergePlayed(kept, JSON.stringify({ [to]: mine })));
  }
  if (page.getItem("psc.lastGame") === from) page.setItem("psc.lastGame", to);
}
