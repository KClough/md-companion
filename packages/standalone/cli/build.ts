// Builds the player with no server: a folder of plain files that any web view can show, with no
// Node on the device. Node only; uses nothing but Node itself.
//
//   node packages/standalone/cli/build.ts [--out dist/standalone] [--handheld]
//
// It starts from packages/standalone/boot.ts and follows every relative import, as the server
// does when it hands out the page's scripts (packages/player/routes.ts), with the types removed by
// Node. Unlike the server it joins them into one script, plus one for each game that is loaded when that game is
// chosen (join.ts): a page that asked for a thousand files at once ran out of address space in a 32-bit Android web
// view, and a single script with every game slowed each start. The script is named .js, as a
// web view says what a file is by its name, and a ".ts" file is not taken as a script.
//
// --handheld  the page starts with a handheld's settings where the player has chosen none
//             (packages/standalone/library.ts, HANDHELD_DEFAULTS). Without it the player's own
//             defaults apply, as on the PC.
//
// No ROM, save or other game data is ever put in the folder: only the page and its scripts.

import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, resolve, sep } from "node:path";
import { PARTS, join } from "./join.ts";

const ROOT = resolve(import.meta.dirname, "../../..");
const ENTRY = "packages/standalone/boot.ts";

/** The script the page loads (join.ts). The games' own scripts are in a folder beside it. */
const SCRIPT = "packages/standalone/boot.js";

export interface BuildResult {
  /** The files written, relative to the output folder, with forward slashes. */
  files: string[];
  /** The source files in the page's first script, in the order they run. */
  modules: string[];
  /** Each game's own script: the game's file, the script's, and the source files in it. */
  parts: { path: string; file: string; modules: string[] }[];
}

/** The page's scripts as plain JavaScript and the page itself, into `out` (emptied first). */
export function build(out: string, options: { handheld?: boolean } = {}): BuildResult {
  const target = resolve(out);
  if (target === ROOT || ROOT.startsWith(target + sep)) throw new Error("refusing to build over the repository");
  rmSync(target, { recursive: true, force: true });
  mkdirSync(target, { recursive: true });
  const files: string[] = [SCRIPT];
  mkdirSync(dirname(resolve(target, SCRIPT)), { recursive: true });
  const { js, modules, parts } = join(ROOT, ENTRY);
  writeFileSync(resolve(target, SCRIPT), js);
  const folder = `${dirname(SCRIPT)}/${PARTS}`;
  mkdirSync(resolve(target, folder), { recursive: true });
  for (const part of parts) writeFileSync(resolve(target, folder, part.file), part.js);
  files.push(...parts.map((part) => `${folder}/${part.file}`));
  let page = readFileSync(resolve(ROOT, "packages/standalone/index.html"), "utf8").replace(`src="/${ENTRY}"`, `src="/${SCRIPT}"`);
  if (options.handheld) page = page.replace('<html lang="en">', '<html lang="en" data-defaults="handheld">');
  writeFileSync(resolve(target, "index.html"), page);
  files.push("index.html");
  // The licence and the third-party notices go with every build, so the PC and Android apps carry them.
  // The licence is at the top of the source or, failing that, with the release tools.
  const licence = ["LICENSE", "tools/release/LICENSE.gpl-3.0.txt"].map((p) => resolve(ROOT, p)).find((p) => existsSync(p));
  if (!licence) throw new Error("no licence text to put beside the page");
  copyFileSync(licence, resolve(target, "LICENSE.txt"));
  copyFileSync(resolve(ROOT, "docs/THIRD_PARTY.md"), resolve(target, "THIRD_PARTY.md"));
  files.push("LICENSE.txt", "THIRD_PARTY.md");
  return { files: files.sort(), modules, parts: parts.map(({ path, file, modules }) => ({ path, file: `${folder}/${file}`, modules })) };
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const at = args.indexOf("--out");
  const out = resolve(process.cwd(), at >= 0 ? args[at + 1] : resolve(ROOT, "dist/standalone"));
  const result = build(out, { handheld: args.includes("--handheld") });
  console.log(
    `${result.files.length} files (${result.modules.length} source files in the first script, ${result.parts.length} games with one of their own) in ${out}${args.includes("--handheld") ? " (handheld settings)" : ""}`,
  );
}
