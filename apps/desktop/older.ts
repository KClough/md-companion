// The first start in a new folder: an older MD Companion folder beside this one is found, and its
// saves, play time, settings and game files are copied here. The older folder is only read. The copy
// is made in a folder of its own and counts only once it is whole, so a stop at any moment leaves
// either nothing here or something the next start finishes. No Electron here.
import {
  closeSync,
  type Dirent,
  existsSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  renameSync,
  rmdirSync,
  rmSync,
  statfsSync,
  statSync,
} from "node:fs";
import { mkdir, readFile, utimes, writeFile } from "node:fs/promises";
import { hostname } from "node:os";
import { basename, dirname, isAbsolute, join, relative, sep } from "node:path";
import { CFG_NAME, CHROMIUM_FOLDER, FOLDER_KEYS, folderPath, parseCfg, setCfgLine } from "./cfg.ts";
import type { FolderKey } from "./cfg.ts";
import { atomicWrite, listRomFiles } from "./files.ts";
import { RECORDS_FILE, SETTINGS_FILE, writeCfgLine } from "./portable.ts";
import type { Portable } from "./portable.ts";

/** Holds the copy while it is made. A cfg inside it means the copy is whole and only has to move into place. */
export const STAGED = ".mdcompanion-older-copy";
/** Free space left alone when game files are copied. */
const SPARE_BYTES = 200 * 1024 * 1024;
/** The Deck test window's own folder, beside the program. */
export const DECK_FOLDER = "Deck test";
const DEFAULT_FOLDERS = parseCfg("").folders;
const ANSWER = /^\s*older-folder\s*=\s*(\w+)/m;

interface Place {
  dir: string;
  /** Inside the older folder: copied. Otherwise it stays where it is and the new cfg names it. */
  inside: boolean;
}
export interface Older {
  dir: string;
  places: Record<FolderKey, Place>;
}
/** Why a copy was not made, in words for the player. */
export class NotBrought extends Error {}

