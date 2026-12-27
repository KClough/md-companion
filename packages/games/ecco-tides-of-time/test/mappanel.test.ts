// Ecco: The Tides of Time's Map panel, drawn in Node on a stand-in page that records every element
// and every drawing call: with "Map marks" Off the panel is the shared Ecco map call for call, and
// with marks on only what Ecco has met is drawn, as places with nothing drawn between them.

import { test } from "node:test";
import assert from "node:assert/strict";
import type { PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import type { EccoMapView } from "../../shared/eccomap.ts";
import { MAP_OFF } from "../../shared/eccomap.ts";
import { MAP_NOTE, NO_MAP, eccoPagePanels } from "../../shared/eccomappanel.ts";
import { TIDES_MAP } from "../map.ts";
import { NOTE_AIR, NOTE_BARRIER, NOTE_KEY } from "../companion/guide.ts";
import type { GlyphMark, GuideView, TidesViews } from "../companion/guide.ts";
import { PIN_LABEL, UNPIN_LABEL, tidesMap } from "../companion/mappanel.ts";
import { Part, SIZE, TOOLS, withPage } from "./standin.ts";
import type { Call } from "./standin.ts";

/** A level of 512 by 256 pixels in squares of 8, Ecco in the middle, the console's picture round him. */
const MAP: EccoMapView = {
  ...MAP_OFF,
  on: true,
  levelWidth: 512,
  levelHeight: 256,
  width: 64,
  height: 32,
  square: 8,
  colours: "135".repeat(64 * 32),
  at: { x: 256, y: 128, angle: 0 },
  screen: { x: 96, y: 16, width: 320, height: 224 },
};
const mark = (id: number, kind: GlyphMark["kind"], x: number, y: number, more: Partial<GlyphMark> = {}): GlyphMark => ({
  id,
  kind,
  x,
  y,
  open: false,
  seen: false,
  met: false,
  ...more,
});
const GUIDE: GuideView = {
  key: "L",
  marks: [mark(7, "barrier", 192, 112, { seen: true, met: true }), mark(8, "barrier", 400, 40), mark(9, "key", 96, 200, { seen: true })],
  keyHeld: false,
  lastAir: { x: 40, y: 24 },
  pin: { x: 480, y: 200 },
  at: { x: 256, y: 128 },
  clues: [],
};
const views = (map: EccoMapView, guide: GuideView, air = 1): TidesViews => ({
  map,
  status: map.on ? { level: 9, name: "Two Tides", air, health: 1 } : null,
  guide,
});

const draw = (root: Part, v: TidesViews) => tidesMap.draw(root as unknown as HTMLElement, v, SIZE, TOOLS);
const shared = eccoPagePanels(TIDES_MAP).panels[0];
const canvasCalls = (root: Part): Call[] => root.querySelector("canvas")!.calls;
/** The first point of every outline drawn (a diamond starts at its top). */
const starts = (calls: Call[]): string[] => {
  const out: string[] = [];
  calls.forEach((c, i) => {
    if (c[0] === "moveTo" && calls[i - 1]?.[0] === "beginPath") out.push(`${c[1]},${c[2]}`);
  });
  return out;
};
/** The shared map canvas clears to this before the picture. */
const BACK = "#0b0d12";
const colours = (calls: Call[]): string[] =>
  [...new Set(calls.filter((c) => c[0] === "strokeStyle=" || c[0] === "fillStyle=").map((c) => String(c[1])))].sort();

test("with Map marks Off the Map panel is the shared map, element for element and call for call", () => {
  withPage("off", () => {
    for (const [name, v] of [
      ["a level with marks, a mark of the player's, low air and a key song", views(MAP, { ...GUIDE, keyHeld: true }, 0.1)],
      ["no level on screen", views(MAP_OFF, { ...GUIDE, marks: [] })],
    ] as const) {
      const mine = new Part();
      const theirs = new Part();
      draw(mine, v);
      shared.draw(theirs as unknown as HTMLElement, v.map, SIZE, TOOLS);
      assert.deepEqual(mine.tree(), theirs.tree(), name);
      assert.equal(mine.querySelector("button"), null, name);
      assert.equal(mine.querySelector(".note")!.textContent, v.map.on ? MAP_NOTE : NO_MAP);
    }
    // A change from marks to Off on the same panel leaves nothing of the marks behind.
    const root = new Part();
    withPage("met", () => draw(root, views(MAP, GUIDE)));
    assert.ok(root.querySelector("button"));
    draw(root, views(MAP, GUIDE));
    const plain = new Part();
    shared.draw(plain as unknown as HTMLElement, MAP, SIZE, TOOLS);
    assert.deepEqual(root.tree(), plain.tree());
  });
});

test("What Ecco has met draws only the glyphs he has met, his last breath when air is low and the player's mark, as places", () => {
  withPage(null, () => {
    // The map's own frame: the level fits 640 wide, ten device pixels a square, centred in the room above the foot.
    const plain = new Part();
    shared.draw(plain as unknown as HTMLElement, MAP, SIZE, TOOLS);
    const root = new Part();
    draw(root, views(MAP, GUIDE));
    const box = root.children[0];
    assert.equal(box.className, "eccomap tides");
    assert.equal(root.querySelector(".note")!.textContent, NOTE_BARRIER);
    assert.equal(root.querySelector("button")!.textContent, UNPIN_LABEL);
    const calls = canvasCalls(root);
    const room = root.querySelector("canvas")!.height;
    const top = (room - 320) / 2;
    const r = 19;
    // The barrier Ecco met (red, filled), the glyph he has only seen (white outline), his own mark (a cross), and Ecco's arrow.
    // The glyph that was never on the picture is not drawn, and the last breath is not while air is full.
    const at = (x: number, y: number) => `${(x / 8) * 10},${top + (y / 8) * 10 - r}`;
    assert.deepEqual(starts(calls).slice(0, 2), [at(192, 112), at(96, 200)], "one diamond each for glyphs 7 and 9, none for 8");
    assert.deepEqual(colours(calls), ["#000000", BACK, "#f4f6fa", "#ff5a4a", "#ff7ad9", "#ffffff"]);
    assert.equal(calls.filter((c) => c[0] === "arc").length, 0);
    // Places only: every outline is a closed diamond, the cross or the arrow. Nothing joins Ecco to a mark.
    assert.equal(
      calls.filter((c) => c[0] === "beginPath").length,
      2 + 2 + 1,
      "two diamonds, the cross drawn twice (edge and colour), the arrow",
    );
    assert.equal(calls.filter((c) => c[0] === "lineTo").length, 2 * 3 + 2 * 2 + plainArrowLines(plain));

    // Air under a quarter with a last breath known: the ring and the line that says so.
    draw(root, views(MAP, GUIDE, 0.2));
    assert.equal(root.querySelector(".note")!.textContent, NOTE_AIR);
    assert.equal(canvasCalls(root).filter((c) => c[0] === "arc").length >= 2, true);
    // A key song held says so; with no mark of the player's the button offers one.
    const held = new Part();
    draw(held, views(MAP, { ...GUIDE, keyHeld: true, pin: null }));
    assert.equal(held.querySelector(".note")!.textContent, NOTE_KEY);
    assert.equal(held.querySelector("button")!.textContent, PIN_LABEL);
  });
  // Every glyph: all three, each in its colour.
  withPage("all", () => {
    const root = new Part();
    draw(root, views(MAP, { ...GUIDE, pin: null }));
    const calls = canvasCalls(root);
    assert.equal(calls.filter((c) => c[0] === "beginPath").length, 3 + 1);
    assert.deepEqual(colours(calls), ["#000000", BACK, "#f4f6fa", "#ff5a4a", "#ffd84a", "#ffffff"]);
  });
});

/** The lines of Ecco's arrow as the shared map draws it. */
function plainArrowLines(plain: Part): number {
  return canvasCalls(plain).filter((c) => c[0] === "lineTo").length;
}

test("the button asks for the player's mark or clears it", () => {
  withPage("met", () => {
    const asked: unknown[] = [];
    const tools = { ...TOOLS, act: (a: unknown) => void asked.push(a) } as unknown as PanelTools;
    const root = new Part();
    tidesMap.draw(root as unknown as HTMLElement, views(MAP, { ...GUIDE, pin: null }), SIZE, tools);
    root.querySelector("button")!.onclick!();
    tidesMap.draw(root as unknown as HTMLElement, views(MAP, GUIDE), SIZE, tools);
    root.querySelector("button")!.onclick!();
    assert.deepEqual(asked, [{ type: "ecco2-pin" }, { type: "ecco2-unpin" }]);
  });
});
