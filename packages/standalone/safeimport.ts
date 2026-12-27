// Writes imported saves so that an import either finishes or leaves every save as it was.
//
// Before the first save is replaced, each one the import will replace is copied aside, and one list
// of them is written with the state "undo". The new saves then go into the app's own store. One
// write turns the list to "done": from then on the import counts, and what is left (the settings,
// the saves folder, clearing the copies) can be done again. A start that finds "undo" puts the old
// saves back before anything reads one; a start that finds "done" finishes the rest.
// Plain: no browser needed, tested in Node (test/safeimport.test.ts).

import { crc32 } from "../machine/src/hash.ts";
import type { KeyStore } from "./routes.ts";
import type { SavesFolder } from "./savesfolder.ts";

/** Outside the parts that are exported or sent to the saves folder (backup.ts, keptKey). */
const PLACE = "import/";
const LIST = `${PLACE}list`;

export interface NewSave {
  key: string;
  savedAt?: number;
  bytes(): Uint8Array;
}

interface Item {
  key: string;
  /** What tells the imported save from another: its size and checksum. */
  mark: string;
  /** The save it replaces, and where its copy lies; null when there was none. */
  old: { copy: string; savedAt: number; mark: string } | null;
}

interface List {
  /** "kept": the import is over, but these saves were left alone and their old copies are still here. */
  state: "undo" | "done" | "kept";
  at: number;
  items: Item[];
  settings: Record<string, string>;
}

type SetSetting = (key: string, value: string) => void;

/** How an import that stopped was put back. */
export interface Stopped {
  /** The games (or "log/<name>") whose saves were left as they are, because they are newer or their old copy is gone. */
  left: string[];
  /** Not everything could be put back yet: the next start tries again. */
  failed: boolean;
}

/** Thrown when an import could not be finished and was put back. */
export class ImportStopped extends Error implements Stopped {
  left: string[];
  failed: boolean;
  constructor(left: string[], failed: boolean) {
    super("The import did not finish.");
    this.left = left;
    this.failed = failed;
  }
}

/** Thrown when a save here could not be read, so it could not be copied aside. Nothing was changed: the fault may pass. */
export class SaveUnreadable extends Error {
  owner: string;
  constructor(owner: string) {
    super("Nothing was imported: a save on this device could not be read.");
    this.owner = owner;
  }
}

export const unreadableText = ({ owner }: SaveUnreadable, titleOf: (id: string) => string): string =>
  `Nothing was imported: a ${owner.startsWith("log/") ? "playthrough log" : `save of ${titleOf(owner)}`} on this device could not be read.`;

/** The player's sentence for an import that stopped. */
export function stoppedText({ left, failed }: Stopped, titleOf: (id: string) => string): string {
  if (failed)
    return "The import did not finish, and your saves could not all be put back yet. Free some space, then close the app and open it again before you play.";
  if (!left.length) return "The import did not finish. Your saves are as they were before it. Import the file again.";
  const names = new Set(left.map((id) => (id.startsWith("log/") ? "a playthrough log" : titleOf(id))));
  return `The import did not finish. Your saves are as they were before it, except for ${[...names].join(", ")}: newer saves, or saves that could not safely be put back, were left as they are.`;
}

const markOf = (bytes: Uint8Array) => `${bytes.length}:${crc32(bytes)}`;

/** The game a save belongs to; a playthrough log stands for itself. */
function ownerOf(key: string): string {
  const [part, name] = key.split("/");
  return part === "log" ? `log/${name}` : name;
}

async function readList(store: KeyStore): Promise<List | null> {
  const entry = await store.get(LIST);
  return entry ? (JSON.parse(new TextDecoder().decode(entry.bytes)) as List) : null;
}

const writeList = (store: KeyStore, list: List) => store.set(LIST, new TextEncoder().encode(JSON.stringify(list)));

/** Clears the copies `list` does not name, and says whether there were any. */
async function sweep(store: KeyStore, list: List | null): Promise<boolean> {
  const named = new Set([LIST, ...(list?.items ?? []).map((i) => i.old?.copy)]);
  const loose = (await store.keys(PLACE)).filter((key) => !named.has(key));
  for (const key of loose) await store.delete(key);
  return loose.length > 0;
}

/** One import or recovery at a time over all tabs of a browser: a second tab's start must not undo a live import. */
function alone<T>(job: () => Promise<T>): Promise<T> {
  const locks = globalThis.navigator?.locks as LockManager | undefined;
  return locks ? (locks.request("md-companion-import", job) as Promise<T>) : job();
}

/**
 * Puts every save back as the list says, and gives the games left alone. Safe to stop and repeat:
 * a save is only written while it is the imported one, and the list goes last, after the copies.
 * A game with a save that is neither the old nor the imported one was played or synced since: all
 * of it is left.
 */
