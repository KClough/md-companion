// The picture's touch-action (gamemenu.ts): "none" only while the game's menu session takes drags,
// so a finger drag reaches the game instead of panning the page; every other game keeps "".

import { test } from "node:test";
import assert from "node:assert/strict";
import type { MenuInputSession } from "../../machine/src/game.ts";
import { Genesis } from "../../machine/src/genesis.ts";
import { drawWide } from "../../wideview/render.ts";
import { gameMenuInput, pictureTouchAction } from "../gamemenu.ts";
import type { GameMenuParts } from "../gamemenu.ts";

const taps = { pad: () => 0, key: () => false, cancel: () => {}, takeNotes: () => [], tap: () => true } as unknown as MenuInputSession;

test("the picture blocks the browser's touch panning only for a session with a gesture hook", () => {
  assert.equal(pictureTouchAction(null), "");
  assert.equal(pictureTouchAction(taps), "");
  assert.equal(pictureTouchAction({ ...taps, gesture: () => true } as MenuInputSession), "none");
});

test("a drag is told to the game while the finger moves and again when it lifts; a tap is only a tap", (t) => {
  t.mock.timers.enable({ apis: ["setInterval", "setTimeout"] });
  // Whatever the typing box asks of the page: it plays no part here.
  const any: unknown = new Proxy(() => any, { get: (_, key) => (key === Symbol.toPrimitive ? () => "" : any), set: () => true });
  const had = { document: globalThis.document, window: globalThis.window };
  Object.assign(globalThis, { document: any, window: any });
  t.after(() => Object.assign(globalThis, had));
  const canvas = () =>
    Object.assign(new EventTarget(), {
      style: {},
      focus() {},
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 640, height: 448 }),
    });
  const [plain, gl] = [canvas(), canvas()];
  const seen: string[] = [];
  let from: unknown = null;
  const session = {
    ...taps,
    tap: (_: unknown, x: number, y: number) => seen.push(`tap ${x} ${y}`) > 0,
    drag(_: unknown, a: { x: number; y: number }, b: { x: number; y: number }) {
      if (from !== a) seen.push(`from ${a.x} ${a.y}`);
      from = a;
      return seen.push(`drag ${b.x} ${b.y}`) > 0;
    },
    gesture: (_: unknown, points: unknown[], __: unknown, hold: boolean) => seen.push(`${hold ? "hold" : "lift"} ${points.length}`) > 0,
  } as unknown as MenuInputSession;
  const machine = new Genesis(new Uint8Array(0x400), { render: drawWide });
  gameMenuInput({
    state: { machine, paused: false, menuSession: session },
    settings: {},
    nav: { isOpen: false },
    stage: any,
    canvas: plain,
    glCanvas: gl,
    surface: () => plain,
    touch: { sawTouch: () => true },
    menuInputOn: () => session,
    typeBarOn: () => false,
    quickIsOpen: () => false,
    toggleFullscreen() {},
    say() {},
    log: (text: string) => text.startsWith("menu input removed") && seen.push(text),
  } as unknown as GameMenuParts);
  const send = (type: string, x: number, y: number) =>
    plain.dispatchEvent(Object.assign(new Event(type), { pointerId: 1, clientX: x, clientY: y }));
  send("pointerdown", 200, 100);
  send("pointermove", 204, 100); // still a tap
  send("pointermove", 240, 100);
  send("pointermove", 900, 100); // past the picture's edge: held to it
  send("pointermove", 300, 120);
  send("pointerup", 300, 120);
  send("click", 300, 120);
  assert.deepEqual(seen, ["from 100 50", "drag 120 50", "drag 319 50", "drag 150 60"]);
  seen.length = 0;
  send("pointerdown", 40, 40);
  send("pointerup", 42, 40);
  send("click", 42, 40);
  assert.deepEqual(seen, ["tap 21 20"]);
  seen.length = 0;
  send("pointerdown", 200, 100);
  send("pointermove", 240, 100);
  send("pointerup", 240, 100);
  assert.deepEqual(seen, ["from 100 50", "drag 120 50", "lift 3"]);
  // A game that asks is told of a finger that rests, and when it is gone, also when a second one comes.
  Object.assign(session, {
    finger: (_: unknown, at: { x: number; y: number } | null) => seen.push(at ? `rests ${at.x} ${at.y}` : "gone"),
  });
  seen.length = 0;
  send("pointerdown", 200, 100);
  t.mock.timers.tick(300);
  send("pointermove", 240, 100);
  send("pointerup", 240, 100);
  send("click", 240, 100);
  assert.deepEqual(seen, ["rests 100 50", "from 100 50", "drag 120 50", "gone", "lift 3"]);
  seen.length = 0;
  send("pointerdown", 200, 100);
  t.mock.timers.tick(300);
  plain.dispatchEvent(Object.assign(new Event("pointerdown"), { pointerId: 2, clientX: 10, clientY: 10 }));
  assert.deepEqual(seen, ["rests 100 50", "gone"]);
});
