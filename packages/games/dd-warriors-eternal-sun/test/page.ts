// A stand-in page for testing the Map panel's own drawing and pointer handling in Node: elements
// that keep their children and listeners, and canvases whose drawing does nothing. Importing it puts
// `document` and `localStorage` in place. Not a browser, and not a test file itself.

type Listener = (event: Record<string, unknown>) => void;

/** Set true to make every canvas of more than four million pixels refuse to draw, as a device short of memory does. */
export const page = { bigCanvasFails: false };

export class Stub {
  readonly tag: string;
  children: (Stub | string)[] = [];
  parent: Stub | null = null;
  style: Record<string, string> = {};
  dataset: Record<string, string> = {};
  className = "";
  type = "";
  value = "";
  checked = false;
  disabled = false;
  hidden = false;
  scrollTop = 0;
  width = 300;
  height = 150;
  private own = "";
  private readonly attrs: Record<string, string> = {};
  private readonly listeners = new Map<string, Listener[]>();

  constructor(tag: string) {
    this.tag = tag;
  }
  get textContent(): string {
    return this.own + this.children.map((c) => (typeof c === "string" ? c : c.textContent)).join(" ");
  }
  set textContent(text: string) {
    this.children = [];
    this.own = text;
  }
  append(...nodes: (Stub | string)[]): void {
    for (const n of nodes) {
      if (typeof n !== "string") {
        if (n.parent) n.parent.children = n.parent.children.filter((c) => c !== n);
        n.parent = this;
      }
      this.children.push(n);
    }
  }
  replaceChildren(...nodes: (Stub | string)[]): void {
    this.children = [];
    this.own = "";
    this.append(...nodes);
  }
  setAttribute(name: string, value: string): void {
    this.attrs[name] = value;
  }
  getAttribute(name: string): string | null {
    return this.attrs[name] ?? null;
  }
  addEventListener(type: string, listener: Listener): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }
  /** Calls every listener of `type`. */
  fire(type: string, event: Record<string, unknown> = {}): void {
    for (const l of this.listeners.get(type) ?? []) l({ preventDefault() {}, ...event });
  }
  /** Every element below this one, in order. */
  all(): Stub[] {
    return this.children.flatMap((c) => (typeof c === "string" ? [] : [c, ...c.all()]));
  }
  contains(other: Stub | null): boolean {
    return !!other && (other === this || this.all().includes(other));
  }
  /** By tag ("canvas"), by class (".name") or by key (`[data-k="name"]`). */
  querySelector(selector: string): Stub | null {
    const key = /^\[data-k="(.+)"\]$/.exec(selector)?.[1];
    return (
      this.all().find((e) =>
        key !== undefined
          ? e.dataset.k === key
          : selector.startsWith(".")
            ? e.className.split(" ").includes(selector.slice(1))
            : e.tag === selector,
      ) ?? null
    );
  }
  focus(): void {}
  setPointerCapture(): void {}
  getBoundingClientRect() {
    return {
      left: 0,
      top: 0,
      width: Number.parseFloat(this.style.width) || this.width,
      height: Number.parseFloat(this.style.height) || this.height,
    };
  }
  /** A 2D context whose every method does nothing, or null for a big canvas when the page says so. */
  getContext(): unknown {
    if (page.bigCanvasFails && this.width * this.height > 4_000_000) return null;
    const own: Record<string | symbol, unknown> = {
      canvas: this,
      createImageData: (w: number, h: number) => new ImageDataStub(w, h),
    };
    return new Proxy(own, {
      get: (target, name) => (name in target ? target[name] : () => {}),
      set: (target, name, value) => {
        target[name] = value;
        return true;
      },
    });
  }
}

class ImageDataStub {
  readonly data: Uint8ClampedArray;
  readonly width: number;
  readonly height: number;
  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.data = new Uint8ClampedArray(width * height * 4);
  }
}

const kept = new Map<string, string>();
Object.assign(globalThis, {
  document: { createElement: (tag: string) => new Stub(tag), activeElement: null },
  ImageData: ImageDataStub,
  localStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) },
});
