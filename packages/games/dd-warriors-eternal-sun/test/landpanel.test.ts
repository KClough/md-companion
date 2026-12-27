// The Map panel above ground, drawn by its own code on a stand-in page (page.ts): the land's picture
// is made in pieces, Track is heard at once, a tap pins and a drag does not, and without the big
// canvas the squares stay. The views come from the game by button presses. Skipped without the game.
import assert from "node:assert/strict";
import { test } from "node:test";
import { Stub, page } from "./page.ts";
import type { PanelSize, PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import { toHall } from "../bot/castle.ts";
import { bookPage } from "../companion/mapbook.ts";
import type { LandNow } from "../companion/mapbook.ts";
import type { Book } from "../companion.ts";
import { SQUARE_PIXELS } from "../landart.ts";
import { Live, found } from "./live.ts";

const skip = found ? false : "the game is not here";
const SIZE: PanelSize = { width: 1200, height: 823, mm: 8.13 };
const NEAR = { view: null, draw() {} };

/** The hall's views, once for all the tests here. */
let hall: { book: Book; land: LandNow } | null = null;
function views(): { book: Book; land: LandNow } {
  if (!hall) {
    const g = new Live({ render: true });
    g.play(toHall);
    g.look();
    hall = JSON.parse(JSON.stringify({ book: g.views.book, land: g.views.land })) as { book: Book; land: LandNow };
  }
  return hall;
}

/** One Map panel on the stand-in page, and what it asked of the game. */
function panel() {
  const root = new Stub("div");
  const acted: unknown[] = [];
  const tools: PanelTools = { store: null, act: (a) => void acted.push(a), redraw: () => draw(), show() {} };
  let now = views();
  const draw = (v = now) => {
    now = v;
    bookPage(root as unknown as HTMLElement, v.book, NEAR, SIZE, tools, v.land);
  };
  const canvas = () => root.querySelector("canvas")!;
  /** True when the canvas on the page is the land's picture (the art canvas says where it looks). */
  const onLand = () => canvas()?.dataset.cx !== undefined;
  const settle = async () => {
    for (let i = 0; i < 400 && !onLand(); i++) {
      await new Promise((done) => setTimeout(done, 5));
      draw();
    }
  };
  return { root, acted, draw, canvas, onLand, settle };
}
const at = (c: Stub) => ({ cx: Number(c.dataset.cx), cy: Number(c.dataset.cy), following: c.dataset.following });
const pointer = (x: number, y: number) => ({ pointerId: 1, clientX: x, clientY: y });
function drag(c: Stub, dx: number, dy: number): void {
  c.fire("pointerdown", pointer(400, 300));
  c.fire("pointermove", pointer(400 + dx / 2, 300 + dy / 2));
  c.fire("pointermove", pointer(400 + dx, 300 + dy));
  c.fire("pointerup", pointer(400 + dx, 300 + dy));
}

test("the land's picture is made in pieces: the squares stand until it is ready", { skip }, async () => {
  const p = panel();
  p.draw();
  assert.equal(p.onLand(), false, "not made in the one go of the first drawing");
  assert.ok(p.canvas(), "the sheet of squares is on the page");
  await p.settle();
  assert.equal(p.onLand(), true, "then the land is on the page");
  // What the colours mean is behind the Journal button.
  assert.doesNotMatch(p.root.textContent, /dark: not seen yet/);
});

test("Track is heard at once: unticked, a drag stays through the party's next step; ticked, the view comes back", { skip }, async () => {
  const p = panel();
  p.draw();
  await p.settle();
  const home = at(p.canvas());
  assert.equal(home.following, "1");
  const box = p.root.querySelector("input")!;
  box.checked = false;
  box.fire("change");
  drag(p.canvas(), 200, 100);
  const away = at(p.canvas());
  assert.notEqual(away.cx, home.cx, "the drag moved the view");
  // The party walks on inside its square: the view stays where the player put it.
  const v = views();
  p.draw({ ...v, land: { ...v.land, at: { px: v.land.at!.px, py: v.land.at!.py + 6 } } });
  assert.deepEqual(at(p.canvas()), away, "unticked, the view stays");
  // Ticked again, with the party standing still: back at once.
  box.checked = true;
  box.fire("change");
  const back = at(p.canvas());
  assert.equal(back.following, "1");
  assert.equal(back.cx, home.cx, "ticked, the view is on the party again");
});

test("a tap on a seen square pins a note there; a drag pins nothing", { skip }, async () => {
  const p = panel();
  p.draw();
  await p.settle();
  drag(p.canvas(), 120, 0);
  assert.equal(p.root.querySelector('[data-k="pin-Danger"]'), null, "a drag opens no pin page");
  const box = p.root.querySelector("input")!;
  box.checked = true;
  box.fire("change");
  // The view follows the party, so the middle of the canvas is the party's own square.
  const c = p.canvas();
  const r = c.getBoundingClientRect();
  c.fire("pointerdown", pointer(r.width / 2, r.height / 2));
  c.fire("pointerup", pointer(r.width / 2, r.height / 2));
  const danger = p.root.querySelector('[data-k="pin-Danger"]');
  assert.ok(danger, "the tap opened the pin page");
  danger.fire("click");
  const { px, py } = views().land.at!;
  assert.deepEqual(p.acted.at(-1), {
    pin: { place: "land", x: Math.floor((px + 12) / SQUARE_PIXELS), y: Math.floor((py + 12) / SQUARE_PIXELS), text: "Danger" },
  });
});

test("made up: when the big canvas cannot be made, the panel keeps the squares", { skip }, async () => {
  page.bigCanvasFails = true;
  try {
    const p = panel();
    for (let i = 0; i < 40; i++) {
      p.draw();
      await new Promise((done) => setTimeout(done, 5));
    }
    assert.equal(p.onLand(), false);
    assert.ok(p.canvas(), "the sheet of squares is on the page");
  } finally {
    page.bigCanvasFails = false;
  }
});

/** The hall's views with a pin on the party's square, and the sheet's window of squares moved off it, as when the party stands far away. */
function pinnedFromAfar(): { book: Book; land: LandNow; square: { x: number; y: number } } {
  const v = JSON.parse(JSON.stringify(views())) as { book: Book; land: LandNow };
  const { px, py } = v.land.at!;
  const square = { x: Math.floor((px + 12) / SQUARE_PIXELS), y: Math.floor((py + 12) / SQUARE_PIXELS) };
  const sheet = v.book.sheet!;
  sheet.land!.pins = [{ ...square, text: "Danger" }];
  sheet.pins = [];
  sheet.left += 30;
  return { ...v, square };
}
function tapMiddle(c: Stub): void {
  const r = c.getBoundingClientRect();
  c.fire("pointerdown", pointer(r.width / 2, r.height / 2));
  c.fire("pointerup", pointer(r.width / 2, r.height / 2));
}

test("made up: a pinned square tapped from far away shows its note, and the note can be taken away", { skip }, async () => {
  const p = panel();
  const v = pinnedFromAfar();
  p.draw(v);
  await p.settle();
  tapMiddle(p.canvas());
  assert.match(p.root.textContent, /Now: Danger/, "the note is read");
  assert.match(p.root.textContent, new RegExp(`Pin at ${v.square.x}, ${v.square.y}`));
  const remove = p.root.querySelector('[data-k="remove"]');
  assert.ok(remove, "and can be taken away");
  remove.fire("click");
  assert.deepEqual(p.acted.at(-1), { pin: { place: "land", ...v.square, text: "" } });
});

test("made up: a pin page left open keeps its square while the window of squares moves with the party", { skip }, async () => {
  const p = panel();
  const v = views();
  p.draw(v);
  await p.settle();
  tapMiddle(p.canvas());
  const { px, py } = v.land.at!;
  const square = { x: Math.floor((px + 12) / SQUARE_PIXELS), y: Math.floor((py + 12) / SQUARE_PIXELS) };
  // The party walks on: the sheet's window of squares now starts two rows further down.
  const later = JSON.parse(JSON.stringify(v)) as typeof v;
  later.book.sheet!.top += 2;
  p.draw(later);
  assert.match(p.root.textContent, new RegExp(`Pin at ${square.x}, ${square.y}`), "the page still names the square tapped");
  p.root.querySelector('[data-k="pin-Treasure"]')!.fire("click");
  assert.deepEqual(p.acted.at(-1), { pin: { place: "land", ...square, text: "Treasure" } });
});
