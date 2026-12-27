// The Map panel's two views: Tilted (the room turned as the game shows it, the default) and
// Top-down (a plain grid from straight above). Both place the same floors, things and marks; the
// choice is kept. The game part uses scripted button presses; nothing writes the game's memory.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask, type MachineState } from "../../../machine/src/genesis.ts";
import { findGames } from "../../library.ts";
import { opening } from "../bot/opening.ts";
import { MAP_COMPASS, mapLayout, roomPlan, roomView, type MapLook, type RoomView } from "../status.ts";
import { MAP_LOOK_KEY, keepMapLook, mapLook, mapPanel, marksAtLeast, squareSize } from "../companion/pagepanels.ts";

const found = findGames().find((g) => g.known.game.id === "landstalker");

/** A small room made by hand: an L of floor at three heights, a box, Nigel, a way onward and a marked item. */
function handRoom(): NonNullable<RoomView> {
  const rows = Array.from({ length: 74 }, () => " ".repeat(74).split(""));
  for (let x = 10; x <= 16; x++) rows[20][x] = "0";
  for (let y = 21; y <= 25; y++) rows[y][10] = "1";
  rows[25][11] = "3";
  return {
    guide: { target: { u: 16 - 20, v: 16 + 20 }, hint: "Go down-right.", item: { name: "Box", u: 13 - 20, v: 13 + 20 } },
    room: 1,
    x: 11,
    y: 20,
    health: 4,
    max: 4,
    gold: 0,
    rows: rows.map((r) => r.join("")),
    ground: 0,
    things: [{ x0: 13, x1: 14, y0: 20, y1: 21, top: 16 }],
  };
}
const middle = (at: number[][]) => [0, 1].map((i) => at.reduce((sum, p) => sum + p[i], 0) / at.length);
test("the Tilted view is placed exactly as the Map was drawn before there was a choice", () => {
  const view = handRoom();
  const plan = roomPlan(view);
  const tilted = mapLayout(view, "tilted");
  assert.deepEqual(
    tilted.cells,
    plan.points.map(({ u, v, level }) => ({
      level,
      at: [
        [2 * u - 2, v],
        [2 * u, v - 1],
        [2 * u + 2, v],
        [2 * u, v + 1],
      ],
    })),
  );
  assert.deepEqual(tilted.player, [plan.player.u * 2, plan.player.v]);
  assert.deepEqual(tilted.target, [view.guide!.target.u * 2, view.guide!.target.v]);
  assert.deepEqual(tilted.item, [view.guide!.item!.u * 2, view.guide!.item!.v]);
  // The same slide and size the canvas had: 3 across and 2 down of margin round the floor.
  assert.deepEqual(tilted.frame, { left: plan.left * 2 - 3, top: plan.top - 2, width: plan.width, height: plan.height });
  assert.deepEqual(tilted.things, [
    {
      top: 16,
      at: [
        [2 * (13 - 20), 13 + 20 - 1],
        [2 * (14 - 20), 14 + 20 - 1],
        [2 * (14 - 21), 14 + 21 - 1],
        [2 * (13 - 21), 13 + 21 - 1],
      ],
    },
  ]);
  assert.deepEqual(tilted.sizes, { ring: 2, ringLine: 0.7, item: 1, player: 1.5, playerLine: 0.55, thingLine: 0.35 });
});

