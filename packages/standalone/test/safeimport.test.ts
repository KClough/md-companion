// An import of saves is whole or not at all (safeimport.ts): on a made-up store, folder and settings
// that stop dead after every single write in turn, as when the app is closed, then start again.

import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { storeFor } from "../../../apps/desktop/files.ts";
import { makeBackup, restoreBackup } from "../backup.ts";
import { MemoryStore } from "../routes.ts";
import { savesPage } from "../infopages.ts";
import { ImportStopped, recoverImport, SaveUnreadable, stoppedText, unreadableText } from "../safeimport.ts";
import type { SavesFolder } from "../savesfolder.ts";
import { PLAYED_KEY, mergePlayed } from "../timeplayed.ts";

const bytes = (...b: number[]) => new Uint8Array(b);

/** One device: its store, its settings and its saves folder. After `left` writes nothing works until it is started again. */
class Device extends MemoryStore {
  left = Number.POSITIVE_INFINITY;
  /** A key whose write is refused, as on a full device. */
  refuses = "";
  settings: Record<string, string> = { zoom: "2", mine: "kept", [PLAYED_KEY]: '{"a":50,"b":10}' };
  sent: string[] = [];
  times = new Map<string, number>();
  folder: SavesFolder = {
    list: async () => [...this.times].map(([key, savedAt]) => ({ key, savedAt })),
    read: async () => null,
    write: async (key) => {
      this.step();
      this.sent.push(key);
      this.times.set(key, Date.now() + 1);
    },
  };
  private step() {
    if (this.left <= 0) throw new Error("stopped");
    this.left--;
  }
  private alive() {
    if (this.left <= 0) throw new Error("stopped");
  }
  setSetting = (key: string, value: string) => {
    this.step();
    this.settings[key] = key === PLAYED_KEY ? mergePlayed(this.settings[key] ?? null, value) : value;
  };
  async get(key: string) {
    this.alive();
    return super.get(key);
  }
  async keys(prefix: string) {
    this.alive();
    return super.keys(prefix);
  }
  async set(key: string, b: Uint8Array, savedAt?: number) {
    this.step();
    if (key === this.refuses) throw new Error("full");
    return super.set(key, b, savedAt);
  }
  async delete(key: string) {
    this.step();
    return super.delete(key);
  }
  start(left = Number.POSITIVE_INFINITY) {
    this.left = left;
    return recoverImport(this, this.setSetting, this.folder);
  }
  /** Every save with its time, and the settings. */
  async all() {
    const saves: Record<string, unknown> = {};
    for (const key of await this.keys("")) if (!key.startsWith("import/")) saves[key] = await this.get(key);
    return { saves, settings: { ...this.settings } };
  }
}

async function device() {
  const d = new Device();
  await d.set("save/a/battery.bin", bytes(1), 1000);
  await d.set("save/a/state0.bin", bytes(2, 2), 2000);
  await d.set("save/b/battery.bin", bytes(3), 3000);
  await d.set("save/c/battery.bin", bytes(9), 9000); // not in the file
  await d.set("log/run/meta", bytes(4), 4000);
  return d;
}

async function file() {
  const from = new MemoryStore();
  await from.set("save/a/battery.bin", bytes(11), 500);
  await from.set("save/a/state0.bin", bytes(12, 12), 600);
  await from.set("save/a/state1.bin", bytes(13), 700);
  await from.set("companion/b/map.json", bytes(14), 800);
  await from.set("save/b/battery.bin", bytes(3), 900); // the same bytes at another time
  await from.set("log/run/meta", bytes(15), 950);
  return makeBackup(from, { zoom: "4", fresh: "1", [PLAYED_KEY]: '{"a":20,"b":30}' });
}

const importOn = async (d: Device) => restoreBackup(d, await file(), d.setSetting, d.folder);

/** Before, after, how many writes a whole import takes, and after how many of them it counts. */
async function whole() {
  const d = await device();
  const old = await d.all();
  d.left = 1000;
  assert.deepEqual(await importOn(d), { files: 6, settings: 3, failed: [] });
  const writes = 1000 - d.left;
  const now = await d.all();
  assert.deepEqual(await d.keys("import/"), []);
  assert.equal(now.settings[PLAYED_KEY], '{"a":50,"b":30}');
  assert.equal(now.settings.mine, "kept");
  assert.deepEqual((await d.get("save/a/state1.bin"))?.savedAt, 700);
  assert.deepEqual(d.sent.sort(), (await file().then((f) => Object.keys(f.files))).filter((k) => !k.startsWith("log/")).sort());
  // 4 old copies, the list, 6 saves, "done".
  return { old, now, writes, counts: 4 + 1 + 6 + 1 };
}

