// Leaves out of the page's first script the parts of a game that only playing it needs (join.ts).
//
// The list, the search for a game's name and the check of a ROM file need every game's title, Tweaks and rules to
// recognise its ROM. They never need its widescreen rules (`wideView`), its watcher (`watch`) or its panels
// (`pagePanels`), which are most of the app. So the first script gets each game's module with a placeholder for each
// of those, and without the functions, constants and imports that nothing else in it uses. The whole module goes with
// everything it imports into the game's own script, loaded when the game is chosen
// (packages/standalone/wholegame.ts).
//
// This relies on how the project's formatter writes a game's object and the list of games. A module written in any
// other way stays whole in the first script: larger, but correct.

import type { Module } from "./join.ts";
import { NAME, partsOf, upTo } from "./pieces.ts";
import { shorten } from "./shorten.ts";

/** The placeholder's name in the joined script. It is a function, like what it replaces, and throws when called. */
export const LATER = "mod_later";

/** The properties of a game (GameModule) that only a running game uses. */
const PLAYED = ["wideView", "watch"];

/** True if `text` uses `name`. A property of that name that holds the placeholder does not count. */
const has = (text: string, name: string) =>
  new RegExp(`(?<![\\w$])${name.replaceAll("$", "\\$")}(?![\\w$])(?!\\s*:\\s*${LATER}\\b)`).test(text);

/** The properties of the object literal whose contents start at `at`: the position and name of each ("" for a spread). */
function objectParts(js: string, at: number): { name: string; from: number; to: number }[] {
  return partsOf(js, at, "}").map(({ from, to }) => ({
    name: new RegExp(`^${NAME}(?=\\s*(?:[:(]|$))`).exec(js.slice(from, to).trimEnd())?.[0] ?? "",
    from,
    to,
  }));
}

/**
 * A module without the functions and constants that neither `body` nor its exports reach, and with only the imports
 * it still uses. Side effects of computing such a constant happen when the whole module runs.
 */
function pruned(m: Module, body: string): Module {
  const pieces: { name: string; text: string }[] = [];
  let done = 0;
  const statement = new RegExp(`^(?:(?:async\\s+)?function\\s*\\*?\\s*(${NAME})\\s*\\(|const\\s+(${NAME})\\s*=)`, "gm");
  for (const found of body.matchAll(statement)) {
    if (found.index < done) continue;
    const at = found.index + found[0].length;
    const end = found[1] ? upTo(body, upTo(body, upTo(body, at, ")") + 1, "{") + 1, "}") + 1 : upTo(body, at, ";") + 1;
    // `const a = 1, b = 2;` declares more than one name: it stays.
    if (found[2] && upTo(body, at, ",;") < end - 1) continue;
    pieces.push({ name: "", text: body.slice(done, found.index) }, { name: found[1] ?? found[2], text: body.slice(found.index, end) });
    done = end;
  }
  pieces.push({ name: "", text: body.slice(done) });
  const exported = new Set(m.exports.values());
  const short = pieces.map((p) => ({ ...p, text: shorten(m.name, p.text), kept: !p.name || exported.has(p.name) }));
  for (let more = short.filter((p) => p.kept); more.length; ) {
    const said = more.map((p) => p.text).join("\n");
    more = short.filter((p) => !p.kept && has(said, p.name));
    for (const p of more) p.kept = true;
  }
  // In their original order: a constant is computed before what uses it.
  const text = short
    .filter((p) => p.kept)
    .map((p) => p.text)
    .join("\n");
  return {
    ...m,
    imports: m.imports
      .map((i) => ({
        ...i,
        names: i.names.filter(([, mine]) => has(text, mine)),
        whole: i.whole && has(text, i.whole) ? i.whole : undefined,
      }))
      .filter((i, n) => i.names.length || i.whole || !(m.imports[n].names.length || m.imports[n].whole)),
    body: text,
  };
}

/** A game's module with placeholders for what only a running game uses; null where nothing would be left out. */
export function forList(m: Module): Module | null {
  const start = /^const game\s*=\s*\{/m.exec(m.body);
  if (!start || m.exports.get("game") !== "game") return null;
  const late = objectParts(m.body, start.index + start[0].length).filter((p) => PLAYED.includes(p.name));
  if (!late.length) return null;
  let body = m.body;
  for (const { name, from, to } of late.reverse()) body = `${body.slice(0, from)}${name}: ${LATER}${body.slice(to)}`;
  return pruned(m, body);
}

/** A game whose panels are loaded later: its module file, and the panels' name in the list of games. */
export interface LateGame {
  path: string;
  panels: string;
}

/** The list of games (packages/games/index.ts) with a placeholder for each game's panels, and the games concerned. */
export function listWithoutPanels(m: Module): { list: Module; late: LateGame[] } {
  const start = /^const GAMES\s*=\s*\[/m.exec(m.body);
  if (!start) throw new Error(`${m.name}: no list of games`);
  const late: (LateGame & { from: number; to: number })[] = [];
  for (const line of partsOf(m.body, start.index + start[0].length, "]")) {
    if (m.body[line.from] !== "{") continue;
    const parts = objectParts(m.body, line.from + 1);
    const text = (name: string) => {
      const part = parts.find((p) => p.name === name);
      return part && m.body.slice(part.from, part.to).trim();
    };
    const path = /^path\s*:\s*"([^"]+)"$/.exec(text("path") ?? "")?.[1];
    const panels = new RegExp(`^pagePanels\\s*:\\s*(${NAME})$`).exec(text("pagePanels") ?? "")?.[1];
    if (path?.endsWith("/module.ts") && panels && !late.some((l) => l.path === path))
      late.push({ path, panels, ...parts.find((p) => p.name === "pagePanels")! });
  }
  let body = m.body;
  for (const { from, to } of late.toReversed()) body = `${body.slice(0, from)}pagePanels: ${LATER}${body.slice(to)}`;
  return { list: pruned(m, body), late };
}
