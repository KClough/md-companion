// The built page: one script, plus one for the game that is chosen, that run as their source does.
// A page that asked for a thousand scripts at once ran out of address space in a 32-bit Android web
// view, and the app showed a black screen. Real ROMs come from the player's folders (local/config.json)
// and are only read; the test that needs one is skipped without it.

import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type * as Copies from "../../games/copies.ts";
import type * as GameList from "../../games/index.ts";
import { findGames } from "../../games/library.ts";
import type * as Machine from "../../machine/src/genesis.ts";
import type * as Render from "../../wideview/render.ts";
import type * as Whole from "../wholegame.ts";
import { fakeRom } from "../../archive/test/fakeroms.ts";
import { build } from "../cli/build.ts";
import type { BuildResult } from "../cli/build.ts";
import { folderRoms } from "../desktop.ts";
import { readModule, oneByte } from "../cli/join.ts";
import { keepPicked } from "../library.ts";
import { MemoryStore } from "../routes.ts";
import { openPage, page, settled } from "./fakepage.ts";
import type { FakeElement } from "./fakepage.ts";

const ROOT = resolve(import.meta.dirname, "../../..");
/** The most scripts a start may ask for. It is one today, two with a game, however many games there are. */
const MOST_SCRIPTS = 5;

let out = "";
let modules: string[] = [];
let files: string[] = [];
let parts: BuildResult["parts"] = [];
let js = "";
before(() => {
  out = mkdtempSync(join(tmpdir(), "psc-joined-"));
  ({ files, modules, parts } = build(out));
  js = readFileSync(join(out, "packages/standalone/boot.js"), "utf8");
});
after(() => rmSync(out, { recursive: true, force: true }));

