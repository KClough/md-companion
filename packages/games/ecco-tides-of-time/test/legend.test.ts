// Ecco: The Tides of Time's Map panel: every kind of mark on the map has words. On a stand-in page,
// no game file: the key (what each mark on the map now is), and the panel on the handheld's lower
// screen, where it stands beside the map. The map's size in every place: test/keysize.test.ts.

import { test } from "node:test";
import assert from "node:assert/strict";
import type { PanelSize } from "../../../companion-kit/src/pagepanels.ts";
import type { EccoMapView } from "../../shared/eccomap.ts";
import { eccoPagePanels } from "../../shared/eccomappanel.ts";
import { TIDES_MAP } from "../map.ts";
import { NOTE_AIR, NOTE_BARRIER, NOTE_MARKS, NOTE_PLAIN, NOTE_SEEN, legendFor, noteFor } from "../companion/guide.ts";
import type { GlyphMark, GuideView, TidesViews } from "../companion/guide.ts";
import { tidesMap } from "../companion/mappanel.ts";
import { Part, TOOLS, withPage } from "./standin.ts";

const mark = (id: number, kind: GlyphMark["kind"], more: Partial<GlyphMark> = {}): GlyphMark => ({
  id,
  kind,
  x: 100 + id * 40,
  y: 100,
  open: false,
  seen: false,
  met: false,
  ...more,
});
const GUIDE: GuideView = { key: "L", marks: [], keyHeld: false, lastAir: null, pin: null, at: { x: 256, y: 128 }, clues: [] };
const kinds = (g: GuideView, air = 1, mode: "met" | "all" | "off" = "met") =>
  legendFor(g, air, mode, noteFor(g, air, mode, NOTE_PLAIN), NOTE_PLAIN).map((e) => e.kind);

test("the key names every kind of mark that is on the map now, and nothing that is not", () => {
  // Nothing marked: the line says arrow and box, and the key is empty.
  assert.deepEqual(kinds(GUIDE), []);
  assert.deepEqual(kinds({ ...GUIDE, pin: { x: 1, y: 1 } }), ["pin"]);
  // A glyph only seen: the line says what a diamond is; the key need not say it twice.
  const seen = { ...GUIDE, marks: [mark(9, "key", { seen: true })] };
  assert.equal(noteFor(seen, 1, "met", NOTE_PLAIN), NOTE_SEEN);
  assert.deepEqual(kinds(seen), ["ecco"]);
  // A shut barrier beside a seen glyph, a key glyph, a clue, the player's mark and, with air under half, the ring:
  // the line speaks of the barrier, and the key has words for all the rest.
  const full: GuideView = {
    ...GUIDE,
    marks: [mark(7, "barrier", { seen: true, met: true }), mark(8, "barrier", { seen: true }), mark(9, "key", { seen: true, met: true })],
    lastAir: { x: 40, y: 24 },
    pin: { x: 480, y: 200 },
    clues: [{ n: 6, x: 1, y: 2, pages: ["ONE LINE OF OUR OWN"] }],
  };
  assert.equal(noteFor(full, 0.4, "met", NOTE_PLAIN), NOTE_BARRIER);
  assert.deepEqual(kinds(full, 0.4), ["seen", "key", "clue", "breath", "pin", "ecco"]);
  assert.deepEqual(kinds(full, 0.6), ["seen", "key", "clue", "pin", "ecco"], "no ring is drawn while air is over half");
  // Air under a quarter: the line speaks of the ring, so the key has the barrier instead.
  assert.equal(noteFor(full, 0.2, "met", NOTE_PLAIN), NOTE_AIR);
  assert.deepEqual(kinds(full, 0.2), ["seen", "barrier", "key", "clue", "pin", "ecco"]);
  // An opened barrier and a key glyph: the line names yellow and green.
  const opened = {
    ...GUIDE,
    marks: [mark(7, "barrier", { seen: true, met: true, open: true }), mark(9, "key", { seen: true, met: true })],
  };
  assert.equal(noteFor(opened, 1, "met", NOTE_PLAIN), NOTE_MARKS);
  assert.deepEqual(kinds(opened), ["ecco"]);
  // Every glyph: each is shown as what it is. Off: no key at all.
  assert.deepEqual(kinds({ ...GUIDE, marks: [mark(8, "barrier"), mark(9, "key")] }, 1, "all"), ["key", "ecco"]);
  assert.deepEqual(kinds(full, 0.2, "off"), []);
  // Each entry has plain words.
  const words = Object.fromEntries(legendFor(full, 0.4, "met", "", NOTE_PLAIN).map((e) => [e.kind, e.label]));
  assert.deepEqual(words, {
    seen: "Glyph seen",
    barrier: "Barrier glyph",
    key: "Key glyph",
    clue: "Clue heard",
    breath: "Last breath",
    pin: "Your mark",
    ecco: NOTE_PLAIN,
  });
  assert.equal(legendFor(opened, 1, "met", "", NOTE_PLAIN).find((e) => e.kind === "opened")!.label, "Opened barrier");
});