test("Top-down is a plain grid, and both views hold the same floors, things and marks in the same squares", () => {
  const view = handRoom();
  const tilted = mapLayout(view, "tilted");
  const top = mapLayout(view, "top");
  assert.equal(top.cells.length, 13);
  assert.equal(top.cells.length, tilted.cells.length);
  let n = 0;
  for (const [y, row] of view.rows.entries())
    for (let x = 0; x < row.length; x++) {
      if (row[x] === " ") continue;
      const level = Number.parseInt(row[x], 16);
      // From above a square is a square: one unit, column x, row y.
      assert.deepEqual(top.cells[n], {
        level,
        at: [
          [x, y + 1],
          [x, y],
          [x + 1, y],
          [x + 1, y + 1],
        ],
      });
      assert.equal(tilted.cells[n].level, level);
      assert.deepEqual(middle(tilted.cells[n].at), [2 * (x - y), x + y], "the same square, turned");
      n++;
    }
  // Nigel, the way onward and the marked item sit in the same squares of both views.
  const square = (layout: typeof top, x: number, y: number) =>
    layout.cells[view.rows.slice(0, y).join("").replaceAll(" ", "").length + view.rows[y].slice(0, x).replaceAll(" ", "").length].at;
  for (const layout of [tilted, top]) {
    assert.deepEqual(layout.player, middle(square(layout, 11, 20)));
    assert.deepEqual(layout.target, middle(square(layout, 16, 20)));
    assert.deepEqual(layout.item, middle(square(layout, 13, 20)));
    assert.deepEqual(middle(layout.things[0].at), middle(square(layout, 13, 20)), "the box stands on its square");
    assert.equal(layout.things[0].top, 16);
    // Everything drawn is inside the frame, with room for the marks.
    const { left, top: up, width, height } = layout.frame;
    for (const p of [...layout.cells.flatMap((c) => c.at), layout.player, layout.target!, layout.item!]) {
      assert.ok(p[0] >= left && p[0] <= left + width && p[1] >= up && p[1] <= up + height, `${p} in the frame`);
    }
    assert.ok(layout.sizes.ring > layout.sizes.player);
  }
  assert.deepEqual(top.frame, { left: 9, top: 19, width: 9, height: 8 });
  // Without a way onward there are no marks for it.
  const plain = mapLayout({ ...view, guide: null }, "top");
  assert.equal(plain.target, null);
  assert.equal(plain.item, null);
});

test("the view is Tilted until chosen, and the choice is kept", () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const stored = new Map<string, string>();
  const withStorage = () =>
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => stored.set(k, v) },
    });
  try {
    withStorage();
    assert.equal(mapLook(), "tilted");
    keepMapLook("top");
    assert.equal(stored.get(MAP_LOOK_KEY), "top");
    assert.equal(MAP_LOOK_KEY, "sfp.landstalker.mapView");
    // After a restart only the storage is left.
    assert.equal(mapLook(), "top");
    stored.set(MAP_LOOK_KEY, "sideways");
    assert.equal(mapLook(), "tilted", "a value that is neither is Tilted");
    keepMapLook("top");
    keepMapLook("tilted");
    assert.equal(stored.get(MAP_LOOK_KEY), "tilted");
    // No storage at all: the choice lasts while the page does.
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      get() {
        throw new Error("no storage");
      },
    });
    assert.equal(mapLook(), "tilted");
    keepMapLook("top");
    assert.equal(mapLook(), "top");
    keepMapLook("tilted");
  } finally {
    if (previous) Object.defineProperty(globalThis, "localStorage", previous);
    else Reflect.deleteProperty(globalThis, "localStorage");
  }
});

test("the compass is true: each pad diagonal moves Nigel the way it says, in both views", { skip: !found, timeout: 300000 }, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  let cave: MachineState | null = null;
  opening(rom, (m, name) => {
    if (name === "cave") cave = m.snapshot();
  });
  assert.ok(cave);
  // Where the game's four ways go on each view: across (+ is right) and down (+ is down).
  const ways: Record<MapLook, Record<string, [number, number]>> = {
    top: { "Up+Right": [0, -1], "Down+Right": [1, 0], "Down+Left": [0, 1], "Up+Left": [-1, 0] },
    tilted: { "Up+Right": [1, -1], "Down+Right": [1, 1], "Down+Left": [-1, 1], "Up+Left": [-1, -1] },
  };
  assert.deepEqual(MAP_COMPASS, { top: "up-right", right: "down-right", bottom: "down-left", left: "up-left" });
  const side = (dx: number, dy: number) => (dy < 0 ? "top" : dy > 0 ? "bottom" : dx > 0 ? "right" : "left");
  const words: Record<string, string> = {
    "Up+Right": "up-right",
    "Down+Right": "down-right",
    "Down+Left": "down-left",
    "Up+Left": "up-left",
  };
  for (const [buttons, word] of Object.entries(words)) {
    const m = new Genesis(rom, { sound: true });
    m.restore(cave);
    const before = roomView(m.ram);
    m.setButtons(0, buttonMask(buttons));
    for (let i = 0; i < 24; i++) m.runFrame();
    const after = roomView(m.ram);
    assert.ok(before && after);
    assert.notDeepEqual([after.x, after.y], [before.x, before.y], `${buttons} moved him`);
    for (const look of ["top", "tilted"] as const) {
      const a: number[] = mapLayout(before, look).player;
      const b: number[] = mapLayout(after, look).player;
      assert.deepEqual([Math.sign(b[0] - a[0]), Math.sign(b[1] - a[1])], ways[look][buttons], `${buttons} on the ${look} view`);
    }
    // On the Top-down view he went toward the side the compass names for that diagonal.
    const [dx, dy] = ways.top[buttons];
    assert.equal(MAP_COMPASS[side(dx, dy)], word);
  }
});

