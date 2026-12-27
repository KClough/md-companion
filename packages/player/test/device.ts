// For tests: a device's stored settings with the player's own Controls page on them, and a controller and a
// keyboard read by the player's own code. Everything is pressed by the numbers a browser reports.

import type { GameModule } from "../../machine/src/game.ts";
import { controlsBinding, storedMaps } from "../bindings.ts";
import { gameButtons } from "../buttons.ts";
import type { ButtonParts } from "../buttons.ts";
import { NavRepeater } from "../controls.ts";
import { keyboardInput } from "../keyboard.ts";
import type { KeyboardParts } from "../keyboard.ts";
import { MenuNav } from "../menu.ts";
import { padInput } from "../pad.ts";
import type { PadParts } from "../pad.ts";
import { playerSettings } from "../settings.ts";
import { newAutosaveClock, newInputState, newLoopState, newPlayerState, newRewindKeys, newSpeedState } from "../state.ts";

type Cleanup = { after: (fn: () => void) => void };

/** A stand-in for something of the browser's, taken away when the test ends. */
function standIn(t: Cleanup, on: object, name: string, value: unknown): void {
  const before = Object.getOwnPropertyDescriptor(on, name);
  Object.defineProperty(on, name, { configurable: true, writable: true, value });
  t.after(() => {
    if (before) Object.defineProperty(on, name, before);
    else Reflect.deleteProperty(on, name);
  });
}

/** A device's storage, and the Controls page of any game started on it. */
export function device(t: Cleanup, stored: Record<string, string> = {}) {
  const store = new Map(Object.entries(stored));
  standIn(t, globalThis, "localStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  });
  const start = (game: GameModule) => {
    const input = newInputState();
    const { remembered, remember, forget } = playerSettings({ game, place: {}, query: new URLSearchParams() });
    const maps = storedMaps({ game, input, remembered, remember, forget });
    const page = controlsBinding({ game, input, ...maps, renderMenu: () => {}, log: () => {} });
    const choose = (action: string, column: "keys" | "pad", slot = 0) => {
      const row = page.bindRow(action);
      page.activateCell(
        row,
        row.cells!.findIndex((c) => c.column === column && c.slot === slot),
      );
      return row;
    };
    return {
      ...maps,
      input,
      row: page.bindRow,
      set(action: string, code: string, slot = 0) {
        const column = /^\d+$/.test(code) ? "pad" : "keys";
        choose(action, column, slot);
        if (column === "pad") page.capturePad(code);
        else page.captureKey({ code } as KeyboardEvent);
      },
      clear(action: string, column: "keys" | "pad", slot = 0) {
        page.clearCell(choose(action, column, slot));
        page.endCapture("");
      },
    };
  };
  return { start, line: (key: "keys" | "pad") => store.get(`sfp.${key}`) ?? null };
}

/** One game's controller and keyboard. `frame` gives the console buttons of one frame, as the player hands them to the game. */
export function hands(
  t: Cleanup,
  game: GameModule,
  maps: Pick<ReturnType<ReturnType<typeof device>["start"]>, "keyMap" | "padMap" | "input">,
) {
  const { input, padMap, keyMap } = maps;
  const pad = { index: 0, id: "pad", axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false })) };
  standIn(t, navigator, "getGamepads", () => [pad]);
  const listeners: Record<string, (e: unknown) => void> = {};
  standIn(t, globalThis, "window", { addEventListener: (type: string, fn: (e: unknown) => void) => void (listeners[type] = fn) });
  standIn(t, globalThis, "Node", class {});
  standIn(t, globalThis, "document", { activeElement: null, hasFocus: () => true });
  /** What was asked of the player itself, in order. */
  const asked: string[] = [];
  const note =
    (what: string) =>
    (...values: unknown[]) =>
      void asked.push([what, ...values].join(" "));
  // Anything not named here is a function of the player's that says it was called.
  const parts = (given: object) =>
    new Proxy(given, { get: (o, key) => (Object.hasOwn(o, key) ? Reflect.get(o, key) : note(String(key))) }) as unknown;
  const fastForward = newSpeedState();
  const rewindKeys = newRewindKeys();
  const settings = { rewind: "30", fastButton: "hold", markbutton: "off", slot: "0", input: "off", fps: "off" };
  const state = newPlayerState();
  const shared = { input, fastForward, rewindKeys, settings, nav: new MenuNav(), quickIsOpen: () => false, setDevice: () => {} };
  const poll = padInput(parts({ ...shared, padMap, rightStick: game.rightStick, repeater: new NavRepeater() }) as PadParts);
  keyboardInput(
    parts({
      ...shared,
      state,
      keyMap,
      typeBar: { owns: () => false },
      noticeEl: {},
      menuInputOn: () => null,
      noteKey: () => {},
      showBadge: () => {},
      log: () => {},
    }) as KeyboardParts,
  );
  const line = { textContent: "", hidden: true };
  const { buttonsForFrame } = gameButtons({
    game,
    state,
    input,
    settings,
    clock: newAutosaveClock(),
    loop: newLoopState(17),
    titleBits: 0,
    touchMask: () => 0,
    statusEl: line,
    inputEl: line,
    inputWarnEl: line,
    infoEl: line,
  } as unknown as ButtonParts);
  let now = 0;
  return {
    asked,
    fast: () => fastForward.padFast,
    rewind: () => rewindKeys.padRewind,
    /** The controller buttons held from now on, by number, and where the right stick is. */
    hold(numbers: readonly number[], rightX = 0) {
      for (const [i, b] of pad.buttons.entries()) b.pressed = numbers.includes(i);
      pad.axes[2] = rightX;
    },
    key(type: "keydown" | "keyup", code: string) {
      listeners[type]({ code, key: "", target: null, preventDefault() {}, stopPropagation() {} });
    },
    frame(): number {
      poll((now += 17));
      return buttonsForFrame();
    },
  };
}