async function putBack(store: KeyStore, list: List): Promise<string[]> {
  const back: Item[] = [];
  const left: Item[] = [];
  for (const owner of new Set(list.items.map((i) => ownerOf(i.key)))) {
    const items = list.items.filter((i) => ownerOf(i.key) === owner);
    const undo: Item[] = [];
    let safe = true;
    for (const item of items) {
      const { key, mark, old } = item;
      const have = await store.get(key);
      const now = have && markOf(have.bytes);
      if (old ? now === old.mark && have?.savedAt === old.savedAt : !have) continue;
      const copy = old && (await store.get(old.copy));
      if ((now !== mark && now !== old?.mark) || (old && (!copy || markOf(copy.bytes) !== old.mark))) safe = false;
      undo.push(item);
    }
    if (safe) back.push(...undo);
    else left.push(...items);
  }
  // The added ones go first: that makes room on a full device.
  for (const { key, old } of back) if (!old) await store.delete(key);
  for (const { key, old } of back) {
    if (!old) continue;
    const copy = await store.get(old.copy);
    if (!copy) throw new Error("an old save could not be read");
    await store.set(key, copy.bytes, old.savedAt);
  }
  const kept: List | null = left.length ? { ...list, state: "kept", items: left, settings: {} } : null;
  await sweep(store, kept);
  if (kept) await writeList(store, kept);
  else await store.delete(LIST);
  return [...new Set(left.map((i) => ownerOf(i.key)))];
}

/**
 * What follows "done": the settings, the saves folder, then the copies and last the list go. Gives the
 * settings that were refused. `again` is a start after a stop: the folder may hold newer saves by
 * then (or these same ones), and those are not written over.
 */
async function finish(store: KeyStore, list: List, setSetting: SetSetting, folder: SavesFolder | null, again: boolean): Promise<string[]> {
  const refused: string[] = [];
  for (const [key, value] of Object.entries(list.settings)) {
    try {
      setSetting(key, value);
    } catch {
      refused.push(key);
    }
  }
  try {
    const newer = new Set(again && folder ? (await folder.list()).filter((f) => f.savedAt > list.at).map((f) => f.key) : []);
    for (const { key, mark } of folder ? list.items : []) {
      if (key.startsWith("log/") || newer.has(key)) continue; // logs stay on the device
      const have = await store.get(key);
      if (have && markOf(have.bytes) === mark) await folder?.write(key, have.bytes).catch(() => {});
    }
  } catch {
    // a folder that fails never fails the import, as with any save (savesfolder.ts)
  }
  try {
    await sweep(store, null);
    await store.delete(LIST);
  } catch {
    // the next start does it again
  }
  return refused;
}

/** Ends an import that stopped; null when there was nothing to put back. Throws when that cannot be done yet. */
async function settle(store: KeyStore, setSetting: SetSetting, folder: SavesFolder | null): Promise<string[] | null> {
  const list = await readList(store);
  if (list?.state === "undo") return putBack(store, list);
  if (list?.state !== "done") {
    // Copies no list names: the import stopped while they were being made, and no save was touched.
    return (await sweep(store, list).catch(() => false)) ? [] : null;
  }
  await finish(store, list, setSetting, folder, true);
  return null;
}

/**
 * For every start, before anything reads a save. `store` is the app's own, without the saves
 * folder's mirror. With no import left over it is one look-up. Gives what the player must be told.
 */
export async function recoverImport(store: KeyStore, setSetting: SetSetting, folder: SavesFolder | null): Promise<Stopped | null> {
  // A store that cannot even be listed is told of by the start itself.
  if (!(await store.keys(PLACE).catch(() => [])).length) return null;
  try {
    const left = await alone(() => settle(store, setSetting, folder));
    return left && { left, failed: false };
  } catch {
    return { left: [], failed: true };
  }
}

/**
 * Replaces the saves and settings with these, whole or not at all. `store` is the app's own; the
 * folder gets its copies once the import counts. Gives the settings that were refused. Throws an
 * ImportStopped after putting everything back, a SaveUnreadable, or an Error with the player's
 * sentence when nothing was begun.
 */
export function replaceSaves(
  store: KeyStore,
  files: NewSave[],
  settings: Record<string, string>,
  setSetting: SetSetting,
  folder: SavesFolder | null,
): Promise<string[]> {
  return alone(async () => {
    try {
      await settle(store, setSetting, folder);
    } catch {
      throw new Error(
        "Nothing was imported: an earlier import must be put right first. Free some space, then close the app and open it again.",
      );
    }
    const list: List = { state: "undo", at: Date.now(), items: [], settings };
    try {
      for (const file of files) {
        const have = await store.get(file.key).catch(() => {
          throw new SaveUnreadable(ownerOf(file.key));
        });
        const old = have && { copy: `${PLACE}old/${list.at}-${list.items.length}`, savedAt: have.savedAt, mark: markOf(have.bytes) };
        if (have && old) await store.set(old.copy, have.bytes);
        list.items.push({ key: file.key, mark: markOf(file.bytes()), old });
      }
      await writeList(store, list);
    } catch (e) {
      await readList(store)
        .then((there) => sweep(store, there))
        .catch(() => false);
      if (e instanceof SaveUnreadable) throw e;
      throw new Error(
        "Nothing was imported: your saves could not be copied aside first. The device may be full. Free some space and try again.",
      );
    }
    const done: List = { ...list, state: "done" };
    try {
      for (const file of files) await store.set(file.key, file.bytes(), file.savedAt);
      done.at = Date.now();
      await writeList(store, done);
    } catch {
      // A write can be reported as failed and still be there: what the store holds decides.
      const there = await readList(store).catch(() => null);
      if (there?.state !== "done") {
        const left = await putBack(store, list).catch(() => null);
        throw new ImportStopped(left ?? [], !left);
      }
    }
    return finish(store, done, setSetting, folder, false);
  });
}
