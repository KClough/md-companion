// Builds the page and strips the main process so Electron can run it.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "../../packages/standalone/cli/build.ts";

const here = dirname(fileURLToPath(import.meta.url));

export function checkElectronVersion(installed: string): void {
  const pinned = JSON.parse(readFileSync(resolve(here, "../../package.json"), "utf8")).devDependencies.electron;
  if (installed !== pinned)
    throw new Error("Installed Electron differs from the project pin. Refresh the locked dependencies with npm ci.");
}

export const electronFuses = {
  runAsNode: false,
  enableNodeOptionsEnvironmentVariable: false,
  enableNodeCliInspectArguments: false,
};

export const buildDir = resolve(here, "build");

const SPECIFIER = /(\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(["'])([^"'\n]+)\2/g;

function strip(name: string): void {
  const js = stripTypeScriptTypes(readFileSync(resolve(here, name), "utf8")).replace(
    SPECIFIER,
    (all, lead: string, quote: string, spec: string) => {
      if (!spec.startsWith(".")) return all;
      if (!spec.endsWith(".ts")) return all;
      return `${lead}${quote}${spec.slice(0, -3)}.js${quote}`;
    },
  );
  writeFileSync(resolve(buildDir, name.replace(/\.ts$/, ".js")), js);
}

/** The program's release number, from package.json: "0.70.0" is "0.70". */
export function appVersion(pkg = readFileSync(resolve(here, "../../package.json"), "utf8")): string {
  const v: unknown = JSON.parse(pkg).version;
  if (typeof v !== "string" || !v) throw new Error("no version in package.json");
  return v.replace(/^(\d+\.\d+)\.0$/, "$1");
}

/** The name given with `--dev`, such as 0.71-dev1; empty without the switch. */
export function devName(argv: readonly string[]): string {
  const at = argv.indexOf("--dev");
  if (at < 0) return "";
  const name = argv[at + 1] ?? "";
  if (!/^\d+\.\d+-dev\d+$/.test(name)) throw new Error("--dev wants a name such as 0.71-dev1");
  return name;
}

/** The three numbers the packer wants: "0.70" is "0.70.0", "0.71-dev1" is "0.71.0-dev1". */
export function packVersion(release: string): string {
  const [numbers, dev] = release.split("-");
  const three = numbers.split(".").concat("0", "0").slice(0, 3).join(".");
  return dev ? `${three}-${dev}` : three;
}

/** The program's own files, beside the page and package.json: all the packer may take from the build folder. */
export const programFiles = ["guard", "files", "cfg", "portable", "older", "olderpage", "launch", "main", "preload"].map(
  (name) => `${name}.js`,
);

export function prepare(): string {
  mkdirSync(buildDir, { recursive: true });
  for (const file of programFiles) strip(file.replace(/\.js$/, ".ts"));
  const pkg = {
    name: "md-companion",
    productName: "MD Companion",
    // The packer writes this as the program file's company; without it the file names Electron's maker.
    author: "MD Companion",
    version: appVersion(),
    private: true,
    main: "main.js",
    type: "module",
  };
  writeFileSync(resolve(buildDir, "package.json"), `${JSON.stringify(pkg, null, 2)}\n`);
  build(resolve(buildDir, "www"));
  return buildDir;
}