test("an import stopped after any write is all old or all new after the next start, also when that start is stopped", async () => {
  const { old, now, writes, counts } = await whole();
  assert.notDeepEqual(old, now);
  for (let n = 0; n < writes; n++) {
    for (let m = 0; ; m++) {
      const at = `stopped after ${n} writes, then after ${m} of the start`;
      const d = await device();
      d.left = n;
      // From "done" on the import counts: what is left is only finished later.
      await importOn(d).catch((e: unknown) => assert.ok(n < counts && e instanceof Error, at));
      if (n < counts) assert.deepEqual(d.sent, [], `${at}: nothing to the folder yet`);
      const first = await d.start(m);
      const ended = d.left > 0;
      const told = await d.start();
      assert.deepEqual(await d.all(), n < counts ? old : now, at);
      assert.deepEqual(await d.keys("import/"), [], at);
      assert.equal(told?.failed ?? false, false, at);
      // Told whenever something had begun and was undone; never when it was finished.
      assert.equal(!!(first ?? told), n > 0 && n < counts, at);
      if (n < counts) assert.deepEqual(d.sent, [], at);
      else assert.equal(new Set(d.sent).size, 5, at);
      if (ended) break;
      assert.ok(m < 100, at);
    }
  }
});

test("a refused write puts everything back at once, or changes nothing", async () => {
  const { old } = await whole();
  for (const key of Object.keys((await file()).files)) {
    const d = await device();
    d.refuses = key;
    // The save refused is never the one put back: a full device refuses the new one only.
    const refused = importOn(d);
    await assert.rejects(refused, ImportStopped, key);
    d.refuses = "";
    await d.start();
    assert.deepEqual(await d.all(), old, key);
    assert.deepEqual(d.sent, [], key);
    assert.deepEqual(await d.keys("import/"), [], key);
  }
  const d = await device();
  d.refuses = "save/a/state1.bin"; // one that was not there: put back without a start
  await assert.rejects(importOn(d), (e: unknown) => e instanceof ImportStopped && !e.failed && !e.left.length);
  assert.deepEqual(await d.all(), old);
  assert.deepEqual(await d.keys("import/"), []);
  d.refuses = "import/list";
  await assert.rejects(importOn(d), /Nothing was imported/);
  assert.deepEqual(await d.all(), old);
  assert.deepEqual(await d.keys("import/"), []);
});

test("a game played since the stop is left whole, with its old copies; the others go back", async () => {
  const d = await device();
  const { old, counts } = await whole();
  d.left = counts - 1; // every save written, not yet "done"
  await assert.rejects(importOn(d));
  d.left = Number.POSITIVE_INFINITY;
  await d.set("save/a/state0.bin", bytes(77), 5000);
  const before = (await d.all()).saves;
  const told = await d.start();
  assert.deepEqual(told, { left: ["a"], failed: false });
  assert.match(
    stoppedText(told!, () => "Game A"),
    /except for Game A/,
  );
  const after = (await d.all()).saves;
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)]))
    assert.deepEqual(after[key], (key.startsWith("save/a/") ? before : old.saves)[key], key);
  assert.equal((await d.keys("import/old/")).length, 2);
  // The next start leaves it at that, and a new import works and clears the copies.
  assert.equal(await d.start(), null);
  assert.deepEqual((await d.all()).saves, after);
  assert.equal((await d.keys("import/old/")).length, 2);
  await importOn(d);
  assert.deepEqual(await d.keys("import/"), []);
});

test("an import finished at a later start leaves a newer save in the folder alone", async () => {
  const d = await device();
  const { counts } = await whole();
  d.left = counts;
  await importOn(d);
  assert.equal(d.sent.length, 0);
  d.times.set("save/a/battery.bin", Date.now() + 60_000);
  d.times.set("save/a/state0.bin", 1000);
  assert.equal(await d.start(), null);
  assert.ok(d.sent.includes("save/a/state0.bin"));
  assert.ok(!d.sent.includes("save/a/battery.bin"));
});

