// The on-screen buttons of a game that says what its buttons do: the words on them, Mode's own button and where
// it goes. Worked out in numbers with the player's own sizing (filters.ts) for phones, tablets and foldables,
// both ways up. A small stand-in for the page; no browser.

import { test } from "node:test";
import assert from "node:assert/strict";
import { buttonMask } from "../../machine/src/genesis.ts";
import type { GameModule } from "../../machine/src/game.ts";
import { autoZoom, largestZoom, pixelAspect, placePicture, viewSize } from "../filters.ts";
import { STAGE } from "../style.ts";
import { touchControls } from "../touch.ts";

/** A box in the stage's own units: left, top, right, bottom. */
type Box = [number, number, number, number];
const box = ([left, top, right, bottom]: Box) => ({ left, top, right, bottom, width: right - left, height: bottom - top });
const meet = (a: Box, b: Box) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];

class El extends EventTarget {
  hidden = false;
  className = "";
  textContent = "";
  attributes: Record<string, string> = {};
  kids: El[] = [];
  vars: Record<string, string> = {};
  style: Record<string, string> & { setProperty: (k: string, v: string) => void } = Object.assign(Object.create(null), {
    setProperty: (k: string, v: string) => void (this.vars[k] = v),
  });
  classList = {
    add: (name: string) => void (this.className = `${this.className} ${name}`.trim()),
    toggle: (name: string, on: boolean) => {
      const names = this.className.split(" ").filter((n) => n && n !== name);
      this.className = [...names, ...(on ? [name] : [])].join(" ");
    },
  };
  place: Box = [0, 0, 0, 0];
  getAttribute = (name: string) => this.attributes[name] ?? null;
  setAttribute = (name: string, value: string) => void (this.attributes[name] = value);
  append = (el: El) => void this.kids.push(el);
  contains = (el: El) => this.kids.includes(el);
  closest = () => this;
  setPointerCapture() {}
  getBoundingClientRect = () => box(this.place);
  querySelectorAll = () => this.kids.filter((k) => /sfp-tbtn|sfp-tstart/.test(k.className));
  querySelector = (selector: string) => {
    const name = /data-touch="(\w+)"/.exec(selector)![1];
    return (
      this.kids.find((k) => k.attributes["data-touch"] === name && (!selector.startsWith(".sfp-tbtn") || /sfp-tbtn/.test(k.className))) ??
      null
    );
  };
}

const named = {
  id: "named",
  sixButton: true,
  buttonNames: { Y: "Use item", Mode: "Open bag" },
  touchNames: { Mode: "Bag" },
} as unknown as GameModule;
const plain = { id: "plain", sixButton: true } as unknown as GameModule;

/** The page's on-screen buttons over a stage of this size with the picture in the middle of it. */
function screen(game: GameModule, width: number, height: number, picture: { width: number; height: number }, touch = "on") {
  const [touchEl, face, stage, canvas, root] = Array.from({ length: 5 }, () => new El());
  // Every button of the stage's own markup.
  for (const [, cls, name, text] of STAGE.matchAll(/<(?:button|div)[^>]*class="([^"]*)" data-touch="(\w+)"[^>]*>([^<$]*)/g))
    touchEl.kids.push(Object.assign(new El(), { className: cls, textContent: text, attributes: { "data-touch": name } }));
  const markup = touchEl.kids.length;
  stage.place = [0, 0, width, height];
  const [x, y] = [(width - picture.width) / 2, (height - picture.height) / 2];
  canvas.place = [x, y, x + picture.width, y + picture.height];
  Object.assign(globalThis, {
    window: Object.assign(new EventTarget(), { matchMedia: () => ({ matches: true }) }),
    document: { createElement: () => new El() },
  });
  const ui = touchControls({
    game,
    settings: { touch },
    part: (id: string) => (id === "face" ? face : touchEl),
    root,
    stage,
    surface: () => canvas,
    markNow() {},
    openMenu() {},
    toggleQuick() {},
  } as unknown as Parameters<typeof touchControls>[0]);
  ui.place();
  const px = (el: El, key: string) => Number.parseFloat(el.style[key]);
  const cornered = (right: number, bottom: number, w: number, h: number): Box => [
    width - right - w,
    height - bottom - h,
    width - right,
    height - bottom,
  ];
  const button = (name: string) => touchEl.kids.find((k) => k.attributes["data-touch"] === name)!;
  const boxes = (): Record<string, Box> => {
    const s = Number.parseFloat(face.vars["--s"]);
    const start = button("Start");
    const dpad = button("pad");
    const out: Record<string, Box> = {
      pad: cornered(width - px(dpad, "left") - px(dpad, "width"), px(dpad, "bottom"), px(dpad, "width"), px(dpad, "height")),
      Start: cornered((width - px(start, "width")) / 2, px(start, "bottom"), px(start, "width"), px(start, "height")),
      menu: [width - 54, 10, width - 10, 54],
      map: [width - 106, 10, width - 62, 54],
      mark: [width - 114 - 64, 10, width - 114, 54],
      panels: [width - 54, 62, width - 10, 106],
    };
    ["X", "Y", "Z", "A", "B", "C"].forEach((name, i) => {
      const right = px(face, "right") + (2 - (i % 3)) * (s + 8);
      out[name] = cornered(right, px(face, "bottom") + (i < 3 ? s + 8 : 0), s, s);
    });
    const mode = button("Mode");
    if (mode) out.Mode = cornered(px(mode, "right"), px(mode, "bottom"), px(mode, "width"), px(mode, "height"));
    return out;
  };
  return { ui, touchEl, face, button, boxes, markup };
}

