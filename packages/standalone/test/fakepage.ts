// Just enough of a page, a keyboard and a controller for the game list (listpage.ts) and its
// questions (nav.ts) to be shown and worked in Node. No picture is made: the screen's size is given.

import { padButtonLabel } from "../../player/keymap.ts";
import { HAND_SCREEN } from "../../player/touch.ts";

type Handler = (e: unknown) => void;

export class FakeElement {
  tag: string;
  children: FakeElement[] = [];
  parent: FakeElement | null = null;
  dataset: Record<string, string> = {};
  style: Record<string, unknown> = {};
  hidden = false;
  value = "";
  checked = false;
  returnValue = "";
  type = "";
  tabIndex = 0;
  href = "";
  scrollTop = 0;
  clientHeight = page.height;
  isConnected = true;
  /** Times this element's own look was written: its class or its contents. */
  touched = 0;
  private classes = new Set<string>();
  private html = "";
  private handlers: Record<string, Handler[]> = {};
  private text = "";
  constructor(tag = "div") {
    this.tag = tag;
    this.style.setProperty = (k: string, v: string) => {
      this.style[k] = v;
    };
  }
  get className() {
    return [...this.classes].join(" ");
  }
  set className(v: string) {
    this.touched++;
    this.classes = new Set(v.split(" ").filter(Boolean));
  }
  classList = {
    add: (c: string) => void this.classes.add(c),
    remove: (c: string) => void this.classes.delete(c),
    contains: (c: string) => this.classes.has(c),
    toggle: (c: string, on = !this.classes.has(c)) => {
      if (on !== this.classes.has(c)) this.touched++;
      if (on) this.classes.add(c);
      else this.classes.delete(c);
    },
  };
  get tagName() {
    return this.tag.toUpperCase();
  }
  get innerHTML() {
    return this.html;
  }
  set innerHTML(v: string) {
    this.touched++;
    this.html = v;
    this.children = [];
    this.text = v.replace(/<[^>]*>/g, "");
    let at: FakeElement = this;
    for (const [, close, tag, attributes, words] of v.matchAll(/<(\/?)([a-z0-9]+)([^>]*)>|([^<]+)/g)) {
      if (words) for (let e = at; e !== this; e = e.parent!) e.text += words;
      else if (close) at = at.parent ?? this;
      else {
        const child = at.appendChild(new FakeElement(tag));
        for (const [, name, value] of attributes.matchAll(/([a-z-]+)(?:="([^"]*)")?/g)) child.setAttribute(name, value ?? "");
        if (!/^(input|br)$/.test(tag) && !attributes.endsWith("/")) at = child;
      }
    }
  }
  get textContent() {
    return this.text;
  }
  set textContent(v: string) {
    this.text = v;
    this.children = [];
  }
  insertAdjacentHTML() {}
  contains(other: FakeElement | null) {
    for (let at = other; at; at = at.parent) if (at === this) return true;
    return false;
  }
  appendChild(child: FakeElement) {
    child.parent = this;
    this.children.push(child);
    return child;
  }
  remove() {
    if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this);
    page.dialogs = page.dialogs.filter((d) => d !== this);
  }
  setAttribute(name: string, value: string) {
    if (name === "class") this.className = value;
    else if (name.startsWith("data-")) this.dataset[name.slice(5)] = value;
    else if (name === "hidden" || name === "checked") this[name] = true;
    else if (name === "value" || name === "type" || name === "href") this[name] = value;
  }
  addEventListener(name: string, f: Handler) {
    (this.handlers[name] ??= []).push(f);
  }
  /** The event here, then on every element above. False when something took it. */
  fire(name: string, more: Record<string, unknown> = {}): boolean {
    let free = true;
    const e = {
      target: this,
      preventDefault: () => {
        free = false;
      },
      ...more,
    };
    for (let at: FakeElement | null = this; at; at = at.parent) for (const f of at.handlers[name] ?? []) f(e);
    return free;
  }
  /** As a browser does it: a label ticks its box, a button of a question closes it with its value, a link leads on. */
  click() {
    if (!this.fire("click")) return;
    const box = this.tag === "label" ? this.querySelector("input") : null;
    if (box) {
      box.checked = !box.checked;
      box.fire("change");
    } else if (this.tag === "a") page.went = this.href;
    else if (this.tag === "button" && this.type !== "button") {
      let at: FakeElement | null = this;
      while (at && at.tag !== "dialog") at = at.parent;
      at?.close(this.value);
    }
  }
  private is(selector: string): boolean {
    const [, tag] = /^([a-z]*)/.exec(selector)!;
    if (tag && this.tag !== tag) return false;
    for (const [, cls] of selector.matchAll(/\.([\w-]+)/g)) if (!this.classes.has(cls)) return false;
    for (const [, name, value] of selector.matchAll(/\[([\w-]+)(?:="([^"]*)")?\]/g)) {
      const has = name.startsWith("data-") ? this.dataset[name.slice(5)] : name === "type" ? this.type : undefined;
      if (has === undefined || (value !== undefined && has !== value)) return false;
    }
    return true;
  }
  closest(selector: string): FakeElement | null {
    for (let at: FakeElement | null = this; at; at = at.parent) if (at.is(selector)) return at;
    return null;
  }
  querySelectorAll(selector: string): FakeElement[] {
    const [first, ...rest] = selector.split(" ");
    const all: FakeElement[] = [];
    const walk = (e: FakeElement) => {
      for (const c of e.children) {
        if (c.is(first)) all.push(c);
        walk(c);
      }
    };
    walk(this);
    return rest.length ? all.flatMap((e) => e.querySelectorAll(rest.join(" "))) : all;
  }
  querySelector(selector: string): FakeElement | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }
  focus() {
    page.active = this;
  }
  blur() {
    if (page.active === this) page.active = null;
  }
  scrollIntoView() {}
  showModal() {
    page.dialogs.push(this);
  }
  close(value = "") {
    this.returnValue = value;
    this.fire("close");
  }
}

