// Joins the page's scripts into one, plus one for each game, so that a start loads two files for any number of games.
//
// Every module becomes a function that is called once, in the order the browser would have run
// them: what it imports are constants at its top, what it exports is what it returns. The text of a
// module is otherwise unchanged, except that comments and unneeded whitespace are removed (shorten.ts). A comment
// before it names its file.
//
// Two modules that import each other cannot both be first. As in the browser, the functions of the
// later one are there before either runs, and the rest of what it exports as soon as it has run: it is
// a function that can stop, once its own functions exist and before its first statement.
//
// The first script holds the page, the list and what is needed to recognise every game. What only a running game
// needs is in that game's own script, loaded when it is chosen (split.ts). It holds everything the game needs beyond
// the first script, so a start never loads a third.
//
// This reads the import and export statements as the project's formatter writes them, each starting
// its own line. Whatever it does not know (a name exported with `let`, a default export, `import()`)
// stops the build with the file's name: nothing is guessed. The page's own test runs what comes out.

import { existsSync, readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { dirname, relative, resolve, sep } from "node:path";
import { NAME, upTo } from "./pieces.ts";
import { shorten } from "./shorten.ts";
import { LATER, forList, listWithoutPanels } from "./split.ts";

export interface Module {
  /** The file, from the repository's top, with forward slashes. */
  name: string;
  imports: { from: string; names: [theirs: string, mine: string][]; whole?: string }[];
  /** Exported names, and the module's own name for each. */
  exports: Map<string, string>;
  /** Names exported again from another file: the file, and the name there. */
  again: Map<string, [from: string, theirs: string]>;
  /** Files all of whose exports are exported again. */
  all: string[];
  body: string;
}

/** What one module takes from another: as a pattern's parts, its own names for them, and its name for the whole. */
interface Wanted {
  names: string[];
  mine: string[];
  whole?: string;
}

const IMPORT = new RegExp(`^import\\s*(?:(?:\\{([^{}]*)\\}|\\*\\s*as\\s+(${NAME}))\\s*from\\s*)?"([^"\\n]+)";`);
const EXPORT_LIST = /^export\s*\{([^{}]*)\}\s*(?:from\s*"([^"\n]+)")?\s*;/;
const EXPORT_ALL = /^export\s*\*\s*from\s*"([^"\n]+)";/;
const EXPORT_OWN = new RegExp(`^export\\s+(?=(?:const|(?:async\\s+)?function\\s*\\*?|class)\\s+(${NAME}))`);
const EXPORT_PARTS = /^export\s+(?=const\s*[[{]([^[\]{}:=]*)[\]}]\s*=)/;
const STATEMENT = /^(?:import|export)\b/gm;

/** "a, b as c" as pairs of names; types are blanks by now. */
function pairs(list: string, name: string): [string, string][] {
  return list
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const m = new RegExp(`^(${NAME})(?:\\s+as\\s+(${NAME}))?$`).exec(part);
      if (!m) throw new Error(`${name}: cannot read the name "${part}"`);
      return [m[1], m[2] ?? m[1]];
    });
}

/** The further names of `export const a = 1, b = 2;`, whose first name ends at `i`. */
function moreNames(js: string, i: number, name: string): string[] {
  const out: string[] = [];
  for (;;) {
    i = upTo(js, i, ",;");
    if (js[i] === ";") return out;
    const m = new RegExp(`\\s*(${NAME})\\s*=`, "y");
    m.lastIndex = i + 1;
    const got = m.exec(js);
    if (!got) throw new Error(`${name}: cannot read the names of an export`);
    out.push(got[1]);
    i = m.lastIndex;
  }
}