test("a start asks for a handful of scripts, not for one from every module", (t) => {
  const html = readFileSync(join(out, "index.html"), "utf8");
  const asked = [...html.matchAll(/<script[^>]*\ssrc="\/([^"]+)"/g)].map((m) => m[1]);
  // What those scripts ask for in turn, and so on: every form a script can ask for another in.
  for (const name of asked) {
    const text = readFileSync(join(out, name), "utf8");
    for (const [, spec] of text.matchAll(/^(?:import|export)\b[^;]*?"([^"\n]+)";/gm)) {
      const next = join(name, "..", spec).replaceAll("\\", "/");
      if (!asked.includes(next)) asked.push(next);
    }
    assert.doesNotMatch(text, /\bimportScripts\(|\bnew (Shared)?Worker\(/, name);
    // The only dynamic import loads a chosen game's own script.
    assert.deepEqual(
      [...text.matchAll(/\bimport\s*\([^)]*\)/g)].map((m) => m[0]),
      ['import("./games/"+file)'],
      name,
    );
  }
  assert.ok(asked.length >= 1 && asked.length <= MOST_SCRIPTS, `${asked.length} scripts at a start; the most is ${MOST_SCRIPTS}`);
  assert.deepEqual(
    files.filter((f) => f.endsWith(".js") && !asked.includes(f)),
    parts.map((p) => p.file).sort(),
    "the rest of the folder is one script a game",
  );
  for (const { file } of parts)
    assert.doesNotMatch(readFileSync(join(out, file), "utf8"), /\bimport\b\s*[("{*]|\bimportScripts\(|\bnew (Shared)?Worker\(/, file);
  const all = new Set([...modules, ...parts.flatMap((p) => p.modules)]);
  assert.ok(all.size > 1000, "with every module in one of them");
  const first = js.length;
  const largest = Math.max(...parts.map((p) => readFileSync(join(out, p.file)).length));
  t.diagnostic(`${first} bytes at a start, ${modules.length} modules; ${parts.length} games with one more, ${largest} at most`);
});

/** The built script without its last module, the page itself, giving out every other module's exports. */
async function builtModules(): Promise<Record<string, Record<string, unknown>>> {
  const last = js.lastIndexOf("\n// packages/standalone/boot.ts\n");
  assert.ok(last > 0 && modules.at(-1) === "packages/standalone/boot.ts");
  // Beside the built script, where the games' own scripts are found.
  const file = join(out, "packages/standalone/modules.mjs");
  const all = modules.slice(0, -1).map((name, i) => `${JSON.stringify(name)}: mod_${i}`);
  writeFileSync(file, `${js.slice(0, last)}\nexport default { ${all.join(", ")} };\n`);
  return (await import(pathToFileURL(file).href)).default;
}

type Exports = Record<string, unknown>;
const kinds = (of: Exports) =>
  Object.keys(of)
    .sort()
    .map((key) => `${key} ${typeof of[key]} ${typeof of[key] === "function" ? String((of[key] as () => void).name) : ""}`);

test("every module of every game is there and gives what its source gives", async () => {
  openPage({});
  const built = await builtModules();
  const same = async (name: string, exports: Exports) =>
    assert.deepEqual(kinds(exports), kinds((await import(pathToFileURL(resolve(ROOT, name)).href)) as Exports), name);
  for (const name of modules.slice(0, -1)) await same(name, built[name]);
  // Each game's own script, changed to give out every module in it.
  for (const part of parts) {
    const text = readFileSync(join(out, part.file), "utf8");
    const at = text.lastIndexOf("\nreturn { ") + "\nreturn { ".length;
    const all = part.modules.map((name, i) => `${JSON.stringify(name)}: mod_${modules.length + i}`);
    const file = join(out, `${part.file.slice(0, -3)}.all.mjs`);
    writeFileSync(file, `${text.slice(0, at)}all: { ${all.join(", ")} }, ${text.slice(at)}`);
    const own = (await import(pathToFileURL(file).href)).default((n: number) => built[modules[n]]).all as Record<string, Exports>;
    for (const name of part.modules) await same(name, own[name]);
  }
});

test("the list knows every game before its own script is read, and a chosen game is whole after", async () => {
  openPage({});
  const built = await builtModules();
  const list = built["packages/games/index.ts"] as unknown as typeof GameList;
  const { wholeGame } = built["packages/standalone/wholegame.ts"] as unknown as typeof Whole;
  const { featureTag } = built["packages/games/copies.ts"] as unknown as typeof Copies;
  const source = await import("../../games/index.ts");
  const copies = await import("../../games/copies.ts");
  const looks = (g: GameList.KnownGame) => [
    g.game.id,
    g.path,
    Object.keys(g),
    kinds(g.game as unknown as Exports).map((k) => k.split(" ").slice(0, 2)),
  ];
  assert.deepEqual(list.ALL_GAMES.map(looks), source.ALL_GAMES.map(looks));
  for (const [i, known] of list.ALL_GAMES.entries()) {
    const own = source.ALL_GAMES[i];
    for (const extras of [true, false]) assert.equal(featureTag(known, extras, false), copies.featureTag(own, extras, false), own.game.id);
    await wholeGame(known);
    await wholeGame(known);
    assert.deepEqual(kinds(known.game as unknown as Exports), kinds(own.game as unknown as Exports), own.game.id);
    assert.deepEqual(kinds({ ...known.pagePanels }), kinds({ ...own.pagePanels }), own.game.id);
    assert.deepEqual(
      known.pagePanels?.panels.map((p) => p.id),
      own.pagePanels?.panels.map((p) => p.id),
      own.game.id,
    );
  }
});

test("a game whose own script cannot be read says so, and is read when it is asked for again", async () => {
  openPage({});
  const file = join(out, parts[0].file);
  const kept = readFileSync(file);
  const name = join(out, "packages/standalone/again.mjs");
  writeFileSync(
    name,
    readFileSync(join(out, "packages/standalone/modules.mjs"), "utf8").replace('import("./games/"+file)', "globalThis.readGame(file)"),
  );
  const built = (await import(pathToFileURL(name).href)).default;
  const { wholeGame } = built["packages/standalone/wholegame.ts"] as typeof Whole;
  const known = (built["packages/games/index.ts"] as typeof GameList).GAMES.find((g) => g.path === parts[0].path)!;
  const page = globalThis as unknown as { readGame: () => Promise<unknown> };
  page.readGame = () => Promise.reject(new Error("no file"));
  await assert.rejects(wholeGame(known), /no file/);
  const whole = join(out, "packages/standalone/one.mjs");
  writeFileSync(whole, kept);
  page.readGame = () => import(pathToFileURL(whole).href);
  await wholeGame(known);
  assert.notEqual(known.pagePanels?.panels, undefined);
});

const found = (id: string) => findGames().find((g) => g.known.game.id === id && g.identity.support === "supported");
const sonic = found("sonic-1");
const castle = found("castle-of-illusion");
test("games run from the built script exactly as from their source, one after another", { skip: !sonic }, async (t) => {
  openPage({});
  // A ROM that is no known game, which waits in a loop at its start.
  const unknown = fakeRom("INVENTED C", 3, 0x20000);
  unknown.set([0, 0xff, 0xfe, 0, 0, 0, 2, 0], 0);
  unknown.set([0x60, 0xfe], 0x200);
  const runs: { id: string; rom: Uint8Array; frames: number }[] = [
    { id: "sonic-1", rom: new Uint8Array(readFileSync(sonic!.path)), frames: 1500 },
    ...(castle ? [{ id: "castle-of-illusion", rom: new Uint8Array(readFileSync(castle.path)), frames: 600 }] : []),
    { id: "", rom: unknown, frames: 60 },
  ];
  const play = async (
    { id, rom, frames }: (typeof runs)[number],
    list: typeof GameList,
    machine: typeof Machine,
    render: typeof Render,
    whole: typeof Whole,
  ) => {
    const { known, identity } = list.gameFor(rom);
    if (id) assert.deepEqual([known.game.id, identity.support], [id, "supported"]);
    else assert.equal(known, list.PLAIN);
    await whole.wholeGame(known);
    const m = new machine.Genesis(rom, { sound: true, render: render.drawWide });
    const view = known.game.wideView?.(m);
    if (view) {
      view.viewWidth = 480;
      view.viewHeight = 270;
    }
    let told = 0;
    const watch = known.game.watch?.(m, { push: () => told++ });
    assert.deepEqual([!!view, !!watch], [!!id, !!id], "a known game brings its widescreen and its watcher");
    // Start is pressed at the title: into the first act.
    for (let f = 0; f < frames; f++) {
      m.setButtons(0, f % 200 > 190 ? 0x80 : 0);
      view?.beforeFrame();
      m.runFrame();
      watch?.afterFrame();
    }
    return { ram: m.ram, state: m.snapshot(), told, wide: render.wideRenderer(m)?.outWidth };
  };
  const built = await builtModules();
  for (const run of runs) {
    const a = await play(
      run,
      await import("../../games/index.ts"),
      await import("../../machine/src/genesis.ts"),
      await import("../../wideview/render.ts"),
      await import("../wholegame.ts"),
    );
    const b = await play(
      run,
      built["packages/games/index.ts"] as unknown as typeof GameList,
      built["packages/machine/src/genesis.ts"] as unknown as typeof Machine,
      built["packages/wideview/render.ts"] as unknown as typeof Render,
      built["packages/standalone/wholegame.ts"] as unknown as typeof Whole,
    );
    const name = run.id || "a ROM nobody knows";
    assert.deepEqual(b.ram, a.ram, name);
    assert.deepEqual(b.state, a.state, name);
    assert.deepEqual([b.told, b.wide], [a.told, a.wide], name);
    t.diagnostic(`${name}: ${run.frames} frames, memory and state the same, told ${a.told}, ${a.wide} wide`);
  }
});

test("the built page starts: the list opens with the games kept", async () => {
  openPage({ desktop: true });
  const make = page.root.constructor as typeof FakeElement;
  const host = new make("div");
  const games: Record<string, Uint8Array> = {
    "a.gen": fakeRom("INVENTED A", 1, 0x20000),
    "b.gen": fakeRom("INVENTED B", 2, 0x20000),
  };
  const api = {
    store: new MemoryStore(),
    listRoms: async () => Object.entries(games).map(([name, bytes]) => ({ name, size: bytes.length })),
    readRom: async (name: string) => games[name] ?? null,
    chooseRomFolder: async () => null,
  };
  await api.store.set("meta/desktop-copied", new Uint8Array([1]));
  const folder = folderRoms(api.store, api);
  for (const [name, bytes] of Object.entries(games)) {
    await folder.adding({ name, size: bytes.length }, bytes);
    await keepPicked(folder, [{ name, bytes }]);
  }
  Object.assign(document, { getElementById: () => host, head: new make("head"), addEventListener() {} });
  Object.assign(location, { search: "", pathname: "/" });
  Object.assign((globalThis as unknown as { desktop: object }).desktop, api);
  (globalThis as unknown as { window: unknown }).window = globalThis;
  await import(pathToFileURL(join(out, "packages/standalone/boot.js")).href);
  const find = () => host.querySelectorAll(".gl-row").filter((row) => !row.hidden);
  for (let i = 0; i < 40 && !find().length; i++) await settled();
  assert.deepEqual(
    find().map((row) => /Invented \w/.exec(row.innerHTML)?.[0]),
    ["Invented A", "Invented B"],
    host.innerHTML.slice(0, 300),
  );
});

test("what the joiner cannot read stops the build", () => {
  const at = (spec: string) => spec;
  assert.deepEqual(
    [
      ...readModule(
        "a",
        "export const a = f(1, 'x,b = 2'), b = `$" + "{[1, ',']},c = 3`;\nexport const [c, d] = [1, 2];\n",
        at,
      ).exports.keys(),
    ],
    ["a", "b", "c", "d"],
  );
  for (const bad of ["export let a = 1;", "export default 1;", 'const a = await import("./b.ts");', 'import a from "./b.ts";'])
    assert.throws(() => readModule("a", bad, at), /^Error: a: /, bad);
});

test("the built script has no letter beyond the first 256, and means the same", () => {
  assert.equal(new Function(`return ${oneByte('"a’b…" + `→–é` + String(/^[‘’]$/u.test("’")) + "😀"')}`)(), "a’b…→–étrue😀");
  assert.throws(() => oneByte('"\\’"'), /backslash/);
});