export const page = {
  /** The height left for the rows: the Retroid Pocket Duo's top screen without the bar and the foot. */
  height: 381,
  active: null as FakeElement | null,
  dialogs: [] as FakeElement[],
  stored: {} as Record<string, string>,
  frames: [] as (() => void)[],
  listeners: {} as Record<string, Handler[]>,
  buttons: new Set<number>(),
  /** The address the page went to. */
  went: "",
  root: null as unknown as FakeElement,
};

/** The device the list is seen on. `builtIn`: a Retroid, whose app says its controller is part of it. */
export interface Place {
  builtIn?: boolean;
  desktop?: boolean;
  coarse?: boolean;
  handheld?: boolean;
  handScreen?: boolean;
}

/** A new page on such a device, and the element to show the list in. What was stored goes unless `keep` is true. */
export function openPage(on: Place, keep = false): FakeElement {
  Object.assign(page, { active: null, dialogs: [], frames: [], listeners: {}, buttons: new Set(), went: "" });
  if (!keep) page.stored = {};
  const scope = globalThis as unknown as Record<string, unknown>;
  const root = new FakeElement("html");
  page.root = root;
  if (on.handheld) root.dataset.defaults = "handheld";
  delete scope.desktop;
  delete scope.megadriveApp;
  if (on.desktop) scope.desktop = { quit: async () => {} };
  if (on.builtIn) scope.megadriveApp = { builtInController: () => true, quitApp: () => {} };
  Object.assign(scope, {
    HTMLInputElement: class {},
    document: {
      documentElement: root,
      body: new FakeElement("body"),
      createElement: (tag: string) => new FakeElement(tag),
      querySelector: () => page.dialogs.at(-1) ?? null,
    },
    matchMedia: (q: string) => ({ matches: q === HAND_SCREEN ? !!on.handScreen : q === "(pointer: coarse)" && !!on.coarse }),
    localStorage: {
      getItem: (k: string) => page.stored[k] ?? null,
      setItem: (k: string, v: string) => {
        page.stored[k] = v;
      },
    },
    location: {
      set href(to: string) {
        page.went = to;
      },
    },
    getComputedStyle: () => ({ fontSize: "19.5px" }),
    requestAnimationFrame: (f: () => void) => page.frames.push(f),
    addEventListener: (name: string, f: Handler) => (page.listeners[name] ??= []).push(f),
    removeEventListener: (name: string, f: Handler) => {
      page.listeners[name] = (page.listeners[name] ?? []).filter((x) => x !== f);
    },
  });
  const pad = () => ({
    index: 0,
    axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: page.buttons.has(i) })),
  });
  Object.defineProperty(globalThis, "navigator", { value: { getGamepads: () => [null, pad()] }, configurable: true });
  return new FakeElement();
}

/** One picture: everything that asked for the next one runs. */
export function frame(n = 1): void {
  while (n--) for (const f of page.frames.splice(0)) f();
}

/** Lets the answers to questions arrive. */
export async function settled(): Promise<void> {
  for (let i = 0; i < 4; i++) await new Promise((done) => setImmediate(done));
  frame();
}

/** Presses and lets go the controller's button of this name (keymap.ts, padButtonLabel). */
export async function press(name: string): Promise<void> {
  const n = Array.from({ length: 17 }, (_, i) => i).find((i) => padButtonLabel(i) === name);
  if (n === undefined) throw new Error(`no controller button is called ${name}`);
  frame();
  page.buttons.add(n);
  frame();
  page.buttons.delete(n);
  await settled();
}

/** Presses a key; in the search box, a key the list leaves alone is typed. */
export async function key(name: string): Promise<void> {
  let taken = false;
  const e = {
    key: name,
    target: page.active,
    preventDefault: () => {
      taken = true;
    },
  };
  for (const f of [...(page.listeners.keydown ?? [])]) f(e);
  const box = page.active;
  if (!taken && box?.tag === "input" && name.length === 1) {
    box.value += name;
    box.fire("input");
  }
  await settled();
}