test("Mode is on the screen only where the game says what it does, and the words are the game's", () => {
  const picture = { width: 360, height: 252 };
  const other = screen(plain, 360, 640, picture);
  assert.equal(other.touchEl.kids.length, other.markup, "nothing added");
  assert.equal(other.button("Mode"), undefined);
  assert.deepEqual([other.button("Y").textContent, other.button("Y").className], ["Y", "sfp-tbtn sfp-six"]);
  const { button, touchEl, markup, ui } = screen(named, 360, 640, picture);
  assert.equal(touchEl.kids.length, markup + 1);
  assert.deepEqual([button("Mode").textContent, button("Mode").attributes["aria-label"]], ["Bag", "Open bag (Mode)"]);
  assert.deepEqual([button("Y").textContent, button("Y").attributes["aria-label"]], ["Use item", "Use item (Y)"]);
  assert.match(button("Y").className, /sfp-tword/);
  assert.equal(button("X").textContent, "X");
  // A finger on it holds Mode, and Y beside it.
  const at = (type: string, name: string, pointerId: number) => {
    const e = Object.assign(new Event(type), { pointerId, clientX: 0, clientY: 0 });
    Object.defineProperty(e, "target", { value: button(name) });
    touchEl.dispatchEvent(e);
  };
  at("pointerdown", "Mode", 1);
  assert.equal(ui.mask(), buttonMask("Mode"));
  assert.match(button("Mode").className, /sfp-down/);
  at("pointerdown", "Y", 2);
  assert.equal(ui.mask(), buttonMask(["Y", "Mode"]));
  at("pointerup", "Mode", 1);
  assert.equal(ui.mask(), buttonMask("Y"));
  ui.release();
  assert.equal(ui.mask(), 0);
  // It is part of the on-screen buttons, so the same setting hides it.
  assert.equal(screen(named, 360, 640, picture, "off").touchEl.hidden, true);
});

// Usual screens in the page's own units, upright, with real pixels to each: phones, tablets, foldables shut and open.
const SCREENS: [number, number, number][] = [
  [320, 568, 2],
  [360, 640, 3],
  [360, 800, 3],
  [390, 844, 3],
  [412, 915, 2.625],
  [430, 932, 3],
  [600, 960, 1.5],
  [768, 1024, 2],
  [800, 1280, 2],
  [1024, 1366, 2],
  [344, 882, 2.625],
  [540, 720, 2.5],
  [673, 841, 2.625],
  [884, 1104, 2.25],
];

/** The picture in every view, zoom, scaling and pixel shape on a stage, and the status bar's rows wherever this kind of game keeps it. */
function* pictures(width: number, height: number, dpr: number) {
  for (const shape of ["tv", "square"]) {
    const aspect = pixelAspect(shape, 320);
    const [w, h] = [Math.round(width * dpr), Math.round(height * dpr)];
    const most = largestZoom(w, h, 320, 224, aspect);
    for (const view of ["original", "fill"])
      for (let zoom = 0; zoom <= most; zoom++)
        for (const scaling of ["fit", "whole"]) {
          const fillZoom = zoom || autoZoom(w, h, 320, 224, aspect);
          const size = view === "fill" ? viewSize(w, h, fillZoom, aspect) : { width: 320, height: 224 };
          const [srcWidth, srcHeight] = [Math.max(320, size.width), Math.max(224, size.height)];
          const placed = placePicture({
            stageWidth: width,
            stageHeight: height,
            srcWidth,
            srcHeight,
            dpr,
            scaling,
            chosenZoom: view === "fill" ? fillZoom : zoom,
            pixelAspect: aspect,
          });
          const row = placed.cssHeight / srcHeight;
          const top = (height - placed.cssHeight) / 2;
          const across = (width - placed.cssWidth) / 2;
          // At the picture's top edge, or where the console draws it with more of the level above.
          const bars = [0, (srcHeight - 224) >> 1].map((from): Box => [across, top + from * row, width - across, top + (from + 48) * row]);
          yield { name: `${shape} ${view} ${zoom} ${scaling}`, picture: { width: placed.cssWidth, height: placed.cssHeight }, bars };
        }
  }
}

test("Mode's button is a thumb's size, inside the screen, and covers no other button and no status bar", () => {
  let checked = 0;
  for (const [short, long, dpr] of SCREENS)
    for (const [width, height] of [
      [short, long],
      [long, short],
    ])
      for (const { name, picture, bars } of pictures(width, height, dpr)) {
        const where = `${width} x ${height}, ${name}`;
        const all = screen(named, width, height, picture).boxes();
        const { Mode, ...others } = all;
        assert.ok(Mode[2] - Mode[0] >= 44 && Mode[3] - Mode[1] >= 44, `${where}: size ${Mode}`);
        assert.ok(Mode[0] >= 8 && Mode[1] >= 8 && Mode[2] <= width - 8 && Mode[3] <= height - 8, `${where}: inside ${Mode}`);
        for (const [other, place] of Object.entries(others)) assert.ok(!meet(Mode, place), `${where}: over ${other} ${place}, ${Mode}`);
        for (const bar of bars) assert.ok(!meet(Mode, bar), `${where}: over the status bar ${bar}, ${Mode}`);
        // The other buttons are where they are in a game that names nothing.
        assert.deepEqual(others, screen(plain, width, height, picture).boxes(), where);
        checked++;
      }
  assert.ok(checked > 300, `${checked}`);
});
