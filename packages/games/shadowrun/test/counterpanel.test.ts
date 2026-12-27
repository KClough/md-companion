// The Shops panel at a counter as a player meets it, on the project's stand-in page: the comparison, the
// whole list one press away and back, and on one screen the layer opened from the counter with L2 and
// closed with B, the controller hidden from the game until B is let go. Skipped without the ROM.

import { test } from "node:test";
import assert from "node:assert/strict";
import type { PanelMessage } from "../../../standalone/panelchannel.ts";
import { installDom, El } from "../../shining-force-2/test/minidom.ts";
import { shadowrunRom, startAt, stateFile } from "../bot/run.ts";
import { Follower } from "../bot/follow.ts";
import { AreaTracker, panelViews, type PanelViews } from "../panels.ts";
import { shopOffer } from "../shopcompare.ts";

// What this page needs beyond the stand-in: focus that is remembered, elements that count as on screen.
const { document } = installDom();
Object.defineProperties(El.prototype, {
  firstChild: {
    get(this: El) {
      return this.nodes[0] ?? null;
    },
  },
  firstElementChild: {
    get(this: El) {
      return this.children[0] ?? null;
    },
  },
  childElementCount: {
    get(this: El) {
      return this.children.length;
    },
  },
  isConnected: {
    get(this: El) {
      return !!this.closest("html");
    },
  },
});
Object.assign(El.prototype, {
  focus(this: El) {
    document.activeElement = this;
  },
  getClientRects(this: El) {
    for (let e: El | null = this; e; e = e.parent) if (e.hidden) return [];
    return [{}];
  },
});
const frames: ((now: number) => void)[] = [];
const keys = new Map<string, ((e: unknown) => void)[]>();
class FakeNavigator {
  getGamepads(): unknown[] {
    return [pad];
  }
}
const pad = {
  id: "pad",
  index: 0,
  connected: true,
  mapping: "standard",
  timestamp: 0,
  axes: [0, 0, 0, 0],
  buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
};
const browser = {
  Navigator: FakeNavigator,
  innerWidth: 1920 / 2.25,
  innerHeight: 1080 / 2.25,
  devicePixelRatio: 2.25,
  matchMedia: () => ({ matches: true, addEventListener() {} }),
  requestAnimationFrame: (fn: (now: number) => void) => frames.push(fn),
  addEventListener: (type: string, fn: (e: unknown) => void) => keys.set(type, [...(keys.get(type) ?? []), fn]),
};
Object.assign(globalThis, browser);
Object.defineProperty(globalThis, "navigator", { configurable: true, value: new FakeNavigator() });
Object.assign(globalThis, { window: globalThis });
const { pagePanels, shopsPanel } = await import("../companion/pagepanels.ts");
const { TERMINAL_STYLE } = await import("../companion/terminal.ts");
const { mountOverLayer } = await import("../../../standalone/overlayer.ts");
const { PanelSurface } = await import("../../../standalone/panelpage.ts");

const rom = shadowrunRom();
const have = (name: string) => !!stateFile(name + ".state");
const skip = !rom || !have("shop-guns") || !have("shop-clinic-shaman") ? "no ROM or no saved position" : false;
const at = (name: string) => new Follower(startAt(rom!, stateFile(name + ".state")!));
const views = (fw: Follower): PanelViews => panelViews(new AreaTracker(rom!), fw.ram);
const DUO = { width: 1253, height: 856, mm: 8.13 };
const page = () => {
  const root = new El("div");
  (document.body as El).appendChild(root);
  return { root, draw: (v: PanelViews) => shopsPanel.draw(root as unknown as HTMLElement, v, DUO) };
};
const press = (root: El, name: string) => {
  const b = root.querySelectorAll<El>("button").find((x) => x.getAttribute("aria-label") === name);
  assert.ok(b, `a button ${name}`);
  b.click();
};
const rows = (root: El) =>
  root
    .querySelectorAll<El>(".sr-offerrow")
    .slice(1)
    .map((r) => r.children.map((c) => c.textContent));
/** From the gun shop's menu to its first gun. */
const guns = () => {
  const fw = at("shop-guns");
  fw.tap("A", 100);
  fw.tap("Down", 80);
  return fw;
};

