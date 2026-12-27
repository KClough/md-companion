import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { becomeKnown } from "../../../packages/standalone/library.ts";
import type { KeyStore } from "../../../packages/standalone/routes.ts";
import { CFG_NAME } from "../cfg.ts";
import { FileStore } from "../files.ts";
import { copyOlder, declineOlder, finishBringing, isWaiting, NotBrought, olderToOffer, STAGED } from "../older.ts";
import { askView, doneView, failedView } from "../olderpage.ts";
import { openPortable, PageStore, writeCfgLine } from "../portable.ts";

const SAVED = 1766000000000;
const text = (t: string) => new TextEncoder().encode(t);
function scratch(): string {
  const root = mkdtempSync(join(tmpdir(), "megadrive-older-test-"));
  writeFileSync(join(root, "other.txt"), ""); // not a wrapping folder: its own neighbours are not looked at
  return root;
}

/** A folder the older program has been used in, written by its own code. */
function older(dir: string, saved = SAVED): string {
  const p = openPortable(dir);
  const store = new FileStore(p.dirs.saves);
  store.set("save/sonic-2/battery.bin", text("battery"), saved);
  store.set("save/sonic-2/state1.bin", text("state"), saved);
  const page = new PageStore(p);
  page.set("sfp.volume", "1");
  page.set("psc.timePlayed", '{"sonic-2":3600}');
  page.flush();
  mkdirSync(join(dir, "Settings", "Chromium"), { recursive: true });
  writeFileSync(join(dir, "Settings", "Chromium", "Cookies"), "x");
  mkdirSync(join(dir, "ROMs", "RPG"), { recursive: true });
  writeFileSync(join(dir, "ROMs", "RPG", "made up.md"), "rom");
  writeFileSync(join(dir, "ROMs", "notes.txt"), "not a game");
  return dir;
}
/** Every file of a folder with its bytes and time, to see that nothing in it changed. */
function picture(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => join(e.parentPath, e.name))
    .map((f) => `${f} ${statSync(f).mtimeMs} ${readFileSync(f, "hex")}`)
    .sort();
}
function start(dir: string) {
  const first = !existsSync(join(dir, CFG_NAME));
  const p = openPortable(dir);
  return { p, offer: olderToOffer(p, first) };
}

test("a new folder beside an older one: saves with their times, play time, settings and games come over, and the older one is only read", async () => {
  const root = scratch();
  const from = older(join(root, "MD Companion 0.70"));
  const before = picture(from);
  const base = join(root, "MD Companion 0.71");
  const { p, offer } = start(base);
  assert.equal(offer?.dir, from);
  assert.ok(askView(offer).lines.includes(`> ${from}`));
  const brought = await copyOlder(p, offer);
  assert.deepEqual(readdirSync(p.dirs.saves), [], "nothing in place before the copy is whole");
  finishBringing(base);
  const now = start(base);
  assert.equal(now.offer, null, "not asked again");
  assert.deepEqual(new FileStore(now.p.dirs.saves).get("save/sonic-2/battery.bin"), { bytes: text("battery"), savedAt: SAVED });
  assert.deepEqual(new PageStore(now.p).all(), { "sfp.volume": "1", "psc.timePlayed": '{"sonic-2":3600}' });
  assert.equal(readFileSync(join(base, "ROMs", "RPG", "made up.md"), "utf8"), "rom");
  assert.equal(existsSync(join(base, "Settings", "Chromium")), false);
  assert.equal(existsSync(join(base, STAGED)), false);
  assert.deepEqual(brought, { games: 1, gamesStay: null, within: false });
  assert.deepEqual(doneView(offer, brought).lines.slice(1), [
    "1 game file was copied too.",
    "Look at your games first. After that, MD Companion no longer needs the older folder.",
  ]);
  assert.deepEqual(picture(from), before);
});

test("both unpacked into wrapping folders: found one level inside; the Deck test window's folder and folders further in are not", () => {
  const root = scratch();
  const from = older(join(root, "MDCompanion-0.70-linux-x64", "MD Companion"));
  older(join(root, "Plain"), SAVED - 1e9);
  older(join(root, "Plain", "Deck test"), Date.now() + 60_000);
  older(join(root, "Backup", "2026", "MD Companion"), Date.now() + 60_000);
  // `from` was written last of the two that count: its settings are the newer ones.
  new PageStore(openPortable(from)).flush();
  assert.equal(start(join(root, "MDCompanion-0.71-linux-x64", "MD Companion")).offer?.dir, from);
});

