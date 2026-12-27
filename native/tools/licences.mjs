// SPDX-License-Identifier: GPL-3.0-only
// Writes licences/others.txt: every crate linked into the app, the Rust standard library and the start files that the
// linkers for Android and Linux add, each with its licence texts, for the page Advanced > About > Licences. Run it again when Cargo.lock, the
// Rust release or the NDK changes; a test of the menus fails while a crate is missing.
//
//   node tools/licences.mjs

import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const native = dirname(dirname(fileURLToPath(import.meta.url)));
const run = (program, ...words) => execFileSync(program, words, { cwd: native, encoding: "utf8", maxBuffer: 1 << 28 });

/** The programs and the targets they are built for. */
const TARGETS = [
  ["mdcompanion", "aarch64-linux-android"],
  ["mdcompanion", "x86_64-pc-windows-msvc"],
  ["mdcompanion", "x86_64-unknown-linux-gnu"],
  ["mdlinux", "aarch64-unknown-linux-gnu"],
];
/** The third-party crates in the standard library for these targets. */
const IN_THE_LIBRARY = ["cfg-if", "gimli", "hashbrown", "libc", "rustc-demangle"];
/** Those that the standard library's own notices leave out: compiler_builtins, and the crates for backtraces. The
 *  versions are those of library/Cargo.lock in the source of this release. */
const LEFT_OUT_OF = "1.96.1";
const LEFT_OUT = [
  ["addr2line", "0.25.1", "Apache-2.0 OR MIT", "https://github.com/gimli-rs/addr2line"],
  ["adler2", "2.0.1", "0BSD OR MIT OR Apache-2.0", "https://github.com/oyvindln/adler2"],
  ["compiler_builtins", "0.1.160", "MIT AND Apache-2.0 WITH LLVM-exception AND (MIT OR Apache-2.0)", "https://github.com/rust-lang/compiler-builtins"],
  ["memchr", "2.7.6", "Unlicense OR MIT", "https://github.com/BurntSushi/memchr"],
  ["miniz_oxide", "0.8.9", "MIT OR Zlib OR Apache-2.0", "https://github.com/Frommi/miniz_oxide/tree/master/miniz_oxide"],
  ["object", "0.37.3", "Apache-2.0 OR MIT", "https://github.com/gimli-rs/object"],
];

/** Works that come without a licence text: licences/kept has a copy of each, from this address. */
const RAW = "https://raw.githubusercontent.com";
const KEPT = {
  // The commit the crate was made from, as its .cargo_vcs_info.json says.
  "taffy 0.17.0": `${RAW}/DioxusLabs/taffy/c74da34971bf2dceb597dedb937e7dbbf83a96dc/LICENSE`,
  "addr2line 0.25.1": `${RAW}/gimli-rs/addr2line/0.25.1/LICENSE-*`,
  "object 0.37.3": `${RAW}/gimli-rs/object/0.37.3/LICENSE-*`,
  "memchr 2.7.6": `${RAW}/BurntSushi/memchr/2.7.6/{COPYING,LICENSE-MIT,UNLICENSE}`,
  "compiler_builtins 0.1.160": `${RAW}/rust-lang/rust/1.96.1/library/compiler-builtins/{,libm/}LICENSE.txt`,
  "android-start-files r30": "NOTICE in the sysroot of the kit 30.0.16248370, the two parts for libc/arch-common/bionic/crtbegin_so.c and crtbrand.S",
  // Both from Ubuntu 24.04's cross compiler for 64-bit ARM.
  "glibc-start-files 2.39": "/usr/share/doc/libc6-dev-arm64-cross/copyright, its first part, and /usr/share/common-licenses/LGPL-2.1",
  "gcc-start-files 13.3.0": "/usr/share/doc/libgcc-13-dev-arm64-cross/copyright, the parts on GCC, on libgcc and the exception",
};

