// Ecco: The Tides of Time's Map panel: the marks and their key never cost the map any size. In
// every place the panels can stand (the PC's columns, the box over the game, the full layer on one
// screen, the handheld's lower screen), with levels of every shape and every kind of mark at once,
// the map is drawn exactly as large as with Map marks Off, with the key shut and open. And the
// words fit: worked out from the widths of the game's own letters, since no page is drawn here.
// On a stand-in page, no game file.

import { test } from "node:test";
import assert from "node:assert/strict";
import type { PanelSize } from "../../../companion-kit/src/pagepanels.ts";
import type { EccoMapView } from "../../shared/eccomap.ts";
import { styleScales } from "../../shared/panelstyle.ts";
import { layoutRects } from "../../../player/layouts.ts";
import { layerBox, tabLayout } from "../../../standalone/overlayer.ts";
import { panelUiMm, screenMm, surfaceSize } from "../../../standalone/panelpage.ts";
import { TIDES_PANEL_TEXT } from "../companion/panelstyle.ts";
import { NOTE_AIR, NOTE_BARRIER, NOTE_CLUE, NOTE_KEY, NOTE_MARKS, NOTE_PLAIN, NOTE_SEEN } from "../companion/guide.ts";
import type { GlyphMark, GuideView, TidesViews } from "../companion/guide.ts";
import { KEY_LABEL, PIN_LABEL, UNPIN_LABEL, tidesMap } from "../companion/mappanel.ts";
import { Part, TOOLS, withPage } from "./standin.ts";

/** The panel page's margin and tab row, in layout units (standalone/panelpage.ts). */
const MARGIN = 1.6;
const TABS = 9.5;

/** What a panel is given in a place `w` by `h` with `mm` CSS pixels a unit, in the Game theme (its frame takes the edge). */
function inner(w: number, h: number, mm: number, tabs: boolean): PanelSize {
  const extra = Math.max(0, 8 * styleScales(mm, 1, TIDES_PANEL_TEXT).head - MARGIN * mm);
  return { width: w - 2 * MARGIN * mm - 2 * extra, height: h - 2 * MARGIN * mm - (tabs ? TABS * mm : 0) - 2 * extra, mm };
}

const PLACES: [string, PanelSize][] = [];
for (const letters of ["small", "normal", "large"] as const)
  for (const [w, h] of [
    [1366, 768],
    [1920, 1080],
    [2560, 1440],
    [3840, 2160],
  ])
    for (const id of ["quarter", "third"] as const)
      layoutRects(id, w, h).places.forEach((p) => {
        PLACES.push([
          `${id} ${p.role}, ${w}x${h}, ${letters} letters`,
          inner(p.w, p.h, panelUiMm(screenMm(letters, 1)), p.role === "tabs"),
        ]);
      });
for (const [name, w, h] of [
  ["a monitor", 1920, 1080],
  ["a handheld with one screen of 1920 by 1080", 1920, 1080],
  ["a handheld of 1280 by 800", 1280, 800],
] as const) {
  const box = tabLayout({ width: w, height: h, dpr: 1, touch: name !== "a monitor", count: 3, picture: null })!.box;
  PLACES.push([`the box over the game on ${name}`, inner(box.width, box.height, panelUiMm(box.mm), false)]);
  const layer = layerBox(w, h);
  PLACES.push([`the full layer on ${name}`, inner(layer.width, layer.height, panelUiMm(layer.mm), true)]);
}
const duo = surfaceSize(new URLSearchParams("panel=1&size=1280x960&mm=14.02"), { width: 0, height: 0 }, 1);
const LOWER = inner(duo.width, duo.height, panelUiMm(duo.mm), true);
PLACES.push(["the handheld's lower screen", LOWER]);

const level = (width: number, height: number): EccoMapView =>
  ({
    on: true,
    levelWidth: width * 32,
    levelHeight: height * 32,
    width,
    height,
    square: 32,
    colours: "135".repeat(width * height),
    at: { x: 576, y: 320, angle: 0 },
    screen: { x: 416, y: 208, width: 320, height: 224 },
  }) as EccoMapView;
const LEVELS = [level(96, 92), level(200, 40), level(40, 200), level(128, 96)];

