// The Controls pages: a row per action with its keys and its controller button;
// choose one, press the new key or button. The rows are split over two short pages (the
// console's buttons, this player's) so that each fits a handheld's screen, a binding can be
// cleared (Delete, or the controller's Y), and Select cancels the waiting.

import type { GameModule, HouseRule } from "../machine/src/game.ts";
import { buttonMask, type Button } from "../machine/src/genesis.ts";
import {
  ACTION_LABELS,
  actionLabel,
  CONSOLE_BUTTONS,
  FULLSCREEN_KEY,
  keyLabel,
  MENU_KEY,
  newKeyMap,
  newPadMap,
  PAD_BACK,
  PAD_STATE_LOAD,
  PAD_STATE_SAVE,
  padButtonLabel,
  SIX_BUTTON_EXTRAS,
  stickFor,
} from "./controls.ts";
import type { Keymap } from "./keymap.ts";
import { cellIndex } from "./menu.ts";
import type { MenuCell, MenuItem } from "./menu.ts";
import type { InputState } from "./state.ts";
import { controllerOnly } from "./touch.ts";

/** Where the focus is on a Controls page, and the line said there. */
export interface BindState {
  /** The cell of a "bind" row that has the focus: by column and place, kept from row to row. */
  column: "keys" | "pad";
  slot: number;
  /** One line said on the Controls pages in place of the row's explanation (what a change did, why it was refused). */
  note: string;
}

export interface BindingParts {
  game: GameModule;
  input: InputState;
  keyMap: Keymap;
  padMap: Keymap;
  /** Stores the changed keys and buttons. */
  keepMaps: () => void;
  renderMenu: () => void;
  log: (text: string) => void;
}

export interface StoredMapsParts {
  game: GameModule;
  input: InputState;
  remembered: (key: string) => string | null;
  remember: (key: string, value: string) => void;
  forget: (key: string) => void;
}

/** The running game's keys and controller buttons as the player stored them (one line each, for every game), and how to store them. */
export function storedMaps({ game, input, remembered, remember, forget }: StoredMapsParts) {
  const keyMap = newKeyMap(!!game.sixButton, game.defaultButtons?.keys);
  keyMap.load(remembered("keys"));
  const padMap = newPadMap(game.defaultButtons?.pad);
  padMap.load(remembered("pad"));
  const keepMaps = () => {
    let keys = keyMap.save();
    if (keys && input.mapKeyLent && keyMap.get("map").join() === input.mapKeyLent) {
      const diff = JSON.parse(keys) as Record<string, string[]>;
      delete diff.map;
      keys = Object.keys(diff).length ? JSON.stringify(diff) : null;
    }
    const pad = padMap.save();
    if (keys) remember("keys", keys);
    else forget("keys");
    if (pad) remember("pad", pad);
    else forget("pad");
  };
  const [keys, buttons] = [keyMap.defaults, padMap.defaults];
  let used = "";
  /** Adds the default places of the tweaks that are on (`HouseRule.defaultButtons`), and takes away those of the others. */
  const useTweaks = (on: readonly HouseRule[]) => {
    const own = on.filter((rule) => rule.defaultButtons);
    const now = own.map((rule) => rule.id).join();
    if (now === used) return;
    used = now;
    const held = [...input.keysDown].map((code) => ({ code, action: keyMap.action(code) }));
    keyMap.setDefaults(Object.assign({}, keys, ...own.map((rule) => rule.defaultButtons?.keys)));
    padMap.setDefaults(Object.assign({}, buttons, ...own.map((rule) => rule.defaultButtons?.pad)));
    // A key still down that no longer gives its button lets go of it now: letting go of the key would not.
    for (const { code, action } of held) {
      if (!action || !CONSOLE_BUTTONS.includes(action) || keyMap.action(code) === action) continue;
      input.held &= ~buttonMask(action);
      input.owedFrames.delete(buttonMask(action));
    }
  };
  return { keyMap, padMap, keepMaps, useTweaks };
}

