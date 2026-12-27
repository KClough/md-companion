// The page that opens when more than one game is found on the PC server, and the order of the game
// list everywhere. The page itself is the app's own list (packages/standalone/listpage.ts, through
// serverlist.ts): the server only hands it the games its library found.

import type { Level } from "../games/levels.ts";
import { aboutHtml, aboutInfo } from "./menu.ts";

export interface ChooserEntry {
  id: string;
  /** The game's proper title (the header's for a copy played with the plain player). */
  title: string;
  /** One short note: the version, "no widescreen or Tweaks"; "" for a verified copy. */
  note: string;
  /** What the game adds ("Widescreen + Tweaks"); "" for none. */
  tag?: string;
  /** How ready its extras are; null for none. */
  level?: Level | null;
  /** With more than one copy: one line each, best first. */
  copies?: { label: string; href: string }[];
}

/** What the page is handed (the JSON in its element "games"). */
export interface ChooserData {
  entries: ChooserEntry[];
  /** The id of the game played last: the list starts on it. */
  last: string | null;
  /** The About text. */
  about: string;
}

/** What a title is sorted by: the title without a leading "The" (so "The Terminator" sits under T). */
export function titleKey(title: string): string {
  return title.trim().replace(/^the\s+/i, "");
}

/**
 * The chooser's order, on the PC server's chooser and on the page with no server alike:
 * alphabetical by the title shown, ignoring a leading "The" and case, numbers by
 * value ("Sonic 2" before "Sonic 10"); equal titles by game id. A new list: the one given (the
 * project's order, which other code relies on) is not changed.
 */
export function byTitle<T>(items: T[], title: (item: T) => string, id: (item: T) => string): T[] {
  return items
    .map((item) => ({ item, key: titleKey(title(item)), id: id(item) }))
    .sort((a, b) => TITLES.compare(a.key, b.key) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map(({ item }) => item);
}
/** One collator for every comparison: making one per pair is what made a list of 1,000 games slow to sort. */
const TITLES = new Intl.Collator("en", { sensitivity: "base", numeric: true });

/** The chooser page, for the games in the chooser's order. */
export function chooserPage(entries: ChooserEntry[], last: string | null = null): string {
  const data: ChooserData = { entries, last, about: aboutHtml(aboutInfo()) };
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Choose a game</title>
<style>
  :root { color-scheme: dark; }
  html, body { height: 100%; margin: 0; background: #000; overflow: hidden; }
  body { display: flex; }
</style></head>
<body>
<script type="application/json" id="games">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>
<script type="module">
  import { serverList } from "/packages/standalone/serverlist.ts";
  serverList();
</script>
</body></html>`;
}