test("unpacked inside the older folder, with or without a wrapping folder: found, and that folder is never called needless", async () => {
  for (const inner of [["MD Companion"], ["MDCompanion-0.71", "MD Companion"]]) {
    const from = older(join(scratch(), "MD Companion"));
    const before = picture(join(from, "Saves"));
    const base = join(from, ...inner);
    const { p, offer } = start(base);
    assert.equal(offer?.dir, from);
    const brought = await copyOlder(p, offer);
    finishBringing(base);
    assert.equal(new FileStore(start(base).p.dirs.saves).get("save/sonic-2/battery.bin")?.savedAt, SAVED);
    assert.deepEqual(picture(join(from, "Saves")), before);
    assert.equal(doneView(offer, brought).lines.at(-1), "This version lies inside the older folder, so keep that folder.");
  }
});

test("unpacked loose around the older folder, with or without a wrapping folder: found, and the older one stays whole", async () => {
  for (const inner of [["MDCompanion-0.70"], ["MDCompanion-0.70", "MD Companion"]]) {
    const base = join(scratch(), "Downloads");
    const from = older(join(base, ...inner));
    const before = picture(from);
    const { p, offer } = start(base);
    assert.equal(offer?.dir, from);
    await copyOlder(p, offer);
    finishBringing(base);
    const now = start(base);
    assert.equal(now.offer, null);
    assert.equal(new FileStore(now.p.dirs.saves).get("save/sonic-2/battery.bin")?.savedAt, SAVED);
    assert.deepEqual(picture(from), before);
  }
});

test("of several, one with saves goes first, then the one used last; none at all asks nothing", () => {
  const root = scratch();
  assert.equal(start(join(root, "New")).offer, null);
  older(join(root, "A"));
  older(join(root, "B"), Date.now() + 60_000);
  const empty = openPortable(join(root, "C"));
  writeFileSync(join(empty.dirs.settings, "settings.json"), '{"sfp.volume":"1"}');
  // Opened once before, with no older folder there then: still asked, as nothing is in it.
  assert.equal(start(join(root, "New")).offer?.dir, join(root, "B"));
});

test("a folder with a save or an added game of its own is not asked about, nor one that names its own Saves folder", () => {
  const root = scratch();
  older(join(root, "Old"));
  const used = openPortable(join(root, "Used"));
  new FileStore(used.dirs.saves).set("save/x/state1.bin", text("mine"));
  assert.equal(start(join(root, "Used")).offer, null);
  const games = openPortable(join(root, "Games"));
  writeFileSync(join(games.dirs.roms, "made up.md"), "rom");
  assert.equal(start(join(root, "Games")).offer, null);
  writeCfgLine(openPortable(join(root, "Own")), "folders", "saves", join(root, "My saves"));
  assert.equal(start(join(root, "Own")).offer, null);
  // ROMs put in by hand before the very first start do not hide the saves, and a start cut short asks again.
  mkdirSync(join(root, "New", "ROMs"), { recursive: true });
  writeFileSync(join(root, "New", "ROMs", "other.md"), "rom");
  assert.ok(start(join(root, "New")).offer);
  assert.ok(start(join(root, "New")).offer);
});

test("No is remembered and leaves both folders as they were", () => {
  const root = scratch();
  const from = older(join(root, "Old"));
  const before = picture(from);
  const { p, offer } = start(join(root, "New"));
  assert.ok(offer);
  assert.equal(declineOlder(p).dirs.saves, join(root, "New", "Saves"));
  assert.equal(start(join(root, "New")).offer, null);
  assert.deepEqual(readdirSync(p.dirs.saves), []);
  assert.deepEqual(picture(from), before);
});

test("a copy that stops part way puts nothing in place, says so and is offered again", async () => {
  const root = scratch();
  const from = older(join(root, "Old"));
  const before = picture(from);
  const base = join(root, "New");
  const { p, offer } = start(base);
  assert.ok(offer);
  const full = () => {
    throw Object.assign(new Error("full"), { code: "ENOSPC" });
  };
  const error = await copyOlder(p, offer, full).catch((e: unknown) => e);
  assert.ok(error instanceof NotBrought && /free space/.test(failedView(error).lines[0]));
  // Switched off in the middle: a half copy with no cfg in it is left behind, and is not used.
  mkdirSync(join(base, STAGED, "Saves", "save"), { recursive: true });
  writeFileSync(join(base, STAGED, "Saves", "save", "half"), "half");
  assert.equal(isWaiting(base), false);
  assert.deepEqual(readdirSync(p.dirs.saves), []);
  const again = start(base);
  assert.equal(again.offer?.dir, from);
  await copyOlder(again.p, again.offer);
  finishBringing(base);
  assert.deepEqual(new FileStore(p.dirs.saves).keys(""), ["records.json", "save/sonic-2/battery.bin", "save/sonic-2/state1.bin"]);
  assert.deepEqual(picture(from), before);
});