export function controlsBinding({ game, input, keyMap, padMap, keepMaps, renderMenu, log }: BindingParts) {
  /** How long the Controls page waits for a new key or button before leaving it as it was. */
  const CAPTURE_MS = 8000;
  const bind: BindState = { column: "keys", slot: 0, note: "" };
  /** Cells that cannot be changed, and why. */
  const FIXED_NOTES: Record<string, string> = {
    menuKeys: "Esc always opens the menu.",
    fullscreenKeys: "F11 and Alt+Enter are always full screen.",
    fullscreenPad: "A controller cannot start full screen here: use Display > Full screen.",
  };
  const ROW_LABELS: Record<string, string> = {
    ...Object.fromEntries(Object.keys(ACTION_LABELS).map((action) => [action, actionLabel(action, game.buttonNames)])),
    menu: "Menu",
    fullscreen: "Full screen",
  };
  const ROW_WHAT: Record<string, string> = {
    fast: "run fast (Hold or Steps: Game > Speed and rewind)",
    rewind: "hold to rewind, once Rewind is on (Game > Speed and rewind)",
    pause: "pause and resume",
    save: `save to the current slot; ${padButtonLabel(PAD_BACK)} with ${padButtonLabel(String(PAD_STATE_SAVE))} always saves too`,
    load: `load the current slot; ${padButtonLabel(PAD_BACK)} with ${padButtonLabel(String(PAD_STATE_LOAD))} always loads too`,
    companion: "show or hide the panels beside the game",
    panelPrev: game.tallTable ? "show the previous panel; with two screens: Next table view" : "show the previous panel",
    panelNext: game.tallTable ? "show the next panel; with two screens: Previous table view" : "show the next panel",
    map: "open or close the game's map (the game pauses while it is open)",
    fullscreen: "turn full screen on or off",
  };
  /** A row of a Controls page: an action, its keys, its controller button. */
  const bindRow = (action: string): MenuItem => {
    const waiting = (column: "keys" | "pad", slot: number) =>
      !!input.rebinding && input.rebinding.action === action && input.rebinding.column === column && input.rebinding.slot === slot;
    const button = CONSOLE_BUTTONS.includes(action);
    // A handheld has no keyboard: a row shows the controller's place alone.
    const padOnly = controllerOnly();
    const stick = stickFor(action, game.rightStick);
    const padName = padButtonLabel(padMap.get(action)[0] ?? "");
    let cells: MenuCell[];
    if (action === "menu")
      cells = [
        ...(padOnly ? [] : [{ column: "keys" as const, slot: 0, text: keyLabel(MENU_KEY), fixed: FIXED_NOTES.menuKeys }]),
        { column: "pad", slot: 0, text: waiting("pad", 0) ? "Press a button" : padButtonLabel(padMap.get("menu")[0] ?? "") || "none" },
      ];
    else if (action === "fullscreen")
      cells = [
        ...(padOnly ? [] : [{ column: "keys" as const, slot: 0, text: keyLabel(FULLSCREEN_KEY), fixed: FIXED_NOTES.fullscreenKeys }]),
        { column: "pad", slot: 0, text: "in the menu", fixed: FIXED_NOTES.fullscreenPad },
      ];
    else {
      cells = padOnly
        ? []
        : keyMap.get(action).map(
            (code, slot): MenuCell => ({
              column: "keys",
              slot,
              text: waiting("keys", slot) ? "Press a key" : code ? keyLabel(code) : "none",
            }),
          );
      cells.push({
        column: "pad",
        slot: 0,
        text: waiting("pad", 0) ? "Press a button" : padName || stick || "none",
      });
    }
    // A handheld has no Guide button of its own that reaches the app.
    const what =
      action === "menu"
        ? `open this menu and pause; Select with Start${padOnly ? " always opens" : ", and Guide, always open"} it too`
        : ROW_WHAT[action];
    const six = SIX_BUTTON_EXTRAS.includes(action);
    const about = button
      ? // The row's name and its group heading already say which button it is.
        six && !game.sixButton && !game.buttonNames?.[action as Button]
        ? "Not used by this game (it uses the three-button pad)."
        : stick
          ? `The right stick does this${padName ? " too" : ""}.`
          : undefined
      : `${ROW_LABELS[action]}: ${what}.`;
    const how = padOnly
      ? stick && !padName
        ? "Press A, then a button, to give it one as well."
        : "Press A, then the button you want for this. Y takes its button away."
      : input.device === "pad"
        ? "A: change · Y: clear."
        : "Enter: change · Delete: clear.";
    // On a handheld the page starts with the buttons that do something, and the directions come last (controlpages.ts).
    const first = padOnly ? "A" : "Up";
    return {
      id: `bind-${action}`,
      label: ROW_LABELS[action],
      kind: "bind",
      cells,
      group: action === first ? "Three-button pad" : action === "X" ? "Six-button pad only" : action === "Up" ? "Directions" : undefined,
      // A row whose cells are all fixed (Full screen) cannot be changed: choosing a cell says why instead.
      hint: cells.every((c) => c.fixed) ? about : about ? `${about} ${how}` : how,
    };
  };
  /** The focused cell of a bind row. */
  const focusedCell = (item: MenuItem): number => cellIndex(item.cells ?? [], bind.column, bind.slot);
  /** Choosing a cell: a fixed one says why; any other waits for the new key or button. */
  function activateCell(item: MenuItem, index: number): void {
    const cell = (item.cells ?? [])[index];
    if (!cell) return;
    bind.column = cell.column;
    bind.slot = cell.slot;
    if (cell.fixed) {
      bind.note = cell.fixed;
      renderMenu();
      return;
    }
    const action = item.id.replace(/^bind-/, "");
    input.rebinding = { action, slot: cell.slot, column: cell.column, until: performance.now() + CAPTURE_MS };
    input.captureDown = new Set(input.padRaw);
    bind.note =
      cell.column === "keys"
        ? `Press the new key for ${ROW_LABELS[action]}. Esc cancels.`
        : `Press a button for ${ROW_LABELS[action]}. Select cancels.`;
    log(`controls: waiting for a ${cell.column === "keys" ? "key" : "button"} for ${action} (place ${cell.slot + 1})`);
    renderMenu();
  }
  /** Clears the focused cell's binding (Delete, or the controller's Y). */
  function clearCell(item: MenuItem): void {
    const cell = (item.cells ?? [])[focusedCell(item)];
    if (!cell) return;
    if (cell.fixed) {
      bind.note = cell.fixed;
      renderMenu();
      return;
    }
    const action = item.id.replace(/^bind-/, "");
    const map = cell.column === "keys" ? keyMap : padMap;
    const places = map.get(action);
    if (!places[cell.slot]) {
      bind.note =
        cell.column === "pad" && stickFor(action, game.rightStick)
          ? `${ROW_LABELS[action]}: the right stick always does this.`
          : `${ROW_LABELS[action]} has nothing there to clear.`;
      renderMenu();
      return;
    }
    // The keymap keeps only what it is given to load: clearing is a load of the places with one emptied.
    places[cell.slot] = "";
    map.load(JSON.stringify({ ...map.differences(), [action]: places }));
    keepMaps();
    log(`controls: ${cell.column === "keys" ? "key" : "button"} place ${cell.slot + 1} of ${action} cleared`);
    bind.note = `${ROW_LABELS[action]}: ${cell.column === "keys" ? "key" : "button"} cleared. Reset to defaults brings it back.`;
    renderMenu();
  }
  /** Stops waiting for a key or button, saying why. */
  function endCapture(note: string): void {
    input.rebinding = null;
    bind.note = note;
    renderMenu();
  }
  /** What a change did, in one line. */
  const changeNote = (
    action: string,
    label: string,
    swapped: { action: string; code: string } | null,
    name: (code: string) => string,
  ): string => {
    if (!swapped) return `${ROW_LABELS[action]}: ${label}.`;
    if (swapped.action === action) return `${ROW_LABELS[action]}: ${label} (moved from its other place).`;
    return `${ROW_LABELS[action]}: ${label} (swapped: ${ROW_LABELS[swapped.action]} is now ${swapped.code ? name(swapped.code) : "none"}).`;
  };
  /** A key pressed while the Controls page waits for one. */
  function captureKey(e: KeyboardEvent): void {
    if (!input.rebinding) return;
    const code = e.code;
    if (code === MENU_KEY && !e.shiftKey) {
      endCapture("Unchanged.");
      return;
    }
    const why = keyMap.refusal(code);
    let refused = why ? `${keyLabel(code) || "That key"} cannot be used: ${why}.` : "";
    if (!refused && (e.ctrlKey || e.altKey || e.metaKey)) refused = "Press the key by itself, without Ctrl, Alt or the Windows key.";
    if (refused) {
      input.rebinding.until = performance.now() + CAPTURE_MS; // still waiting
      bind.note = `${refused} Press another, or Esc.`;
      log(`controls: ${code} refused`);
      renderMenu();
      return;
    }
    const { action, slot } = input.rebinding;
    const result = keyMap.rebind(action, slot, code);
    if (!result.ok) {
      endCapture(`${keyLabel(code)} cannot be used: ${result.why}.`);
      return;
    }
    keepMaps();
    log(`controls: key ${code} for ${action}${result.swapped ? `; ${result.swapped.action} now ${result.swapped.code || "none"}` : ""}`);
    endCapture(
      result.changed ? changeNote(action, keyLabel(code), result.swapped, keyLabel) : `${keyLabel(code)} is already ${ROW_LABELS[action]}.`,
    );
  }
  /** A controller button pressed while the Controls page waits for one. */
  function capturePad(code: string): void {
    if (!input.rebinding) return;
    const { action, slot } = input.rebinding;
    const why = padMap.refusal(code);
    if (why) {
      input.rebinding.until = performance.now() + CAPTURE_MS;
      bind.note = `${padButtonLabel(code)} cannot be used: ${why}. Press another, or Select to cancel.`;
      renderMenu();
      return;
    }
    const result = padMap.rebind(action, slot, code);
    if (!result.ok) {
      endCapture(`${padButtonLabel(code)} cannot be used: ${result.why}.`);
      return;
    }
    keepMaps();
    log(`controls: button ${code} for ${action}${result.swapped ? `; ${result.swapped.action} now ${result.swapped.code || "none"}` : ""}`);
    endCapture(
      result.changed
        ? changeNote(action, padButtonLabel(code), result.swapped, padButtonLabel)
        : `${padButtonLabel(code)} is already ${ROW_LABELS[action]}.`,
    );
  }

  return { bind, bindRow, focusedCell, activateCell, clearCell, endCapture, captureKey, capturePad };
}
