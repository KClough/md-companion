// A stand-in for the browser's elements, for tests of what the panels draw: only what they use.

/** A stand-in for an element: only what the panels use. */
export class Part {
  tag: string;
  className = "";
  text = "";
  children: Part[] = [];
  style: Record<string, string> = {};
  dataset: Record<string, string> = {};
  hidden = false;
  disabled = false;
  type = "";
  width = 0;
  height = 0;
  drawn: { x: number; y: number; width: number; height: number; data: Uint8ClampedArray }[] = [];
  private listeners: (() => void)[] = [];
  classList = {
    contains: (name: string) => this.className.split(" ").includes(name),
    toggle: (name: string, on: boolean) => {
      const names = new Set(this.className.split(" ").filter(Boolean));
      if (on) names.add(name);
      else names.delete(name);
      this.className = [...names].join(" ");
    },
  };

  constructor(tag: string) {
    this.tag = tag;
  }
  set textContent(text: string) {
    this.text = text;
  }
  get textContent(): string {
    return [this.text, ...this.children.map((c) => c.textContent)].filter(Boolean).join(" | ");
  }
  append(...parts: Part[]) {
    this.children.push(...parts);
  }
  replaceChildren(...parts: Part[]) {
    this.children = parts;
  }
  addEventListener(_kind: string, listener: () => void) {
    this.listeners.push(listener);
  }
  click() {
    if (!this.disabled) for (const listener of this.listeners) listener();
  }
  getContext() {
    return {
      putImageData: (image: { width: number; height: number; data: Uint8ClampedArray }, x: number, y: number) =>
        this.drawn.push({ x, y, width: image.width, height: image.height, data: image.data }),
    };
  }
  private is(selector: string): boolean {
    if (!selector.startsWith(".")) return this.tag === selector;
    const names = this.className.split(" ");
    return selector
      .slice(1)
      .split(".")
      .every((name) => names.includes(name));
  }
  all(selector: string): Part[] {
    return this.children.flatMap((c) => [...(c.is(selector) ? [c] : []), ...c.all(selector)]);
  }
  querySelectorAll(selector: string): Part[] {
    return this.all(selector);
  }
  querySelector(selector: string): Part | null {
    return this.all(selector)[0] ?? null;
  }
}

export function standIn(t: { after(fn: () => void): void }): void {
  const page = globalThis as { document?: unknown; ImageData?: unknown };
  const had = { document: page.document, ImageData: page.ImageData };
  page.document = { createElement: (tag: string) => new Part(tag) };
  page.ImageData = class {
    data: Uint8ClampedArray;
    width: number;
    height: number;
    constructor(data: Uint8ClampedArray, width: number, height: number) {
      this.data = data;
      this.width = width;
      this.height = height;
    }
  };
  t.after(() => Object.assign(page, had));
}
