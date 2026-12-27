// A stand-in page for drawing this game's panels in Node: elements that keep their children and
// every drawing call a canvas was asked for, and the chosen "Map marks". For tests only.

import type { PanelSize, PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import { MARKS_DISPLAY } from "../companion/mappanel.ts";

export type Call = [string, ...unknown[]];

/** A stand-in element: enough for the two map panels, with its drawing calls kept. */
export class Part {
  tag = "";
  className = "";
  textContent = "";
  hidden = false;
  type = "";
  width = 0;
  height = 0;
  offsetHeight = 0;
  dataset: Record<string, string> = {};
  style: Record<string, string> = {};
  children: Part[] = [];
  parentElement: Part | null = null;
  onclick: (() => void) | null = null;
  calls: Call[] = [];
  private ctx: unknown = null;
  append(...parts: Part[]) {
    for (const p of parts) {
      p.parentElement = this;
      this.children.push(p);
    }
  }
  replaceChildren(...parts: Part[]) {
    for (const c of this.children) c.parentElement = null;
    this.children = [];
    this.append(...parts);
  }
  classList = {
    toggle: (name: string, on: boolean) => {
      const names = this.className.split(" ").filter((n) => n && n !== name);
      this.className = (on ? [...names, name] : names).join(" ");
    },
  };
  setAttribute() {}
  addEventListener() {}
  getBoundingClientRect() {
    return { left: 0, top: 0, width: this.width, height: this.height };
  }
  private all(): Part[] {
    return this.children.flatMap((c) => [c, ...c.all()]);
  }
  querySelector(what: string): Part | null {
    return this.all().find((p) => (what.startsWith(".") ? p.className.split(" ").includes(what.slice(1)) : p.tag === what)) ?? null;
  }
  getContext() {
    this.ctx ??= new Proxy(
      {},
      {
        get: (_, name) => {
          if (name === "createImageData")
            return (w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) });
          return (...args: unknown[]) => {
            this.calls.push([
              String(name),
              ...args.map((a) => (a instanceof Part ? `<${a.tag} ${a.width}x${a.height}>` : typeof a === "object" && a ? "<object>" : a)),
            ]);
          };
        },
        set: (_, name, value) => {
          this.calls.push([`${String(name)}=`, value]);
          return true;
        },
      },
    );
    return this.ctx;
  }
  /** The tree below this part, with what each canvas was asked to draw. */
  tree(): unknown {
    return {
      tag: this.tag,
      className: this.className,
      text: this.children.length ? "" : this.textContent,
      hidden: this.hidden,
      size: [this.width, this.height],
      style: this.style,
      calls: this.calls,
      children: this.children.map((c) => c.tree()),
    };
  }
}

export const TOOLS = { act() {}, redraw() {}, show() {} } as unknown as PanelTools;
export const SIZE: PanelSize = { width: 640, height: 480, mm: 8 };

/** Runs `body` with the stand-in page and the chosen "Map marks". */
export function withPage(marks: string | null, body: () => void): void {
  const g = globalThis as Record<string, unknown>;
  const had = { document: g.document, localStorage: g.localStorage };
  g.document = { createElement: (tag: string) => Object.assign(new Part(), { tag }) };
  g.localStorage = { getItem: (k: string) => (k === `sfp.${MARKS_DISPLAY.key}` ? marks : null), setItem() {} };
  try {
    body();
  } finally {
    g.document = had.document;
    g.localStorage = had.localStorage;
  }
}