// A stand-in page, just enough to run the panel's own drawing code without a browser: elements
// that hold children and a canvas that writes down what is drawn on it.
class FakeElement {
  className = "";
  children: FakeElement[] = [];
  dataset: Record<string, string> = {};
  style: Record<string, string> = {};
  hidden = false;
  textContent = "";
  title = "";
  type = "";
  width = 0;
  height = 0;
  onclick: (() => void) | null = null;
  drawn: unknown[][] = [];
  readonly tag: string;
  constructor(tag: string) {
    this.tag = tag;
  }
  append(...nodes: FakeElement[]) {
    this.children.push(...nodes);
  }
  replaceChildren(...nodes: FakeElement[]) {
    this.children = [...nodes];
  }
  querySelector(selector: string): FakeElement | null {
    for (const child of this.children) {
      const hit = selector.startsWith(".") ? child.className.split(" ").includes(selector.slice(1)) : child.tag === selector;
      const found = hit ? child : child.querySelector(selector);
      if (found) return found;
    }
    return null;
  }
  all(selector: string): FakeElement[] {
    return this.children.flatMap((c) => [...(c.className.split(" ").includes(selector.slice(1)) ? [c] : []), ...c.all(selector)]);
  }
  getBoundingClientRect() {
    return { width: 600, height: 400 };
  }
  getContext() {
    const drawn = this.drawn;
    return new Proxy({} as Record<string, unknown>, {
      get: (kept, name: string) =>
        name in kept
          ? kept[name]
          : (...args: unknown[]) => {
              drawn.push([name, ...args]);
            },
      set: (kept, name: string, value) => ((kept[name] = value), true),
    });
  }
}