/** A module's statements taken apart. `at` gives the file a specifier names. */
export function readModule(name: string, js: string, at: (spec: string) => string): Module {
  const out: Module = { name, imports: [], exports: new Map(), again: new Map(), all: [], body: "" };
  if (/\bimport\s*\(|\bimport\s*\.\s*meta\b/.test(js))
    throw new Error(`${name}: import() and import.meta have no place in one joined script`);
  if (/\b(?:mod|run|link)_\d+\b/.test(js)) throw new Error(`${name}: names like mod_1 are the joined script's own`);
  let done = 0;
  for (const { index } of js.matchAll(STATEMENT)) {
    if (index < done) continue;
    const rest = js.slice(index);
    let m = EXPORT_OWN.exec(rest);
    let left = "";
    if (m) {
      out.exports.set(m[1], m[1]);
      const first = index + rest.indexOf(m[1], m[0].length) + m[1].length;
      if (/^export\s+const\b/.test(rest)) for (const own of moreNames(js, first, name)) out.exports.set(own, own);
    } else if ((m = EXPORT_PARTS.exec(rest))) for (const [own] of pairs(m[1], name)) out.exports.set(own, own);
    else if ((m = IMPORT.exec(rest))) out.imports.push({ from: at(m[3]), names: pairs(m[1] ?? "", name), whole: m[2] });
    else if ((m = EXPORT_LIST.exec(rest))) {
      const from = m[2] && at(m[2]);
      if (from) out.imports.push({ from, names: [] });
      for (const [mine, as] of pairs(m[1], name)) {
        if (from) out.again.set(as, [from, mine]);
        else out.exports.set(as, mine);
      }
    } else if ((m = EXPORT_ALL.exec(rest))) {
      const from = at(m[1]);
      out.imports.push({ from, names: [] });
      out.all.push(from);
    } else throw new Error(`${name}: cannot join "${rest.slice(0, 80).split("\n")[0]}"`);
    // A statement over several lines keeps its lines, so that a line number still helps.
    left = m[0].replace(/[^\n]+/g, "");
    out.body += js.slice(done, index) + left;
    done = index + m[0].length;
  }
  out.body += js.slice(done);
  return out;
}

/**
 * The same script with every character beyond the first 256 written as its \u escape, which means the same in
 * strings, templates and regular expressions. An engine stores a script in one byte a character only if every
 * character fits; a few hundred dashes, arrows and curly quotes doubled the memory of the whole.
 */
export function oneByte(js: string): string {
  const after = /\\[^\0-\xff]/.exec(js);
  if (after) throw new Error(`a letter beyond the first 256 straight after a backslash: "${js.slice(after.index - 20, after.index + 20)}"`);
  return js.replace(/[^\0-\xff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
}

/** The folder of the games' own scripts, beside the first one. */
export const PARTS = "games";

/** The first line of each script. Comments are removed from the source, so the licence is named here. */
const NOTICE =
  "/*! MD Companion. GNU General Public License, version 3: LICENSE.txt, beside this page, with the third-party notices in THIRD_PARTY.md. */\n";

const INDEX = "packages/games/index.ts";
const WHOLE = "packages/standalone/wholegame.ts";
/** Matches a game's module file. */
const GAME = /^packages\/games\/[^/]+\/module\.ts$/;
/** A module needed by at least this many games goes into the first script; others go into each game's own. */
const MANY = 10;

/** A game's own script. */
export interface Part {
  /** The game's module file, as the list of games names it. */
  path: string;
  /** The script's file name. */
  file: string;
  js: string;
  /** The source files in it, in the order they run. */
  modules: string[];
}

export interface Joined {
  js: string;
  /** The files in the first script, in the order they run. */
  modules: string[];
  parts: Part[];
}

/** The script of `entry` (a .ts file under `root`) with what it imports, and each game's own script. */
export function join(root: string, entry: string): Joined {
  const modules = new Map<string, Module>();
  const load = (name: string): Module => {
    const known = modules.get(name);
    if (known) return known;
    if (!name.startsWith("packages/") || /\/(test|cli)\//.test(name)) throw new Error(`not a page script: ${name}`);
    const file = resolve(root, name);
    const at = (spec: string) => {
      if (spec.startsWith("node:")) throw new Error(`${name} imports ${spec}: the page cannot run Node`);
      if (!/^\.\.?\/.*\.ts$/.test(spec)) throw new Error(`${name} imports ${spec}: every page import names its .ts file`);
      const dep = resolve(dirname(file), spec);
      if (!existsSync(dep)) throw new Error(`${name} imports ${spec}, which is not there`);
      return relative(root, dep).split(sep).join("/");
    };
    const source = readFileSync(file, "utf8");
    if (/[\u2002\ufeff]/.test(source)) throw new Error(`${name}: write a wide or empty blank as its code`);
    // Removing a type that held a character of several bytes leaves one of these blanks in its place.
    const module = readModule(
      name,
      stripTypeScriptTypes(source)
        .replaceAll("\r\n", "\n")
        .replace(/[\u2002\ufeff]/g, " "),
      at,
    );
    modules.set(name, module);
    return module;
  };
  /** `starts` and all they import, in execution order, without what `there` already holds. */
  const inOrder = (starts: string[], module: (name: string) => Module, there: ReadonlySet<string> = new Set()): Module[] => {
    const seen = new Set(there);
    const order: Module[] = [];
    const visit = (name: string) => {
      if (seen.has(name)) return;
      seen.add(name);
      const m = module(name);
      for (const { from } of m.imports) visit(from);
      order.push(m);
    };
    for (const name of starts) visit(name);
    return order;
  };

  /** The file that makes what `file` exports as `name`, and its name there. */
  const origin = (file: string, name: string, seen = new Set<string>()): [string, string] | null => {
    const m = load(file);
    if (seen.has(file)) return null;
    seen.add(file);
    if (m.exports.has(name)) return [file, name];
    const again = m.again.get(name);
    if (again) return origin(...again);
    for (const from of m.all) {
      const found = origin(from, name, seen);
      if (found) return found;
    }
    return null;
  };

  // The first script, with placeholders for what is loaded later. A game whose module is imported by another one here stays whole.
  const split = inOrder([entry], load).some((m) => m.name === INDEX) ? listWithoutPanels(load(INDEX)) : null;
  const whole = new Set<string>();
  const light = new Map<string, Module>();
  const listed = (name: string): Module => {
    if (!split || (name !== INDEX && !GAME.test(name)) || whole.has(name)) return load(name);
    if (name === INDEX) return split.list;
    if (!light.has(name)) light.set(name, forList(load(name)) ?? load(name));
    return light.get(name)!;
  };
  const isLight = (name: string) => name !== INDEX && listed(name) !== load(name);
  let first: Module[];
  for (;;) {
    first = inOrder([entry], listed);
    const wanted = first.filter((m) => m.name !== INDEX).flatMap((m) => m.imports.map((i) => i.from));
    const shared = wanted.filter(isLight);
    if (!shared.length) break;
    for (const name of shared) whole.add(name);
  }

  // The games with something left out, and where each one's panels are exported.
  const panels = new Map<string, [file: string, name: string]>();
  for (const { path, panels: mine } of split?.late ?? []) {
    const taken = load(INDEX).imports.flatMap(({ from, names }) =>
      names.filter(([, as]) => as === mine).map(([theirs]) => origin(from, theirs)),
    );
    if (!taken[0]) throw new Error(`${INDEX}: ${mine} comes from nowhere`);
    panels.set(path, taken[0]);
  }
  const games = first.map((m) => m.name).filter((name) => isLight(name) || panels.has(name));
  /** The files that are complete in the first script. */
  const there = new Set(first.map((m) => m.name).filter((name) => !isLight(name)));
  const partOf = (path: string) =>
    inOrder([...(isLight(path) ? [path] : []), ...(panels.has(path) ? [panels.get(path)![0]] : [])], load, there);
  const users = new Map<string, number>();
  for (const path of games) for (const { name } of partOf(path)) users.set(name, (users.get(name) ?? 0) + 1);
  const many = [...users].filter(([name, n]) => n >= MANY && !inOrder([name], load, there).some((m) => isLight(m.name)));
  // Inserted before the page itself, which stays last.
  first.splice(
    -1,
    0,
    ...inOrder(
      many.map(([name]) => name),
      load,
      there,
    ),
  );
  for (const [name] of many) there.add(name);

  const ids = new Map(first.map((m, i) => [m.name, i]));
  const parts = games.map((path): Part & { takes: number[] } => {
    const order = partOf(path);
    const own = new Map([...ids, ...order.map((m, i): [string, number] => [m.name, first.length + i])]);
    const js = written(order, first.length, (name) => own.get(name)!, origin);
    const gives = [
      ...(isLight(path) ? [`game: mod_${own.get(path)}.game`] : []),
      ...(panels.has(path) ? [`panels: mod_${own.get(panels.get(path)![0])}.${panels.get(path)![1]}`] : []),
    ];
    const said = `return { ${gives.join(", ")} };`;
    const takes = [...new Set([...`${js}${said}`.matchAll(/\bmod_(\d+)\b/g)].map((m) => Number(m[1])))].filter((n) => n < first.length);
    const top = takes.map((n) => `const mod_${n} = take(${n});`).join(" ");
    return {
      path,
      file: `${path.split("/")[2]}.js`,
      js: oneByte(`${NOTICE}export default (take) => {${top}\n${js}${said}\n};\n`),
      modules: order.map((m) => m.name),
      takes,
    };
  });
  if (parts.length) {
    const at = first.findIndex((m) => m.name === WHOLE);
    if (at < 0) throw new Error(`${WHOLE} is not in the page: nothing would make a game whole`);
    first[at] = { ...first[at], body: reader(first[at], parts) };
  }
  const later = parts.length ? `const ${LATER} = () => { throw new Error("this game's own script has not been read"); };\n` : "";
  return {
    js: oneByte(`${NOTICE}${later}${written(first, 0, (name) => ids.get(name)!, origin)}`),
    modules: first.map((m) => m.name),
    parts: parts.map(({ path, file, js, modules }) => ({ path, file, js, modules })),
  };
}

/** The body of wholegame.ts in the built page: a function that loads a game's script once and puts its parts into the game. */
function reader(m: Module, parts: (Part & { takes: number[] })[]): string {
  const files = parts.map((p) => `${JSON.stringify(p.path)}: ${JSON.stringify(p.file)}`);
  const takes = [...new Set(parts.flatMap((p) => p.takes))].sort((a, b) => a - b).map((n) => `${n}: () => mod_${n}`);
  let found = false;
  const body = m.body.replace(/^async function wholeGame\([^)]*\)[^{]*\{\s*\}/m, () => {
    found = true;
    return `const FILES = { ${files.join(", ")} };
const TAKES = { ${takes.join(", ")} };
const reading = new Map();
function wholeGame(known) {
  const file = Object.hasOwn(FILES, known.path) ? FILES[known.path] : "";
  if (!file) return Promise.resolve();
  if (!reading.has(file)) {
    const read = import("./${PARTS}/" + file).then((part) => {
      const { game, panels } = part.default((n) => TAKES[n]());
      if (game) Object.assign(known.game, game);
      if (panels) known.pagePanels = panels;
    });
    reading.set(file, read);
    read.catch(() => reading.delete(file));
  }
  return reading.get(file);
}`;
  });
  if (!found) throw new Error(`${m.name}: no wholeGame to put the reader in place of`);
  return body;
}

/**
 * Writes out the modules of one script: `order` in execution order, numbered from `base`. `idOf` gives the number of
 * any file they import; below `base` it is a module of the first script.
 */
function written(
  order: Module[],
  base: number,
  idOf: (name: string) => number,
  origin: (file: string, name: string) => [string, string] | null,
): string {
  const end = base + order.length;
  // What each module imports, by the file that makes it: a name exported again is taken from where it began.
  const wants = order.map((m) => {
    const wanted = new Map<number, Wanted>();
    const want = (file: string) => {
      const n = idOf(file);
      if (!wanted.has(n)) wanted.set(n, { names: [], mine: [] });
      return wanted.get(n)!;
    };
    for (const { from, names, whole } of m.imports) {
      if (whole) want(from).whole = whole;
      for (const [theirs, mine] of names) {
        const made = origin(from, theirs);
        if (!made) throw new Error(`${m.name} imports ${theirs}, which ${from} does not export`);
        const w = want(made[0]);
        w.names.push(made[1] === mine ? mine : `${made[1]}: ${mine}`);
        w.mine.push(mine);
      }
    }
    return wanted;
  });

  // The modules another one needs before their own turn, by the place of the first module of their circle.
  const reached = (from: number) => {
    const seen = new Set([from]);
    for (const n of seen) for (const { from: dep } of n < base ? [] : order[n - base].imports) seen.add(idOf(dep));
    return seen;
  };
  const early = new Map<number, number>();
  for (const [k, wanted] of wants.entries())
    for (const n of wanted.keys()) {
      const i = base + k;
      if (n > i && !early.has(n)) early.set(n, Math.min(...[...reached(n)].filter((x) => x <= i && reached(x).has(n))));
    }

  /** What is said when a module has run, for those that took its exports before. */
  const waiting = new Map<number, string[]>();
  const wait = (n: number, link: string) => waiting.set(n, [...(waiting.get(n) ?? []), link]);
  /** The imports of module `i` that have to be taken again later, each by a function of its own; the text for the module's top. */
  const linked = (i: number, deps: number[]): string =>
    deps
      .map((n) => {
        const { names, mine, whole } = wants[i - base].get(n)!;
        const take = [names.length ? `({ ${names.join(", ")} } = mod_${n});` : "", whole ? `${whole} = mod_${n};` : ""].join(" ");
        const all = [...mine, ...(whole ? [whole] : [])];
        return all.length ? `let ${all.join(", ")}; link_${i}[${n}] = () => { ${take} };` : `link_${i}[${n}] = () => {};`;
      })
      .join(" ");
  const gives = (i: number): string => {
    const m = order[i - base];
    const out = [...m.exports].map(([as, mine]) => (as === mine ? as : `${as}: ${mine}`));
    for (const [as, [from, theirs]] of m.again) {
      const made = origin(from, theirs);
      if (!made) throw new Error(`${m.name} exports ${theirs}, which ${from} does not`);
      out.push(`get ${as}() { return mod_${idOf(made[0])}.${made[1]}; }`);
    }
    for (const from of m.all) {
      if (idOf(from) > i) throw new Error(`${m.name} exports all of ${from}, which imports it`);
      out.unshift(`...mod_${idOf(from)}`);
    }
    return `{ ${out.join(", ")} }`;
  };

  let js = "";
  for (let i = base; i < end; i++) {
    const m = order[i - base];
    const ahead = [...early].filter(([, at]) => at === i).map(([n]) => n);
    for (const n of ahead) {
      const { name, body, exports } = order[n - base];
      const functions = [...exports].filter(([, mine]) =>
        new RegExp(`^(?:async\\s+)?function\\s*\\*?\\s*${mine.replaceAll("$", "\\$")}\\b`, "m").test(body),
      );
      const first = `{ ${functions.map(([as, mine]) => `${as}: ${mine}`).join(", ")} }`;
      js += `// ${name}\nconst link_${n} = {};\nconst run_${n} = (function* () {${linked(n, [...wants[n - base].keys()])} yield ${first};\n${shorten(name, body)}\nreturn ${gives(n)};\n})();\nlet mod_${n} = run_${n}.next().value;\n`;
    }
    for (const n of ahead)
      for (const dep of wants[n - base].keys()) {
        if (dep < i || early.get(dep) === i) js += `link_${n}[${dep}]();\n`;
        if (dep >= i) wait(dep, `link_${n}[${dep}]();`);
      }
    if (early.has(i)) js += `mod_${i} = run_${i}.next().value;\n`;
    else {
      const later = [...wants[i - base].keys()].filter((n) => n > i);
      if (later.length) js += `const link_${i} = {};\n`;
      const top = [...wants[i - base]]
        .filter(([n]) => n < i)
        .map(
          ([n, { names, whole }]) =>
            `${names.length ? `const { ${names.join(", ")} } = mod_${n};` : ""}${whole ? `const ${whole} = mod_${n};` : ""}`,
        );
      const again = later.map((n) => `link_${i}[${n}]();`);
      js += `// ${m.name}\nconst mod_${i} = (() => {${[...top, linked(i, later), ...again].filter(Boolean).join(" ")}\n${shorten(m.name, m.body)}\nreturn ${gives(i)};\n})();\n`;
      for (const [k, n] of later.entries()) wait(n, again[k]);
    }
    for (const link of waiting.get(i) ?? []) js += `${link}\n`;
  }
  return js;
}