const texts = [];
/** The number of a text. Texts that differ only in white space are one. */
function number(text) {
  const plain = text.replace(/\s+/g, " ").trim();
  let at = texts.findIndex((t) => t.plain === plain);
  if (at < 0) at = texts.push({ plain, text: text.replace(/\r\n?/g, "\n").replace(/\f/g, "").trim() }) - 1;
  return at + 1;
}

const works = [];
const work = (name, about, own) => works.push({ name, about, texts: [...new Set(own.map(number))] });

/** The licence files in a crate, also those in subfolders, such as a typeface's. */
function licences(folder) {
  const out = [];
  for (const entry of readdirSync(folder, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    if (entry.isDirectory()) {
      if (!/^(\.|tests?$|examples$|benches$|target$)/.test(entry.name)) out.push(...licences(join(folder, entry.name)));
    } else if (/^(licen[sc]e|unlicense|copying|copyright|notice)/i.test(entry.name) && !/\.(rs|html)$/.test(entry.name)) {
      out.push(readFileSync(join(folder, entry.name), "utf8"));
    }
  }
  return out;
}

/** The licences of a work, from its own folder if it has any, else from licences/kept. Fails if there is none, or only a
 *  template that nobody filled in. */
function own(name, folder) {
  let found = folder ? licences(folder) : [];
  if (!found.length && KEPT[name]) found = licences(join(native, "licences/kept", name.replace(" ", "-")));
  if (!found.length) throw new Error(`${name} has no licence text: find it in its source and add it to KEPT and licences/kept.`);
  // The LGPL ends with a template for the works of others.
  if (found.some((text) => !/^\s*GNU LESSER GENERAL PUBLIC LICENSE/.test(text) && /<(year|owner|copyright holders?)>/i.test(text))) throw new Error(`${name} has a licence without a name in it.`);
  return found;
}

const used = new Set();
for (const [program, target] of TARGETS) {
  const tree = run("cargo", "tree", "--offline", "--locked", "-p", program, "--target", target, "-e", "normal,no-proc-macro", "--prefix", "none", "--format", "{p}");
  for (const line of tree.split("\n")) {
    const [, name, version, ours] = /^(\S+) v(\S+)( \(.*[\\/].*\))?/.exec(line) ?? [];
    if (name && !ours) used.add(`${name} ${version}`);
  }
}
const all = JSON.parse(run("cargo", "metadata", "--offline", "--locked", "--format-version", "1")).packages;
/** Names without e-mail addresses, in letters that the app's typeface has. */
const people = (authors) => authors.map((a) => a.replace(/\s*<.*>|\s\S+@\S+/, "").replace(/^[^(]*[\u0590-\uffff][^(]*\((.*)\)$/, "$1")).join(", ");
const sysroot = run("rustc", "--print", "sysroot").trim();
const standard = (name) => readFileSync(join(sysroot, "share/doc/rust/licenses", `${name}.txt`), "utf8");
const crates = all.filter((p) => used.has(`${p.name} ${p.version}`)).sort((a, b) => (a.name + a.version < b.name + b.version ? -1 : 1));
for (const p of crates) {
  const about = [`Licence: ${p.license}`];
  if (p.authors.length) about.push(`By: ${people(p.authors)}`);
  if (p.repository) about.push(`From: ${p.repository}`);
  work(`${p.name} ${p.version}`, about, own(`${p.name} ${p.version}`, dirname(p.manifest_path)));
}

const words = (html) => html.replace(/<[^>]+>/g, "").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(n)).replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
const book = join(sysroot, "share/doc/rust/COPYRIGHT-library.html");
if (!existsSync(book)) throw new Error(`${book} is not there: it comes with the documentation of the Rust release.`);
const [library, crated] = readFileSync(book, "utf8").split('<h2 id="out-of-tree-dependencies">');
const release = /^rustc (\S+)/.exec(run("rustc", "--version"))[1];
const inTree = words(library.slice(library.indexOf("<body>"))).split("\n").map((l) => l.trim());
const from = inTree.indexOf("In-tree files", inTree.indexOf("Longer version", 8));
work(
  `The Rust library ${release}`,
  ["Licence: MIT OR Apache-2.0, with parts under others", "From: https://github.com/rust-lang/rust"],
  [inTree.slice(from + 1).join("\n").replace(/\n{2,}/g, "\n\n"), ...["MIT", "Apache-2.0", "Unicode-3.0", "BSD-2-Clause", "NCSA", "LLVM-exception"].map(standard)],
);
for (const part of crated.split("<h3>").slice(1)) {
  const title = words(part.slice(0, part.indexOf("</h3>"))).replace(/^\W+/, "");
  const [, name, version] = /^(.*?)-(\d.*)$/.exec(title);
  if (!IN_THE_LIBRARY.includes(name)) continue;
  const licence = words(/<b>License:<\/b>(.*?)<\/p>/s.exec(part)[1]).trim();
  const theirs = [...part.matchAll(/<pre>(.*?)<\/pre>/gs)].map((m) => words(m[1]));
  work(`${name} ${version}, in the Rust library`, [`Licence: ${licence}`, `From: https://crates.io/crates/${name}`], theirs);
}
if (release !== LEFT_OUT_OF) throw new Error(`LEFT_OUT is that of Rust ${LEFT_OUT_OF}, not ${release}: look at library/Cargo.lock of this release.`);
for (const [name, version, licence, from] of LEFT_OUT) {
  const here = all.find((p) => p.name === name && p.version === version);
  work(`${name} ${version}, in the Rust library`, [`Licence: ${licence}`, `From: ${from}`], own(`${name} ${version}`, here && dirname(here.manifest_path)));
}

// The linker's map shows one file of the NDK in the app's library: crtbegin_so.o. The unwinder and the C library are the
// device's own, and the compiler's helper functions are those of the Rust standard library.
work(
  "Android's start files",
  ["Licence: BSD-2-Clause", "By: The Android Open Source Project", "From: https://android.googlesource.com/platform/bionic", "The file crtbegin_so.o of Android's kit for C, r30, which stands at the start of the app's library on Android."],
  own("android-start-files r30", null),
);

// The crate notosans has the later Open Font License beside these files. They name another one themselves.
work(
  "Noto Sans Regular and Bold 1.04",
  ["Licence: Apache-2.0", "Copyright 2012 Google Inc. All Rights Reserved.", "By: Monotype Imaging Inc.", "From: https://github.com/notofonts/noto-fonts", "The letters of the menus and pages."],
  [standard("Apache-2.0")],
);

// A program for Linux begins and ends with files of the C library and the compiler. The libraries themselves are the
// device's own.
work(
  "The GNU C library's start files 2.39",
  ["Licence: LGPL-2.1-or-later", "By: The Free Software Foundation", "From: https://sourceware.org/git/glibc.git", "The files Scrt1.o, crti.o and crtn.o, with which the program for Linux handhelds starts."],
  own("glibc-start-files 2.39", null),
);
work(
  "GCC's start files 13.3.0",
  ["Licence: GPL-3.0-or-later WITH GCC-exception-3.1", "By: The Free Software Foundation", "From: https://gcc.gnu.org/git/gcc.git", "The files crtbeginS.o and crtendS.o in the program for Linux handhelds. The GPL is the licence of this app too: its text has a page of its own."],
  own("gcc-start-files 13.3.0", null),
);

const out = ["Made by tools/licences.mjs out of the works themselves. Not to be changed by hand.", ""];
for (const w of works) out.push(`#work ${w.name}`, ...w.about, `#texts ${w.texts.join(" ")}`, "");
texts.forEach((t, n) => out.push(`#text ${n + 1}`, t.text, ""));
writeFileSync(join(native, "licences/others.txt"), out.join("\n"));
console.log(`${works.length} works, ${texts.length} texts`);