const mark = (id: number, kind: GlyphMark["kind"], more: Partial<GlyphMark> = {}): GlyphMark => ({
  id,
  kind,
  x: 100 + id * 40,
  y: 100,
  open: false,
  seen: true,
  met: false,
  ...more,
});
const NONE: GuideView = { key: "L", marks: [], keyHeld: false, lastAir: null, pin: null, at: { x: 256, y: 128 }, clues: [] };
/** Every kind of mark at once. */
const ALL: GuideView = {
  ...NONE,
  marks: [
    mark(5, "barrier"),
    mark(6, "barrier", { met: true }),
    mark(7, "barrier", { met: true, open: true }),
    mark(9, "key", { met: true }),
  ],
  lastAir: { x: 400, y: 240 },
  pin: { x: 480, y: 200 },
  clues: [{ n: 6, x: 1, y: 2, pages: ["ONE LINE OF OUR OWN"] }],
};
const STATES: [string, GuideView, number][] = [
  ["nothing marked", NONE, 1],
  ["one glyph seen", { ...NONE, marks: [mark(5, "barrier")] }, 1],
  ["every kind, air under half", ALL, 0.4],
  ["every kind, air under a quarter", ALL, 0.2],
  ["a key song held", { ...ALL, keyHeld: true }, 1],
];

const views = (map: EccoMapView, guide: GuideView, air: number): TidesViews => ({
  map,
  status: { level: 9, name: "Two Tides", air, health: 1 },
  guide,
});
const draw = (root: Part, v: TidesViews, size: PanelSize) => tidesMap.draw(root as unknown as HTMLElement, v, size, TOOLS);
const pictureOf = (root: Part) => {
  const c = root.querySelector("canvas")!;
  return [c.width, c.height, ...c.calls.filter((x) => x[0] === "drawImage").at(-1)!];
};

/** Game pixels a letter of the game's font takes, its gap included: none is wider than 7. */
const NARROW: Record<string, number> = { " ": 4, ".": 3, ":": 3, I: 3, E: 6, L: 6, V: 6, Y: 6 };
const wide = (text: string, k: number) => [...text.toUpperCase()].reduce((w, c) => w + (NARROW[c] ?? 7) * k, 0);
/** Lines `text` takes in `room`, broken at spaces; no word may be wider than the room. */
function lines(text: string, room: number, k: number): number {
  let n = 1;
  let line = "";
  for (const word of text.split(" ")) {
    assert.ok(wide(word, k) <= room, `"${word}" is ${wide(word, k)} wide in ${room}`);
    const more = line ? `${line} ${word}` : word;
    if (wide(more, k) > room) {
      n++;
      line = word;
    } else line = more;
  }
  return n;
}
const LINE = 1.25;
/** The key's own height at `room` wide, in small print. */
function keyHeight(root: Part, room: number, mm: number, k: number): number {
  const rows = root.querySelector(".key")!.children;
  const sign = 0.62 * 10 * k + mm;
  return rows.reduce(
    (h, row) => h + lines(row.children.at(-1)!.textContent, room - (row.children.length > 1 ? sign : 0), k) * 10 * k * LINE,
    (rows.length - 1) * 0.5 * mm,
  );
}

test("the map is as large as with Map marks Off in every place, for every level shape and every mark, with the key shut and open", () => {
  let looked = 0;
  for (const [place, size] of PLACES)
    for (const map of LEVELS) {
      const off = new Part();
      withPage("off", () => draw(off, views(map, NONE, 1), size));
      for (const [state, guide, air] of STATES)
        withPage("met", () => {
          const root = new Part();
          const what = `${place}, level ${map.width}x${map.height}, ${state}`;
          draw(root, views(map, guide, air), size);
          // A browser would now know the heights of what stands round the map: they change nothing either.
          for (const c of [".foot", ".key", ".side"]) root.querySelector(c)!.offsetHeight = 400;
          draw(root, views(map, { ...guide, at: { x: 257, y: 128 } }, air), size);
          assert.deepEqual(pictureOf(root), pictureOf(off), what);
          const beside = root.children[0].className.includes("beside");
          const toggle = root.querySelector(".keyb")!;
          assert.equal(toggle.hidden, beside, what);
          if (!beside) {
            assert.equal(root.querySelector(".key")!.hidden, true, `${what}: the key is shut until it is asked for`);
            toggle.onclick!();
            draw(root, views(map, guide, air), size);
            assert.equal(root.querySelector(".key")!.hidden, false, what);
            assert.equal(root.querySelector(".side")!.hidden, false, what);
            assert.deepEqual(pictureOf(root), pictureOf(off), `${what}, key open`);
            toggle.onclick!();
          }
          looked++;
        });
    }
  assert.ok(looked > 400, `${looked} looked at`);
});

