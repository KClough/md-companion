// The Quit app row of the pages with no game on them (nav.ts): the list, Add games, Saves and About.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { quitRow, wireQuit } from "../nav.ts";
import { MemoryStore, answer } from "../routes.ts";

type Listener = () => void;

/** Just enough of an element for a row and a dialog. */
function element(items: unknown[] = []) {
  const on: Record<string, Listener[]> = {};
  return {
    innerHTML: "",
    returnValue: "",
    classList: { toggle() {} },
    scrollIntoView() {},
    focus() {},
    showModal() {},
    remove() {},
    querySelectorAll: () => items,
    addEventListener: (name: string, f: Listener) => void (on[name] ??= []).push(f),
    fire: (name: string) => {
      for (const f of on[name] ?? []) f();
    },
  };
}

test("Quit app asks first, closes the app only on yes, and waits while the page is busy", async () => {
  const scope = globalThis as Record<string, unknown>;
  assert.equal(quitRow(), "", "a browser page cannot close itself");
  let quits = 0;
  const dialogs: ReturnType<typeof element>[] = [];
  const { document, requestAnimationFrame, addEventListener, removeEventListener } = scope;
  Object.assign(scope, {
    megadriveApp: { quitApp: () => quits++ },
    document: {
      body: { appendChild() {} },
      createElement: () => {
        const d = element();
        dialogs.push(d);
        return d;
      },
    },
    requestAnimationFrame() {},
    addEventListener() {},
    removeEventListener() {},
  });
  try {
    assert.match(quitRow(), /class="psc-item" data-id="quit".*Quit app/, "a row like the others, so a controller reaches it");
    const row = element();
    let busy = true;
    wireQuit({ querySelector: () => row } as unknown as HTMLElement, () => busy);
    const press = async (answered: string) => {
      row.fire("click");
      const asked = dialogs.pop();
      if (asked) {
        assert.match(asked.innerHTML, /Quit app\?/);
        asked.returnValue = answered;
        asked.fire("close");
      }
      await new Promise((done) => setImmediate(done));
      return !!asked;
    };
    assert.equal(await press("quit"), false, "busy: not even asked");
    busy = false;
    assert.equal(await press(""), true);
    assert.equal(quits, 0, "Cancel");
    assert.equal(await press("quit"), true);
    assert.equal(quits, 1);
  } finally {
    delete scope.megadriveApp;
    Object.assign(scope, { document, requestAnimationFrame, addEventListener, removeEventListener });
  }
});

test("Add games, Saves and About have the one Quit app row; the list asks the same question from its menu", () => {
  const source = (name: string) => readFileSync(new URL(`../${name}.ts`, import.meta.url), "utf8");
  const count = (name: string, what: RegExp) => [...source(name).matchAll(what)].length;
  for (const [name, pages] of [
    ["picker", 1],
    ["infopages", 2],
  ] as const) {
    assert.equal(count(name, /\$\{quitRow\(\)\}/g), pages, name);
    assert.equal(count(name, /\bwireQuit\(host/g), pages, name);
  }
  assert.equal(count("listpage", /\baskQuit\(asked\)/g), 1);
});

test("the Exit state's line says when the cartridge's save was written, to tell which is newer", async () => {
  let now = 1000;
  const store = new MemoryStore();
  store.now = () => now;
  const info = async () => {
    const a = await answer(store, "game", { method: "GET", path: "/save/exitinfo", query: new URLSearchParams(), body: null });
    return JSON.parse(new TextDecoder().decode(a?.body as Uint8Array));
  };
  assert.deepEqual(await info(), { savedAt: null, thumb: false, battery: null });
  await store.set("save/game/exit.bin", new Uint8Array([1]));
  now = 9000;
  await store.set("save/game/battery.bin", new Uint8Array([1]));
  assert.deepEqual(await info(), { savedAt: 1000, thumb: false, battery: 9000 });
});