test("the Map's button changes the view and stays in place while the map is drawn again", () => {
  const keep = ["localStorage", "document"].map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
  const stored = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => stored.set(k, v) },
  });
  Object.defineProperty(globalThis, "document", { configurable: true, value: { createElement: (tag: string) => new FakeElement(tag) } });
  try {
    const panel = mapPanel();
    const root = new FakeElement("div");
    const size = { width: 600, height: 400, mm: 4 };
    const view = handRoom();
    const draw = (room: RoomView) => panel.draw(root as never, { room, gameStyle: null }, size);
    const notes = () => root.all(".note").map((n) => n.textContent);
    const lines = () =>
      root
        .querySelector("canvas")!
        .drawn.filter((d) => d[0] === "lineTo")
        .map((d) => d.slice(1));
    draw(view);
    const button = root.querySelector("button")!;
    assert.equal(button.textContent, "View: Tilted");
    assert.equal(root.querySelector("h3")!.textContent, "Room 1");
    assert.equal(root.querySelector(".ls-compass")!.hidden, true, "no compass on the view that is turned as the game");
    assert.deepEqual(notes(), [
      "Gold marks Nigel. Lighter ground is higher. Outlines: things in the room.",
      "White ring: way onward. Pink: Box. Go down-right.",
    ]);
    // The first square and the box, traced where the layout puts them.
    const tilted = mapLayout(view, "tilted");
    assert.deepEqual(lines().slice(0, 4), tilted.cells[0].at);
    assert.deepEqual(lines().slice(13 * 4, 13 * 4 + 4), tilted.things[0].at);
    // The same view again: nothing is made anew.
    const canvas = root.querySelector("canvas");
    draw(view);
    assert.equal(root.querySelector("canvas"), canvas);

    button.onclick!();
    assert.equal(stored.get(MAP_LOOK_KEY), "top");
    assert.equal(root.querySelector("button"), button, "the same button: it keeps the focus");
    assert.equal(button.textContent, "View: Top-down");
    assert.equal(root.querySelector(".ls-compass")!.hidden, false);
    assert.deepEqual(
      root.querySelector(".ls-compass")!.children.map((c) => c.textContent),
      ["", "\u2197", "", "\u2196", "", "\u2198", "", "\u2199", ""],
      "up-right at the top, up-left at the left, down-right at the right, down-left at the bottom",
    );
    assert.equal(notes().length, 3);
    assert.equal(notes()[1], "Top of this map: up-right in the game. Directions below are the game's.");
    assert.equal(notes()[2], "White ring: way onward. Pink: Box. Go down-right.");
    const top = mapLayout(view, "top");
    assert.notEqual(root.querySelector("canvas"), canvas);
    assert.deepEqual(lines().slice(0, 4), top.cells[0].at);
    // Squares, then their thin edges, then the box.
    assert.deepEqual(lines().slice(2 * 13 * 4, 2 * 13 * 4 + 4), top.things[0].at);
    const arcs = root.querySelector("canvas")!.drawn.filter((d) => d[0] === "arc");
    assert.deepEqual(
      arcs.map((d) => d.slice(1, 4)),
      [
        [...top.target!, top.sizes.ring],
        [...top.player, top.sizes.player],
      ],
    );
    // A room with no way onward marked has no hint, so nothing is said of directions "below".
    draw({ ...view, guide: null });
    assert.deepEqual(notes(), [
      "Gold marks Nigel. Lighter ground is higher. Outlines: things in the room.",
      "Top of this map: up-right in the game.",
    ]);
    draw(view);
    // The room moves on under the same button; then no room at all.
    draw({ ...view, x: 12 });
    assert.equal(root.querySelector("button"), button);
    draw(null);
    assert.equal(root.querySelector("h3")!.textContent, "The plan of the room Nigel is in comes here once your game begins.");
    assert.equal(button.hidden, true);
    draw(view);
    assert.equal(button.hidden, false);
    button.onclick!();
    assert.equal(stored.get(MAP_LOOK_KEY), "tilted");
    assert.equal(button.textContent, "View: Tilted");
    assert.deepEqual(lines().slice(0, 4), tilted.cells[0].at);
  } finally {
    for (const [name, was] of keep) {
      if (was) Object.defineProperty(globalThis, name, was);
      else Reflect.deleteProperty(globalThis, name);
    }
  }
});

test("from above the marks are never smaller on the screen than the Tilted view draws them", () => {
  // A big room on a small screen: 12 pixels to a square from above, 7 to a unit tilted. Tilted,
  // Nigel's dot is 1.5 units in radius, 10.5 pixels; from above it would be half a square, 6.
  const grown = marksAtLeast(12, 7);
  assert.equal(grown.player * 12, 10.5);
  // Everything grows by the same 1.75.
  assert.ok(
    Math.abs(grown.ring / 0.8 - 1.75) < 1e-9 && Math.abs(grown.item / 0.35 - 1.75) < 1e-9 && Math.abs(grown.ringLine / 0.25 - 1.75) < 1e-9,
  );
  assert.ok(grown.ring > grown.player && grown.player > grown.item, "ring, dot and item keep their order");
  assert.equal(grown.thingLine, 0.12, "the things' outlines are not marks: they stay");
  // A small room: the squares from above are already big, and nothing changes.
  assert.deepEqual(marksAtLeast(50, 16), { ring: 0.8, ringLine: 0.25, item: 0.35, player: 0.5, playerLine: 0.18, thingLine: 0.12 });
  // The size of a square is the shared fitting's own sum: the room over the squares, no more than the cap, whole pixels.
  assert.equal(squareSize(28, 10, { width: 600, height: 400 }, 4, 4), 16);
  assert.equal(squareSize(9, 8, { width: 600, height: 400 }, 4, 16), 50);
  assert.equal(squareSize(140, 80, { width: 600, height: 400 }, 4, 4), 4);
});