test("the key opens over the map with every kind that is on it, and the mark's button; pressed again it is gone", () => {
  const [, size] = PLACES.find(([name]) => name === "quarter pinned, 1920x1080, small letters")!;
  withPage(null, () => {
    const root = new Part();
    const v = views(LEVELS[0], ALL, 0.4);
    draw(root, v, size);
    assert.equal(root.querySelector(".side")!.hidden, true, "nothing lies over the map");
    const toggle = root.querySelector(".keyb")!;
    assert.equal(toggle.textContent, KEY_LABEL);
    toggle.onclick!();
    draw(root, v, size);
    assert.equal(root.children[0].className, "eccomap tides open");
    assert.deepEqual(
      root.querySelector(".key")!.children.map((e) => e.children.at(-1)!.textContent),
      ["Glyph seen", "Barrier glyph", "Key glyph", "Opened barrier", "Clue heard", "Last breath", "Your mark", NOTE_PLAIN],
      "the line under the map says one of them too, but the key names them all",
    );
    assert.equal(root.querySelector(".mark")!.textContent, UNPIN_LABEL);
    toggle.onclick!();
    draw(root, v, size);
    assert.equal(root.children[0].className, "eccomap tides");
    assert.equal(root.querySelector(".side")!.hidden, true);
  });
});

test("the key and the button stand beside a level as wide as high on the lower screen, in the box over the game and in the full layer", () => {
  const wideOnes = PLACES.filter(([name]) => !/letters/.test(name));
  assert.equal(wideOnes.length, 7);
  for (const [place, size] of wideOnes)
    withPage(null, () => {
      const root = new Part();
      draw(root, views(LEVELS[0], ALL, 0.4), size);
      assert.equal(root.children[0].className, "eccomap tides beside", place);
      assert.equal(root.querySelector(".side")!.hidden || root.querySelector(".key")!.hidden, false, place);
    });
});

test("where a wide level leaves room under its picture the mark's button stands there without a press", () => {
  withPage(null, () => {
    const root = new Part();
    draw(root, views(LEVELS[1], ALL, 1), LOWER);
    assert.equal(root.children[0].className, "eccomap tides");
    assert.equal(root.querySelector(".side")!.hidden, false);
    assert.equal(root.querySelector(".key")!.hidden, true);
  });
});

test("the words fit in the game's letters: the line, the open key and the key beside the map", (t) => {
  let [least, cut] = [Number.POSITIVE_INFINITY, 0];
  const scrolls = new Set<string>();
  for (const [place, size] of PLACES) {
    const { mm } = size;
    const s = styleScales(mm, 1, TIDES_PANEL_TEXT);
    const mapHeight = size.height - 7 * mm;
    // The line beside the Key button: whole in every place but the narrow ones with larger letters or
    // on a small window, where it ends in dots and the open key has the words.
    const room = size.width - (wide(KEY_LABEL, s.small) + 3 * mm + 4) - 2 * mm;
    const longest = Math.max(
      ...[NOTE_PLAIN, NOTE_AIR, NOTE_KEY, NOTE_BARRIER, NOTE_MARKS, NOTE_SEEN, NOTE_CLUE].map((n) => wide(n, s.small)),
    );
    if (longest > room) {
      cut++;
      assert.ok(/(normal|large) letters|1366x768/.test(place), place);
    }
    withPage(null, () => {
      for (const map of LEVELS) {
        const root = new Part();
        draw(root, views(map, ALL, 0.4), size);
        const button = Math.max(9 * mm, lines(PIN_LABEL, size.width, s.body) * 10 * s.body * LINE + 4);
        if (root.children[0].className.includes("beside")) {
          // Never cut: the key and the button in the room at the map's left.
          const side = Number.parseFloat(root.querySelector(".side")!.style.width);
          const label = lines(UNPIN_LABEL, side - 2 * mm - 4, s.body) * 10 * s.body * LINE + 2 * mm + 4;
          const left = mapHeight - Math.max(10 * mm, label) - 2 * mm - keyHeight(root, side, mm, s.small);
          assert.ok(left >= 0, `${place}, level ${map.width}x${map.height}: the key beside the map is ${-left} too tall`);
          least = Math.min(least, left);
        } else {
          // Open over the map: no taller than the map. In a PC column with larger letters, or in a small window,
          // seven kinds at once may be: there the key scrolls and the button stays (the style's flex and overflow).
          const toggle = root.querySelector(".keyb")!;
          toggle.onclick!();
          draw(root, views(map, ALL, 0.4), size);
          const tall = keyHeight(root, size.width - 2 * mm - 4, mm, s.small) + button + 3 * mm + 4;
          toggle.onclick!();
          if (tall <= mapHeight) continue;
          scrolls.add(place);
          assert.ok(/(normal|large) letters|1366x768/.test(place), `${place}: the open key is ${tall} of ${mapHeight}`);
        }
      }
    });
  }
  t.diagnostic(
    `least room left under the key beside the map: ${Math.round(least)} pixels; places where the longest line is cut: ${cut} of ${PLACES.length}; where the open key scrolls: ${[...scrolls].join("; ")}`,
  );
});