const list = (dir: string): Dirent[] => {
  try {
    return readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
};
const isInside = (dir: string, of: string) => {
  const back = relative(of, dir);
  return back !== "" && !isAbsolute(back) && back.split(sep)[0] !== "..";
};
const hasFile = (dir: string): boolean => list(dir).some((e) => (e.isDirectory() ? hasFile(join(dir, e.name)) : true));
/** Games or saves in a Saves folder; what a mere start writes there does not count. */
const used = (saves: string) =>
  list(saves).some((e) => e.name !== RECORDS_FILE && e.name !== "meta" && (!e.isDirectory() || hasFile(join(saves, e.name))));
const newest = (dir: string): number =>
  Math.max(
    0,
    ...list(dir).map((e) => {
      if (e.isDirectory()) return e.name === CHROMIUM_FOLDER ? 0 : newest(join(dir, e.name));
      return statSync(join(dir, e.name), { throwIfNoEntry: false })?.mtimeMs ?? 0;
    }),
  );

/** Where a cfg's folder really is: a Saves folder that is itself a link lies outside, whatever its name. */
function place(base: string, value: string): Place {
  const named = folderPath(base, value);
  const dir = existsSync(named) ? realpathSync(named) : named;
  return { dir, inside: isInside(dir, realpathSync(base)) || (!existsSync(named) && isInside(named, base)) };
}

function readOlder(dir: string): { older: Older; saves: boolean; when: number } | null {
  try {
    const cfgFile = join(dir, CFG_NAME);
    if (!lstatSync(cfgFile).isFile()) return null;
    const { folders } = parseCfg(readFileSync(cfgFile, "utf8"));
    const places = Object.fromEntries(FOLDER_KEYS.map((k) => [k, place(dir, folders[k])])) as Record<FolderKey, Place>;
    const { saves, settings } = places;
    // Saves on a drive that is not there now: offered all the same, and said when they are asked for.
    const away = !saves.inside && !existsSync(saves.dir);
    const hasSaves = away || ["save", "companion"].some((name) => hasFile(join(saves.dir, name)));
    const chosen = (statSync(join(settings.dir, SETTINGS_FILE), { throwIfNoEntry: false })?.size ?? 0) > 4; // more than "{}"
    if (!hasSaves && !used(saves.dir) && !chosen) return null;
    return { older: { dir, places }, saves: hasSaves, when: Math.max(newest(saves.dir), newest(settings.dir)) };
  } catch {
    return null;
  }
}

/**
 * The older folder beside `base`: a neighbour, or a folder one level inside a neighbour, as unpacking
 * makes them, or the folder `base` was unpacked in, or one inside `base` when this version was unpacked loose
 * around it. When `base` is itself alone in such a wrapping folder,
 * the wrapper's neighbours and the folder around it count.
 * One with saves goes before one without, then the one used last. Links are not followed.
 */
export function findOlder(base: string): Older | null {
  const parent = dirname(base);
  const alone = list(parent).every((e) => e.name === basename(base) || e.name.startsWith(".") || e.name === "desktop.ini");
  const found = [base, parent, ...(alone ? [dirname(parent)] : [])]
    .flatMap((around) => [around, ...list(around).flatMap((e) => (e.isDirectory() ? [join(around, e.name)] : []))])
    .filter((dir) => relative(dir, base) !== "")
    .flatMap((dir) => [dir, ...list(dir).flatMap((e) => (e.isDirectory() ? [join(dir, e.name)] : []))])
    // From the wrapper's neighbours the first filter does not see this folder. The Deck test window's folder is no version of its own.
    .filter((dir) => relative(dir, base) !== "" && ![DECK_FOLDER, STAGED].includes(basename(dir)) && !isWaiting(dir))
    .flatMap((dir) => readOlder(dir) ?? [])
    .sort((a, b) => Number(b.saves) - Number(a.saves) || b.when - a.when);
  return found[0]?.older ?? null;
}

/** A whole copy waits to be moved into place: the program must not start before that is done. */
export const isWaiting = (base: string) => existsSync(join(base, STAGED, CFG_NAME));

/**
 * The older folder to ask about, or null: only while this folder has no saves, no games were added
 * and the question was never answered. `first` is a start that found no cfg here: the question then
 * stays open until it is answered, also when ROMs were put here by hand.
 */
export function olderToOffer(p: Portable, first: boolean): Older | null {
  const base = dirname(p.cfgFile);
  const answer = ANSWER.exec(readFileSync(p.cfgFile, "utf8"))?.[1];
  if (answer === "yes" || answer === "no") return null;
  const { roms, saves, settings } = p.cfg.folders;
  if (saves !== DEFAULT_FOLDERS.saves || settings !== DEFAULT_FOLDERS.settings || used(p.dirs.saves)) return null;
  if (!first && answer !== "ask" && (roms !== DEFAULT_FOLDERS.roms || listRomFiles(p.dirs.roms).length > 0)) return null;
  const older = findOlder(base);
  if (older && first) writeCfgLine(p, "start", "older-folder", "ask");
  return older;
}

/** Whether a program is open on these settings, by the lock Chromium keeps in its working folder. */
export function isOpen(settings: string): boolean {
  const dir = join(settings, CHROMIUM_FOLDER);
  if (process.platform === "win32") {
    try {
      // An open program lets others read this file, not write it. Nothing is written here.
      closeSync(openSync(join(dir, "lockfile"), "r+"));
      return false;
    } catch (error) {
      return (error as NodeJS.ErrnoException).code !== "ENOENT";
    }
  }
  try {
    const lock = /^(.*)-(\d+)$/.exec(readlinkSync(join(dir, "SingletonLock")));
    if (!lock || lock[1] !== hostname()) return false;
    process.kill(Number(lock[2]), 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

interface Copied {
  name: string;
  size: number;
  mtimeMs: number;
}

/** Every file of a Saves or Settings folder. A link in it could leave a save behind unseen, so it stops the copy. */
function filesOf(dir: string): Copied[] {
  const out: Copied[] = [];
  const walk = (at: string) => {
    for (const e of readdirSync(join(dir, at), { withFileTypes: true })) {
      const name = join(at, e.name);
      if (at === "" && (e.name === CHROMIUM_FOLDER || e.name.startsWith(".mdcompanion-"))) continue;
      if (e.isDirectory()) walk(name);
      else if (e.isFile()) {
        const { size, mtimeMs } = statSync(join(dir, name));
        out.push({ name, size, mtimeMs });
      } else
        throw new NotBrought(
          `${join(dir, name)} is a link to another place, which cannot be copied. Unpack this version over the older folder instead.`,
        );
    }
  };
  if (existsSync(dir)) walk("");
  return out;
}

const discard = (base: string) => rmSync(join(base, STAGED), { recursive: true, force: true, maxRetries: 3 });

/** The player said no: a fresh start, and never asked again. */
export function declineOlder(p: Portable): Portable {
  try {
    discard(dirname(p.cfgFile));
  } catch {
    // What a stopped copy left takes room, nothing more.
  }
  return writeCfgLine(p, "start", "older-folder", "no");
}

export interface Brought {
  /** Game files copied. */
  games: number;
  /** Where the games stay when they were not copied, and why. */
  gamesStay: { dir: string; noRoom: boolean } | null;
  /** This version lies in the older folder itself, which must then never be called needless. */
  within: boolean;
}

/**
 * Copies the older folder's files beside this folder's own, then marks the copy whole. Nothing here
 * is changed yet: finishBringing does that. Throws with nothing changed when anything goes wrong.
 */
export async function copyOlder(p: Portable, older: Older, tell: (done: number, all: number) => void = () => {}): Promise<Brought> {
  const base = dirname(p.cfgFile);
  const staged = join(base, STAGED);
  const { places } = older;
  const open = () => {
    if (isOpen(places.settings.dir))
      throw new NotBrought("MD Companion is still open in the older folder. Close it, then choose Try again.");
  };
  try {
    discard(base);
    open();
    for (const { dir, inside } of Object.values(places))
      if (!inside && !existsSync(dir)) throw new NotBrought(`${dir} cannot be reached. Connect its drive, then choose Try again.`);
    const own = () => (["saves", "settings"] as const).map((k) => (places[k].inside ? filesOf(places[k].dir) : []));
    const [saves, settings] = own();
    // A ROM folder given to this program at its first start stays the chosen one.
    const chosenRoms = p.cfg.folders.roms !== DEFAULT_FOLDERS.roms;
    let roms: Copied[] = [];
    if (places.roms.inside && !chosenRoms && existsSync(places.roms.dir))
      roms = listRomFiles(places.roms.dir).flatMap(({ name, size }) =>
        existsSync(join(p.dirs.roms, name)) ? [] : [{ name, size, mtimeMs: statSync(join(places.roms.dir, name)).mtimeMs }],
      );
    const { bavail, bsize } = statfsSync(base);
    const wanted = [...saves, ...settings, ...roms].reduce((sum, f) => sum + f.size, 0);
    const noRoom = roms.length > 0 && wanted + SPARE_BYTES > bavail * bsize;
    if (noRoom) roms = [];
    const jobs = { saves, settings, roms };
    const all = saves.length + settings.length + roms.length;
    let done = 0;
    for (const key of FOLDER_KEYS)
      for (const { name, mtimeMs } of jobs[key]) {
        const to = join(staged, DEFAULT_FOLDERS[key], name);
        await mkdir(dirname(to), { recursive: true });
        // Flushed, so that a power cut after the copy counts never leaves an empty save.
        await writeFile(to, await readFile(join(places[key].dir, name)), { flush: true });
        await utimes(to, mtimeMs / 1000, mtimeMs / 1000); // a save's time is its file's
        tell(++done, all);
      }
    open();
    if (JSON.stringify(own()) !== JSON.stringify([saves, settings]))
      throw new NotBrought("The older folder changed while it was copied. Close whatever uses it, then choose Try again.");
    let text = readFileSync(join(older.dir, CFG_NAME), "utf8");
    const was = parseCfg(text).folders;
    for (const key of FOLDER_KEYS) {
      const { dir, inside } = places[key];
      const same = !inside && relative(folderPath(base, was[key]), dir) === "";
      let value = inside ? DEFAULT_FOLDERS[key] : same ? was[key] : dir;
      if (key === "roms" && chosenRoms) value = p.cfg.folders.roms;
      else if (key === "roms" && noRoom) value = dir;
      text = setCfgLine(text, "folders", key, value);
    }
    mkdirSync(staged, { recursive: true });
    atomicWrite(join(staged, CFG_NAME), new TextEncoder().encode(setCfgLine(text, "start", "older-folder", "yes")));
    const stay = !chosenRoms && (noRoom || !places.roms.inside);
    return { games: roms.length, gamesStay: stay ? { dir: places.roms.dir, noRoom } : null, within: isInside(base, older.dir) };
  } catch (error) {
    try {
      discard(base);
    } catch {
      // The next try clears it.
    }
    if (error instanceof NotBrought) throw error;
    throw new NotBrought(
      (error as NodeJS.ErrnoException).code === "ENOSPC"
        ? "There is not enough free space on this drive. Make some room, then choose Try again."
        : "The older folder could not be copied. Check that both folders can be opened, then choose Try again.",
    );
  }
}

function moveInto(from: string, to: string, replace: boolean): void {
  if (!existsSync(to)) {
    renameSync(from, to);
    return;
  }
  if (!lstatSync(from).isDirectory()) {
    if (replace) renameSync(from, to);
    return; // a save or ROM put here by hand in the meantime stays
  }
  for (const name of readdirSync(from)) moveInto(join(from, name), join(to, name), replace);
  if (readdirSync(from).length === 0) rmdirSync(from);
}

/** Moves a whole copy into place, the cfg last. Safe to run again after a stop. */
export function finishBringing(base: string): void {
  const staged = join(base, STAGED);
  for (const key of FOLDER_KEYS) {
    const from = join(staged, DEFAULT_FOLDERS[key]);
    const to = join(base, DEFAULT_FOLDERS[key]);
    mkdirSync(to, { recursive: true });
    if (!existsSync(from)) continue;
    // What a start without saves wrote here (settings.json, records.json, meta) gives way.
    for (const name of readdirSync(from))
      moveInto(join(from, name), join(to, name), key !== "roms" && name !== "save" && name !== "companion");
    if (readdirSync(from).length === 0) rmdirSync(from);
  }
  renameSync(join(staged, CFG_NAME), join(base, CFG_NAME));
  if (readdirSync(staged).length === 0) rmdirSync(staged);
}
