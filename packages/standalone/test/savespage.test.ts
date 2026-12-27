// The Saves page itself (infopages.ts) on a made-up document and a made-up Android app: one job at a time.
import assert from "node:assert/strict";
import { test } from "node:test";
import { savesPage } from "../infopages.ts";
import { MemoryStore } from "../routes.ts";

const settle = async () => {
  for (let i = 0; i < 20; i++) await new Promise((done) => setImmediate(done));
};

/** A store whose reads wait until they are let through, so a second press lands in the middle of a job. */
class SlowStore extends MemoryStore {
  private waiting: (() => void)[] = [];
  slow = false;
  async get(key: string) {
    if (this.slow) await new Promise<void>((go) => this.waiting.push(go));
    return super.get(key);
  }
  async letThrough() {
    this.slow = false;
    for (const go of this.waiting.splice(0)) go();
    await settle();
  }
}

/** The page's parts by data-id, each with its listeners; and the app, with one file as PendingExport keeps it. */
function open(store: SlowStore) {
  const parts = new Map<string, ReturnType<typeof element>>();
  const element = () => {
    const on: Record<string, (() => unknown)[]> = {};
    return {
      textContent: "",
      innerHTML: "",
      value: "",
      files: [] as { text(): Promise<string> }[],
      opened: 0,
      classList: { toggle() {}, contains: () => false },
      scrollIntoView() {},
      focus() {},
      click() {
        this.opened++;
      },
      addEventListener: (name: string, f: () => unknown) => void (on[name] ??= []).push(f),
      fire: async (name: string) => {
        for (const f of on[name] ?? []) void f();
        await settle();
      },
    };
  };
  const part = (id: string) => {
    if (!parts.has(id)) parts.set(id, element());
    return parts.get(id)!;
  };
  const app = {
    file: null as string | null,
    ended: [] as (string | null)[],
    folder: "",
    picks: 0,
    backupBegin() {
      app.file = "";
      return true;
    },
    backupPart(text: string) {
      if (app.file === null) return false;
      app.file += text;
      return true;
    },
    backupEnd() {
      app.ended.push(app.file);
      app.file = null;
    },
    backupCancel() {
      app.file = null;
    },
    savesFolderName: () => app.folder,
    pickSavesFolder: () => void app.picks++,
    forgetSavesFolder() {},
    savesWrite: () => true,
    quitApp() {},
  };
  const scope = globalThis as Record<string, unknown>;
  const names = ["window", "document", "localStorage", "megadriveApp", "requestAnimationFrame", "addEventListener", "removeEventListener"];
  const before = names.map((n) => [n, Object.getOwnPropertyDescriptor(scope, n)] as const);
  const set = (n: string, value: unknown) => Object.defineProperty(scope, n, { value, configurable: true, writable: true });
  set("window", scope);
  set("document", { title: "" });
  set("localStorage", { length: 0, key: () => null, getItem: () => null, setItem() {} });
  set("megadriveApp", app);
  for (const n of names.slice(4)) set(n, () => 0);
  const host = {
    innerHTML: "",
    querySelector: (q: string) => part(/data-id="([^"]+)"/.exec(q)![1]),
    querySelectorAll: () => [],
  };
  savesPage(host as unknown as HTMLElement, store, true, null);
  return {
    app,
    part,
    said: () => part("said").textContent,
    answer: (result: string) => (scope.megadriveBackupSaved as (r: string) => void)(result),
    close() {
      for (const [n, d] of before) {
        if (d) Object.defineProperty(scope, n, d);
        else delete scope[n];
      }
    },
  };
}

async function library() {
  const store = new SlowStore();
  await store.set("save/dune/battery.bin", new Uint8Array([1, 2, 3]), 1000);
  await store.set("save/dune/thumb0.png", new Uint8Array([4]), 1000);
  return store;
}

test("a second press on Export while the saves are gathered is refused, and the first export comes out whole", async () => {
  const store = await library();
  const page = open(store);
  try {
    store.slow = true;
    await page.part("export").fire("click");
    assert.match(page.said(), /Gathering/);
    await page.part("export").fire("click");
    assert.match(page.said(), /Still working on your saves/);
    await store.letThrough();
    assert.equal(page.app.ended.length, 1, "one file, one save dialog");
    assert.deepEqual(Object.keys(JSON.parse(page.app.ended[0]!).files), ["save/dune/battery.bin", "save/dune/thumb0.png"]);
    assert.match(page.said(), /2 files for 1 game: choose where/);

    // With the dialog open and while the app writes: still one at a time. Then the page is free again.
    for (const now of ["", "writing"]) {
      if (now) page.answer(now);
      await page.part("export").fire("click");
      assert.equal(page.app.ended.length, 1);
      assert.match(page.said(), /Still working on your saves/);
    }
    page.answer("ok");
    assert.equal(page.said(), "Saves exported.");
    await page.part("export").fire("click");
    assert.equal(page.app.ended.length, 2);
  } finally {
    page.close();
  }
});

test("Import and the folder row wait for an export, and Export waits for an import", async () => {
  const store = await library();
  const page = open(store);
  try {
    store.slow = true;
    await page.part("export").fire("click");
    await page.part("import").fire("click");
    await page.part("folder").fire("click");
    assert.equal(page.part("file").opened, 0, "no file is asked for");
    assert.equal(page.app.picks, 0, "no folder is asked for");
    await store.letThrough();
    page.answer("cancel");
    assert.equal(page.said(), "Nothing exported.");
    await page.part("import").fire("click");
    await page.part("folder").fire("click");
    assert.equal(page.part("file").opened, 1);
    assert.equal(page.app.picks, 1);

    let read = (_: string) => {};
    page.part("file").files = [{ text: () => new Promise((done) => (read = done)) }];
    await page.part("file").fire("change");
    await page.part("export").fire("click");
    assert.equal(page.app.ended.length, 1, "nothing exported during an import");
    read("not a saves file");
    await settle();
    assert.match(page.said(), /not a saves file/);
  } finally {
    page.close();
  }
});

test("an export that lost the file it was replacing says so, and does not say that nothing happened", async () => {
  const page = open(await library());
  try {
    page.answer("lost");
    assert.match(page.said(), /older file.* is lost.*new name/);
    page.answer("unfinished");
    assert.match(page.said(), /Delete it.*older file.* is lost/);
    page.answer("fail");
    assert.match(page.said(), /Nothing was exported/);
  } finally {
    page.close();
  }
});