test("at a counter: the item, its price and change, a word for each row, one answer", { skip }, () => {
  const { root, draw } = page();
  const fw = at("shop-clinic-shaman");
  fw.wait(4);
  draw(views(fw));
  assert.match(root.text(), /Little Chiba .* Datajack .*¥388 .*for Joshua .*¥38 left/);
  assert.deepEqual(rows(root), [
    ["Essence", "6.0", "5.8", "less"],
    ["Magic", "6", "5", "worse"],
    ["Spells train to", "6", "5", "worse"],
    ["Matrix", "No jack", "Can jack in", "new"],
  ]);
  assert.equal(root.querySelector<El>(".sr-answer.bad .sr-title")!.textContent, "Costs 1 point of Magic");
  // The same in the Yes or No box, and gone on the street.
  fw.tap("A", 100);
  draw(views(fw));
  assert.equal(root.querySelector<El>(".sr-answer .sr-title")!.textContent, "Costs 1 point of Magic");
  fw.tap("A", 100);
  fw.tap("Start", 400);
  draw(views(fw));
  assert.equal(root.querySelector(".sr-answer"), null);
  assert.equal(root.querySelector(".sr-turn"), null);
});

test("the whole list is one press away and one press back, and the game's cursor brings the item back", { skip }, () => {
  const { root, draw } = page();
  const fw = guns();
  draw(views(fw));
  const name = "Security 500 (light pistol)";
  press(root, "All stock and prices");
  assert.equal(root.querySelector(".sr-offer"), null);
  assert.equal(root.querySelector<El>(".sr-stockline.picked")!.children[0].textContent, name);
  assert.equal((document.activeElement as El).textContent, `Back to ${name}`, "the pad stays on the one button");
  // The same views again keep the list; so does looking at another counter's stock.
  draw(views(fw));
  press(root, "Browse Kit");
  assert.match(root.text(), /Medkit/);
  press(root, `Back to ${name}`);
  assert.equal(root.querySelector<El>(".sr-person .sr-title")!.textContent, name);
  assert.equal((document.activeElement as El).textContent, "All stock and prices");
  press(root, "All stock and prices");
  press(root, "Next shop");
  assert.match(root.text(), /Ares Weapon Emporium/);
  fw.tap("Right");
  draw(views(fw));
  assert.equal(root.querySelector<El>(".sr-person .sr-title")!.textContent, "Warhawk (heavy pistol)");
  assert.match(root.text(), /Weapons World/);
});

test("a narrow column keeps the two headings over the two figures", { skip }, () => {
  const root = new El("div");
  (document.body as El).appendChild(root);
  shopsPanel.draw(root as unknown as HTMLElement, views(guns()), { width: 600, height: 1000, mm: 14.02 });
  assert.ok(root.querySelector(".sr-deck.skinny"));
  const [heads, first] = root.querySelectorAll<El>(".sr-offerrow");
  assert.deepEqual(
    heads.children.map((c) => c.textContent),
    ["", "In hand: Model 101T", "New: Security 500", ""],
  );
  // Two columns there: label and word above, then the figures. Only the headings' empty ends may go.
  assert.match(TERMINAL_STYLE, /\.skinny \.sr-offerrow\{grid-template-columns:minmax\(0,1fr\) minmax\(0,1fr\)\}/);
  const hidden = [...TERMINAL_STYLE.matchAll(/([^{}]*\.skinny[^{}]*\.heads[^{}]*)\{[^}]*display:none/g)].flatMap((m) => m[1].split(","));
  assert.deepEqual(hidden.map((x) => x.trim().replace(/^.*\.heads/, "")).sort(), [" > :first-child", " > :last-child"]);
  assert.equal(first.children.length, 4);
});

test("while the shop draws its next item the panel keeps the last, and a loaded position shows its own", { skip }, () => {
  const { root, draw } = page();
  const fw = guns();
  const first = views(fw);
  draw(first);
  const before = root.text();
  draw({ ...first, guide: { ...first.guide!, drawing: true, offer: null } });
  assert.equal(root.text(), before);
  // A load or a rewind to another counter, then to the street, then back.
  const clinic = at("shop-clinic-shaman");
  clinic.wait(4);
  draw(views(clinic));
  assert.match(root.text(), /Datajack/);
  const street = at("runner-hired");
  street.wait(4);
  draw(views(street));
  assert.equal(root.querySelector(".sr-answer"), null);
  draw(first);
  assert.equal(root.text(), before);
});

