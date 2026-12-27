// Just enough of a page for the on-screen buttons (touch.ts) to be laid out and pressed in Node.

import type { GameModule } from "../../machine/src/game.ts";
import { touchControls } from "../touch.ts";

type Handler = (e: unknown) => void;

function element(name: string, box: Record<string, number> = {}) {
  const classes = new Set<string>();
  const handlers = new Map<string, Handler>();
  const inside = new Map<string, unknown>();
  const style: Record<string, unknown> = {};
  style.setProperty = (key: string, value: string) => {
    style[key] = value;
  };
  const el = {
    hidden: false,
    style,
    classes,
    handlers,
    classList: {
      add: (c: string) => void classes.add(c),
      toggle: (c: string, on: boolean) => void (on ? classes.add(c) : classes.delete(c)),
      contains: (c: string) => classes.has(c),
    },
    getAttribute: () => name,
    setAttribute: () => {},
    append: () => {},
    setPointerCapture: () => {},
    contains: () => true,
    getBoundingClientRect: () => box,
    addEventListener: (type: string, handler: Handler) => void handlers.set(type, handler),
    querySelector: (wanted: string) => {
      if (!inside.has(wanted)) inside.set(wanted, element(wanted));
      return inside.get(wanted);
    },
    querySelectorAll: () => [],
  };
  return el;
}

/** A stage with a picture in its middle, by width and height. */
export interface Screen {
  stage: [number, number];
  picture: [number, number];
}

/** The app's own on-screen buttons for a game, on a touch screen of this size. */
export function touchPage(game: Pick<GameModule, "sixButton">, { stage: [W, H], picture: [w, h] }: Screen) {
  const globals = globalThis as unknown as { window: unknown; document: unknown };
  globals.window = { addEventListener: () => {}, matchMedia: () => ({ matches: true }) };
  // A game that names its Mode button gets one more button, made by the page.
  globals.document = { createElement: (tag: string) => element(tag) };
  Object.defineProperty(globalThis, "navigator", { value: { maxTouchPoints: 5, getGamepads: () => [] }, configurable: true });
  const touchEl = element("touch");
  touchEl.hidden = true;
  const face = element("face");
  const parts = { game, settings: { touch: "on" }, part: (id: string) => (id === "touch" ? touchEl : face) };
  const touch = touchControls({
    ...parts,
    root: element("root"),
    stage: element("stage", { left: 0, top: 0, right: W, bottom: H, width: W, height: H }),
    surface: () =>
      element("picture", { left: (W - w) / 2, right: (W + w) / 2, top: (H - h) / 2, bottom: (H + h) / 2, width: w, height: h }),
    markNow: () => {},
    openMenu: () => {},
    toggleQuick: () => {},
  } as unknown as Parameters<typeof touchControls>[0]);
  let finger = 0;
  return {
    touch,
    /** Whether X, Y and Z show, and the size and place of the A, B, C cluster and of the direction pad. */
    layout: () => ({
      six: face.classes.has("sfp-sixpad"),
      size: face.style["--s"],
      right: face.style.right,
      bottom: face.style.bottom,
      pad: { ...(touchEl.querySelector(`[data-touch="pad"]`) as typeof touchEl).style, setProperty: null },
    }),
    /** A finger put on a button; the function given back lifts it. */
    press: (button: string) => {
      const e = { pointerId: ++finger, clientX: 0, clientY: 0, preventDefault: () => {}, target: { closest: () => element(button) } };
      touchEl.handlers.get("pointerdown")!(e);
      return () => touchEl.handlers.get("pointerup")!(e);
    },
  };
}

export const SCREENS: Record<string, Screen> = {
  "phone, 4:3 picture": { stage: [800, 360], picture: [480, 360] },
  "phone, wide picture": { stage: [800, 360], picture: [800, 360] },
  "tablet, 4:3 picture": { stage: [1280, 800], picture: [1067, 800] },
  "phone upright": { stage: [412, 915], picture: [412, 309] },
};