/** A level 96 squares by 92, as wide as it is high: on a wide panel there is room at its sides. */
const TALL: EccoMapView = {
  on: true,
  levelWidth: 96 * 32,
  levelHeight: 92 * 32,
  width: 96,
  height: 92,
  square: 32,
  colours: "135".repeat(96 * 92),
  at: { x: 576, y: 320, angle: 0 },
  screen: { x: 416, y: 208, width: 320, height: 224 },
} as EccoMapView;
const FULL: GuideView = {
  ...GUIDE,
  marks: [mark(7, "barrier", { seen: true, met: true }), mark(9, "key", { seen: true })],
  lastAir: { x: 400, y: 240 },
  pin: { x: 480, y: 200 },
};
const views = (map: EccoMapView, guide: GuideView, air = 1): TidesViews => ({
  map,
  status: { level: 9, name: "Two Tides", air, health: 1 },
  guide,
});
const shared = eccoPagePanels(TIDES_MAP).panels[0];
const picture = (root: Part) => root.querySelector("canvas")!.calls.find((c) => c[0] === "drawImage");
const canvasSize = (root: Part) => [root.querySelector("canvas")!.width, root.querySelector("canvas")!.height];

test("on the handheld's lower screen the map with marks is as large as the map without: the key and the button stand beside it", () => {
  // The lower screen's panel: 1254 by 858 pixels at 8.2 pixels a layout unit.
  const lower: PanelSize = { width: 1254, height: 858, mm: 8.2 };
  const v = views(TALL, FULL, 0.4);
  const off = new Part();
  withPage("off", () => tidesMap.draw(off as unknown as HTMLElement, v, lower, TOOLS));
  const plain = new Part();
  withPage("off", () => shared.draw(plain as unknown as HTMLElement, v.map, lower, TOOLS));
  assert.deepEqual(picture(off), picture(plain));
  withPage(null, () => {
    const root = new Part();
    tidesMap.draw(root as unknown as HTMLElement, v, lower, TOOLS);
    assert.deepEqual(canvasSize(root), canvasSize(off), "the same canvas");
    assert.deepEqual(picture(root), picture(off), "the same picture in the same place");
    const box = root.children[0];
    assert.equal(box.className, "eccomap tides beside");
    // The key and the button are in the room at the map's left, clear of the picture.
    const side = root.querySelector(".side")!;
    const left = Number(picture(root)![6]);
    assert.ok(left > 150, `room at the map's side: ${left}`);
    assert.ok(
      parseFloat(side.style.width) > 100 && parseFloat(side.style.width) < left,
      `the side column is ${side.style.width} of ${left}`,
    );
    assert.ok(side.querySelector("button"));
    assert.deepEqual(
      root.querySelector(".key")!.children.map((e) => e.children.at(-1)!.textContent),
      ["Glyph seen", "Last breath", "Your mark", NOTE_PLAIN],
    );
    assert.equal(root.querySelector(".note")!.textContent, NOTE_BARRIER);
  });
});

test("in a narrow column the line and a Key button stand under the map, and the key waits behind it", () => {
  const narrow: PanelSize = { width: 420, height: 520, mm: 8 };
  withPage(null, () => {
    const root = new Part();
    tidesMap.draw(root as unknown as HTMLElement, views(TALL, FULL, 0.4), narrow, TOOLS);
    assert.equal(root.children[0].className, "eccomap tides");
    const foot = root.querySelector(".foot")!;
    assert.equal(foot.querySelector(".note")!.textContent, NOTE_BARRIER);
    assert.equal(foot.querySelector(".keyb")!.hidden, false);
    // The key has every kind on the map, the barrier the line speaks of included, and the arrow and the box.
    const key = root.querySelector(".key")!;
    assert.equal(key.children.length, 5);
    assert.equal(key.hidden, true);
    // With nothing marked it still says what the arrow and the box are.
    const bare = new Part();
    tidesMap.draw(bare as unknown as HTMLElement, views(TALL, GUIDE), narrow, TOOLS);
    assert.deepEqual(
      bare.querySelector(".key")!.children.map((e) => e.children.at(-1)!.textContent),
      [NOTE_PLAIN],
    );
  });
});