test("the longest names and figures are written whole", { skip }, () => {
  const { root, draw } = page();
  const fw = at("shop-clinic-shaman");
  const v = views(fw);
  const ram = new Uint8Array(fw.ram);
  // Made up: the dearest deck at the Crime Mall, and a poor buyer.
  ram.set([2, 2, 3], 0xf0b6);
  ram.set([1, 1], 0xf0d0);
  ram.set([0, 3, 0xd0, 0x90], 0xf0be);
  const offer = shopOffer(rom!, ram)!;
  draw({ ...v, guide: { ...v.guide!, counter: { shop: 2, section: 3, row: 1, quote: 250000 }, offer } });
  assert.match(root.text(), /Fairlight Excalibur .*¥250,000 .*¥249,574 short/);
  assert.equal(rows(root).length, 6);
});

test("one screen: L2 at the counter opens the item in question, B goes back, and the game sees neither press", { skip }, () => {
  let own: (m: PanelMessage) => void = () => {};
  let paused = false;
  let shown: PanelViews;
  const post = () => own({ kind: "views", session: "s", game: "shadowrun", title: "Shadowrun", views: shown } as unknown as PanelMessage);
  const hello = () => {
    own({ kind: "game", session: "s", game: "shadowrun", title: "Shadowrun", panels: true, ready: true, paused, slots: [], tweaks: [] });
    post();
  };
  const player = new El("div");
  (document.body as El).appendChild(player);
  const over = mountOverLayer({
    player: {
      paused: () => paused,
      setPaused: (on) => ((paused = on), true),
      padActions: (p) => (p.buttons[6].pressed ? ["panelPrev"] : []),
    },
    singleScreenTriggers: () => true,
    playerRoot: player as unknown as HTMLElement,
    lookup: () => pagePanels as never,
    hasTweaks: () => false,
    picture: async () => null,
    own: (fn) => (own = fn),
    deliver: (m) => m.kind === "hello" && hello(),
  });
  const tick = (n = 2) => {
    for (let i = 0; i < n; i++) for (const fn of frames.splice(0)) fn((clock += 17));
  };
  let clock = 0;
  const hold = (button: number, down: boolean) => {
    pad.buttons[button] = { pressed: down, value: down ? 1 : 0 };
    tick();
  };
  const seen = () => (globalThis.navigator.getGamepads() as unknown as (typeof pad)[]).some((p) => p.buttons.some((b) => b.pressed));
  const layer = (document.body as El).querySelector<El>(".ov-layer")!;
  /** The trigger, as the page's own step does it; then B, held and let go. */
  const openIt = () => {
    hold(6, true);
    assert.equal(over.openOnStep(), true);
    tick();
    assert.ok(over.isOpen() && paused, "open and paused");
    assert.equal(seen(), false, "the trigger never reaches the game");
    hold(6, false);
  };
  const closeIt = () => {
    hold(1, true);
    assert.ok(!over.isOpen() && !paused, "closed and running");
    assert.equal(seen(), false, "B does not reach the game while it is still held");
    hold(1, false);
    assert.equal(seen(), false); // the player looks at the controller every frame
    hold(1, true);
    assert.equal(seen(), true, "the next press is the game's");
    hold(1, false);
  };
  // On the street the player last used another panel, a moment ago.
  const street = at("runner-hired");
  shown = views(street);
  hello();
  tick();
  openIt();
  hold(5, true);
  hold(5, false);
  closeIt();
  const fw = guns();
  shown = views(fw);
  post();
  openIt();
  assert.equal(layer.querySelector<El>(".sr-person .sr-title")!.textContent, "Security 500 (light pistol)");
  closeIt();
  fw.tap("Right");
  shown = views(fw);
  post();
  openIt();
  assert.equal(layer.querySelector<El>(".sr-person .sr-title")!.textContent, "Warhawk (heavy pistol)");
  closeIt();
  over.close();
});

test("a second screen turns to the counter even just after another panel was picked", { skip }, () => {
  const host = new El("div");
  (document.body as El).appendChild(host);
  const surface = new PanelSurface(
    host as unknown as HTMLElement,
    () => pagePanels as never,
    { width: 1280, height: 960, mm: 14.02 },
    { nav: "row" },
  );
  const update = (v: PanelViews) =>
    surface.update({ kind: "views", session: "s", game: "shadowrun", title: "Shadowrun", views: v } as never);
  const street = at("runner-hired");
  update(views(street));
  surface.choose("goals");
  assert.equal(surface.shownPanel(), "goals");
  update(views(guns()));
  assert.equal(surface.shownPanel(), "shops");
  update(views(street));
  assert.equal(surface.shownPanel(), "map");
});