test("a save here that cannot be read stops the import before anything changes, and the game is named", async () => {
  const d = await device();
  const { old } = await whole();
  const get = d.get.bind(d);
  d.get = async (key) => (key === "save/b/battery.bin" ? Promise.reject(new Error("locked")) : get(key));
  await assert.rejects(importOn(d), (e: unknown) => {
    assert.ok(e instanceof SaveUnreadable);
    assert.equal(
      unreadableText(e, (id) => `Game ${id}`),
      "Nothing was imported: a save of Game b on this device could not be read.",
    );
    return true;
  });
  d.get = get;
  assert.deepEqual(await d.all(), old);
  assert.deepEqual(await d.keys("import/"), []);
});

test("the saves folder picked again after a putting back that failed gets no half-imported save", async () => {
  const d = await device();
  const { old, counts } = await whole();
  d.left = counts - 1; // every save written, not yet "done", and nothing could be put back
  await assert.rejects(importOn(d));
  d.left = Number.POSITIVE_INFINITY;
  d.refuses = "save/a/battery.bin";

  const written = new Map<string, string>();
  let listed = 0;
  const part = () => ({ textContent: "", addEventListener() {} });
  const parts: Record<string, ReturnType<typeof part>> = {};
  const scope = globalThis as Record<string, unknown>;
  const made: Record<string, unknown> = {
    window: scope,
    document: { title: "" },
    localStorage: { length: 0, key: () => null, getItem: () => null, setItem() {} },
    requestAnimationFrame: () => 0,
    addEventListener() {},
    removeEventListener() {},
    fetch: async () => {
      listed++;
      return Response.json([]);
    },
    megadriveApp: {
      savesFolderName: () => "Sync",
      pickSavesFolder() {},
      forgetSavesFolder() {},
      savesWrite: (key: string, text: string) => !!written.set(key, text),
    },
  };
  const before = Object.keys(made).map((n) => [n, Object.getOwnPropertyDescriptor(scope, n)] as const);
  for (const [n, value] of Object.entries(made)) Object.defineProperty(scope, n, { value, configurable: true, writable: true });
  try {
    const host = {
      innerHTML: "",
      querySelector: (q: string) => (parts[/data-id="([^"]+)"/.exec(q)![1]] ??= part()),
      querySelectorAll: () => [],
    };
    savesPage(host as unknown as HTMLElement, d, true, null);
    const picked = scope.megadriveSavesFolder as (result: string) => Promise<void>;
    await picked("ok");
    assert.match(parts.said.textContent, /could not all be put back yet/);
    assert.equal(listed + written.size, 0, "nothing read from the folder, nothing sent");

    d.refuses = "";
    await picked("ok");
    assert.match(parts.said.textContent, /as they were before it.*Synced with Sync/);
    assert.deepEqual((await d.all()).saves, old.saves);
    assert.equal(written.get("save/a/battery.bin"), btoa("\x01"), "the old save, not the imported one");
  } finally {
    for (const [n, was] of before) {
      if (was) Object.defineProperty(scope, n, was);
      else delete scope[n];
    }
    delete scope.megadriveSavesFolder;
    delete scope.megadriveBackupSaved;
  }
});

test("a start with no import left over is one look-up, and on the PC the copies stay out of Saves", async () => {
  let asked = 0;
  const store = { ...new MemoryStore(), get: assert.fail, set: assert.fail, delete: assert.fail, keys: async () => (asked++, []) };
  assert.equal(await recoverImport(store, assert.fail, null), null);
  assert.equal(asked, 1);

  const dirs = { saves: mkdtempSync(join(tmpdir(), "md-saves-")), settings: mkdtempSync(join(tmpdir(), "md-settings-")) };
  for (const key of ["import/list", "save/a/battery.bin"]) storeFor(key, dirs).set(key, bytes(1), 1000);
  assert.deepEqual(storeFor("import/", dirs).keys("import/"), ["import/list"]);
  assert.deepEqual(storeFor("", dirs).keys(""), ["save/a/battery.bin"]);
  assert.equal(storeFor("import/list", dirs).get("import/list")?.savedAt, 1000);
});
