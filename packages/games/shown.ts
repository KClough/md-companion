// How the game list words a game nobody here has worked on: its name out of the cartridge's capitals,
// and a note only where the note tells the player something. Pure: the app's list and the PC
// server's both use it; what is stored stays as the cartridge has it.

import { titlePart } from "../archive/choose.ts";
import { PLAIN_NOTE } from "./copies.ts";
import { GAMES } from "./index.ts";

const SMALL = new Set("a an and at by for from in of on or the to vs with".split(" "));
/** Short names that are said letter by letter. */
const LETTERS = new Set("ATP BC DJ EA F1 FIFA GP IMG MLB MLBPA MTV NBA NCAA NFL NHL PGA RBI TV TNT UFO UK US USA WCW WWF".split(" "));
const ROMAN = /^(?=[IVX])X{0,3}(?:IX|IV|V?I{0,3})$/;

/** A title in capitals as it is written: "ECCO JUNIOR" is "Ecco Junior". Roman numerals stay, and a title with small letters is left as it is. */
export function titleCase(title: string): string {
  if (/\p{Ll}/u.test(title)) return title;
  return title.replace(/\p{L}[\p{L}'’]*/gu, (word, at: number) => {
    const before = title.slice(0, at);
    const small = word.toLowerCase();
    if (/\d$/.test(before) && /^(st|nd|rd|th)$/.test(small)) return small;
    if (SMALL.has(small) && /[^\s:.\-/]\s+$/.test(before) && at + word.length < title.length) return small;
    return LETTERS.has(word) || ROMAN.test(word) ? word : word[0] + small.slice(1);
  });
}

/** A name as players write it, down to its letters and digits: "Addams Family, The" and "The Addams Family" are one. */
function plainName(name: string): string {
  return name
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/,\s*the\b/, "")
    .replace(/^the\s+/, "")
    .replace(/[^a-z0-9]+/g, "");
}

/**
 * Names collections give two of the games here that their own titles do not hold: Phantasy Star IV
 * under its subtitle (spelt both ways), and Beyond Oasis under its European name.
 */
const ALSO_NAMED = ["Phantasy Star: The End of the Millennium", "Phantasy Star: The End of the Millenium", "The Story of Thor"];

let extrasNames: { full: Set<string>; main: Set<string> } | null = null;

/**
 * True when a file's name matches a game this app has its own features for. A hint for a list of
 * file names, read from the name alone: what a file is, is decided from its contents when it is added.
 * "Title - Subtitle" matches "Title: Subtitle" or a game called just "Title"; a different subtitle of
 * a series does not match.
 */
export function likelyExtras(file: string): boolean {
  if (!extrasNames) {
    extrasNames = { full: new Set(ALSO_NAMED.map(plainName)), main: new Set() };
    for (const { game } of GAMES)
      for (const title of [game.title, ...game.title.split(" / ")]) {
        extrasNames.full.add(plainName(title));
        extrasNames.main.add(plainName(title.split(":")[0]));
      }
  }
  const title = titlePart(file);
  const whole = plainName(title);
  return extrasNames.full.has(whole) || extrasNames.main.has(whole) || extrasNames.full.has(plainName(title.split(" - ")[0]));
}

/**
 * The name and note of a copy in the list. "Plays without widescreen or Tweaks" stands only on a
 * copy of a game that has them here, by its title or its file's name; on any other it says nothing.
 */
export function shownCopy(copy: { title: string; note: string; plain?: boolean; file?: string }): { title: string; note: string } {
  if (!copy.plain) return { title: copy.title, note: copy.note };
  const tells = copy.note !== PLAIN_NOTE || likelyExtras(copy.title) || likelyExtras(copy.file ?? "");
  return { title: titleCase(copy.title), note: tells ? copy.note : "" };
}
