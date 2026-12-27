// A game may ask for no words on its panels until its own letters are ready. The wait must end.
import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { LETTERS_WAIT_MS, panelStyle, type PanelStyleText } from "../panelstyle.ts";
import type { GameStyleView } from "../gamestyle.ts";

const facts = { charOf: (code: number) => (code === 1 ? "A" : "") };
const text: PanelStyleText = { bodyMm: 5, headMm: 6, heads: [], muted: [], buttons: [] };
const look: GameStyleView = {
  glyphs: btoa("\x18\x24\x42\x42\x7e\x42\x42\x00"),
  palette: ",#ffffff",
  frame: btoa("\x01".repeat(576)),
  back: "#000000",
  text: "#ffffff",
};

/** As much of an element as the theme's wrapper touches. */
function element() {
  return {
    dataset: {} as Record<string, string>,
    style: { setProperty() {} },
    firstElementChild: null,
    closest: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
  };
}

test("no words until the game's letters are ready, for a moment at most", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  let load: () => Promise<unknown> = () => new Promise(() => {});
  Object.assign(globalThis, {
    FontFace: class {
      load() {
        return load();
      }
    },
    document: { fonts: { add() {} }, createElement: () => ({ getContext: () => null }) },
    getComputedStyle: () => ({ paddingLeft: "0" }),
  });
  const draw = (waitForLetters: boolean, gameStyle?: GameStyleView) => {
    const root = element();
    const style = panelStyle("waiting-game", facts, { ...text, waitForLetters });
    const panel = style.wrap({ id: "p", title: "P", draw() {} });
    const again = () => panel.draw(root as never, { gameStyle }, { width: 100, height: 100, mm: 4 });
    again();
    return { held: () => "gsWait" in root.dataset, again, style };
  };
  const settle = async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve();
  };

  // Another game is drawn as before.
  const other = draw(false);
  assert.ok(!other.held() && !other.style.css.includes("data-gs-wait"));

  // No look at all: waiting, then the end of the wait.
  const none = draw(true);
  assert.ok(none.held());
  mock.timers.tick(LETTERS_WAIT_MS);
  assert.ok(!none.held());
  none.again();
  assert.ok(!none.held());

  // A look whose font is still loading waits; ready, it shows.
  let ready = () => {};
  load = () => new Promise<void>((done) => (ready = () => done()));
  const loading = draw(true, look);
  assert.ok(loading.held());
  ready();
  await settle();
  assert.ok(!loading.held());

  // A font that cannot be made does not keep the screen blank.
  mock.method(console, "error", () => {});
  load = () => Promise.reject(new Error("no font"));
  const failed = draw(true, look);
  await settle();
  assert.ok(!failed.held());

  // Standard shows at once.
  const stored = { getItem: () => "standard", setItem() {} };
  Object.assign(globalThis, { localStorage: stored });
  assert.ok(!draw(true).held());
  mock.timers.reset();
});