test("a stop while the whole copy moves into place is finished at the next start, over what an empty start wrote", async () => {
  const root = scratch();
  older(join(root, "Old"));
  const base = join(root, "New");
  const { p, offer } = start(base);
  assert.ok(offer);
  new PageStore(p).flush();
  new FileStore(p.dirs.saves).set("meta/desktop-copied", new Uint8Array([1]));
  await copyOlder(p, offer);
  mkdirSync(join(base, "Saves", "save"));
  renameSync(join(base, STAGED, "Saves", "save", "sonic-2"), join(base, "Saves", "save", "sonic-2"));
  assert.equal(isWaiting(base), true);
  finishBringing(base);
  const now = openPortable(base);
  assert.equal(new FileStore(now.dirs.saves).get("save/sonic-2/state1.bin")?.savedAt, SAVED);
  assert.equal(new PageStore(now).all()["psc.timePlayed"], '{"sonic-2":3600}');
  assert.equal(existsSync(join(base, STAGED)), false);
});

test("a game the older version did not know keeps its saves: they come over under its old name and move to its own", async () => {
  const root = scratch();
  const from = older(join(root, "Old"));
  const files = new FileStore(join(from, "Saves"));
  const copy = { rom: "rom/rom-1234ABCD", sum: "1234ABCD", note: "USA" };
  const old = { id: "rom-1234ABCD", title: "MADE UP", note: "USA", plain: true, copies: [copy] };
  files.set("game/rom-1234ABCD", text(JSON.stringify(old)), SAVED);
  files.set("save/rom-1234ABCD/state2.bin", text("its state"), SAVED);
  const base = join(root, "New");
  const { p, offer } = start(base);
  assert.ok(offer);
  await copyOlder(p, offer);
  finishBringing(base);
  const now = new FileStore(openPortable(base).dirs.saves);
  const store: KeyStore = {
    get: async (k) => now.get(k),
    set: async (k, b, at) => now.set(k, b, at),
    delete: async (k) => now.delete(k),
    keys: async (k) => now.keys(k),
  };
  const record = JSON.parse(new TextDecoder().decode(now.get("game/rom-1234ABCD")!.bytes)) as typeof old;
  assert.equal(await becomeKnown(store, record as never, { ...record, id: "made-up", plain: undefined } as never, () => {}), true);
  assert.deepEqual(now.get("save/made-up/state2.bin"), { bytes: text("its state"), savedAt: SAVED });
});

test("folders of the player's own outside the older one are named, not copied; one that cannot be reached stops the copy", async () => {
  const root = scratch();
  const from = join(root, "Old");
  const mine = join(root, "Elsewhere", "My saves");
  mkdirSync(from);
  writeFileSync(join(from, CFG_NAME), "[folders]\nsaves = ../Elsewhere/My saves\nroms = ../Elsewhere\n[defaults]\nvolume = 1\n");
  new FileStore(openPortable(from).dirs.saves).set("save/x/state1.bin", text("mine"));
  // The new folder lies one level deeper, so that the older one's relative names no longer fit.
  const base = join(root, "Deeper", "New");
  mkdirSync(dirname(base), { recursive: true });
  const { p, offer } = start(base);
  assert.ok(offer);
  assert.ok(askView(offer).lines.includes(`> ${mine}`));
  renameSync(mine, `${mine} away`);
  await assert.rejects(copyOlder(p, offer), /cannot be reached/);
  renameSync(`${mine} away`, mine);
  await copyOlder(p, offer);
  finishBringing(base);
  const now = openPortable(base);
  assert.equal(now.dirs.saves, mine);
  assert.equal(now.cfg.defaults["sfp.volume"], "1");
  assert.deepEqual(readdirSync(join(base, "Saves")), []);
  assert.equal(new FileStore(now.dirs.saves).get("save/x/state1.bin")?.bytes.length, 4);
});
